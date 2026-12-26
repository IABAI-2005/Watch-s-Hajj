/*
 * Service Worker for Smart Pilgrim Watch — Offline-First Shell, Package & Map Asset Cache
 * Canonical reference: specs/003-watch-offline/contracts/watch-offline-protocol.md
 *
 * - Caches app shell and requested watch package assets for offline reload of /p/<code>.
 * - Uses a dedicated allowlist cache (`pilgrim-watch-map-v1`) ONLY for read-only /api/v1/map/* assets.
 * - Strictly NETWORK-ONLY for ALL other /api/* routes (never caches auth, telemetry, alerts, or PII).
 * - Uses skipWaiting() in install and clients.claim() in activate.
 */

const CACHE_NAME = 'pilgrim-watch-v1';
const OFFLINE_MAP_CACHE = 'pilgrim-watch-map-v1';
// Derive the deployment base from the worker scope ("/" locally, or
// "/Watch-s-Hajj/" on GitHub Pages) so the cached shell matches real routes.
const SCOPE_PATH = new URL(self.registration.scope).pathname.replace(/\/+$/, '');
const SHELL_INDEX_URL = `${SCOPE_PATH}/index.html`;
const APP_SHELL = [`${SCOPE_PATH}/`, SHELL_INDEX_URL];

function isCacheableMapAsset(pathname) {
  return (
    pathname === '/api/v1/map/status' ||
    pathname === '/api/v1/map/style.json' ||
    pathname === '/api/v1/map/makkah.pmtiles' ||
    pathname === '/api/v1/map/rtl-text.js' ||
    pathname.startsWith('/api/v1/map/glyphs/') ||
    pathname.startsWith('/api/v1/map/sprites/')
  );
}

async function serveCachedRangeFromMapCache(mapCache, pathname, rangeHeader) {
  const cachedFull = await mapCache.match(pathname);
  if (!cachedFull) return null;
  const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
  if (!match) return new Response(null, { status: 416 });
  const buffer = await cachedFull.arrayBuffer();
  const total = buffer.byteLength;
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${total}` }
    });
  }
  const slice = buffer.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': String(slice.byteLength)
    }
  });
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(APP_SHELL);
  const assetUrls = new Set();
  try {
    const manifestRes = await fetch(`${SCOPE_PATH}/sw-manifest.json`, { cache: 'no-store' });
    if (manifestRes.ok) {
      const manifest = await manifestRes.json();
      if (manifest && Array.isArray(manifest.files)) {
        for (const file of manifest.files) {
          if (typeof file === 'string' && file) {
            assetUrls.add(`${SCOPE_PATH}/${file.replace(/^\/+/, '')}`);
          }
        }
      }
    }
  } catch {
    // Manifest is only present in production builds
  }
  try {
    const indexRes = await cache.match(SHELL_INDEX_URL);
    const html = indexRes ? await indexRes.text() : '';
    for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) {
      const raw = match[1];
      if (!raw || raw.startsWith('data:') || raw.startsWith('#')) continue;
      const resolved = new URL(raw, new URL(SHELL_INDEX_URL, self.location.origin));
      if (resolved.origin === self.location.origin) {
        assetUrls.add(`${resolved.pathname}${resolved.search}`);
      }
    }
  } catch {
    // Best-effort asset pre-cache
  }
  await Promise.all([...assetUrls].map((u) => cache.add(u).catch(() => undefined)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== OFFLINE_MAP_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'CACHE_PACKAGE' && Array.isArray(data.urls)) {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      Promise.all([caches.open(CACHE_NAME), caches.open(OFFLINE_MAP_CACHE)])
        .then(([shellCache, mapCache]) =>
          Promise.all(
            data.urls
              .filter((u) => typeof u === 'string' && u.startsWith('/'))
              .map(async (u) => {
                const pathname = u.split('?')[0];
                if (pathname.startsWith('/api/')) {
                  if (!isCacheableMapAsset(pathname)) return;
                  try {
                    const res = await fetch(u, { credentials: 'same-origin' });
                    if (res.ok && res.status === 200) {
                      await mapCache.put(pathname, res.clone());
                    }
                  } catch {
                    // Best-effort offline map asset caching
                  }
                  return;
                }
                await shellCache.add(u).catch(() => undefined);
              })
          )
        )
        .then(() => {
          if (port) port.postMessage({ ok: true });
        })
        .catch((err) => {
          if (port) port.postMessage({ ok: false, error: String(err) });
        })
    );
    return;
  }

  if (data.type === 'CLEAR_CACHES') {
    const port = event.ports && event.ports[0];
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(() => {
          if (port) port.postMessage({ cleared: true });
        })
        .catch((err) => {
          if (port) port.postMessage({ cleared: false, error: String(err) });
        })
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only manage same-origin requests; never cache cross-origin hosts.
  if (url.origin !== self.location.origin) return;

  // Deliberate allowlist for read-only offline map assets (R30).
  if (isCacheableMapAsset(url.pathname)) {
    const rangeHeader = req.headers.get('range');
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.status === 200 && !rangeHeader) {
            const copy = res.clone();
            caches.open(OFFLINE_MAP_CACHE).then((c) => c.put(url.pathname, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const mapCache = await caches.open(OFFLINE_MAP_CACHE);
          if (rangeHeader && url.pathname === '/api/v1/map/makkah.pmtiles') {
            const ranged = await serveCachedRangeFromMapCache(mapCache, url.pathname, rangeHeader);
            if (ranged) return ranged;
          }
          const cached = await mapCache.match(url.pathname);
          if (cached) return cached;
          return new Response(JSON.stringify({ installed: false, offline: true }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' }
          });
        })
    );
    return;
  }

  // Strictly network-only for all other /api/* routes so auth, RBAC, and telemetry stay truthful.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(req));
    return;
  }

  // Navigation requests (including /p/<code>): network-first with cached shell fallback.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(SHELL_INDEX_URL, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cachedExact = await caches.match(req);
          if (cachedExact) return cachedExact;
          const cachedShell = (await caches.match(SHELL_INDEX_URL)) || (await caches.match(`${SCOPE_PATH}/`));
          if (cachedShell) return cachedShell;
          return new Response('Offline — watch shell not cached yet', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        })
    );
    return;
  }

  // Same-origin static assets: cache-first, falling back to network and updating cache.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok && (res.type === 'basic' || res.type === 'default')) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      });
    })
  );
});
