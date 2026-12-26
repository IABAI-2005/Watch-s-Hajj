/**
 * Service Worker Registration & Cache Helper for Pilgrim Watch Offline Mode.
 * Executable Service Worker lives at `frontend/public/sw.js` (served at `/sw.js`).
 */

import { withBase } from './basePath.ts';

export const WATCH_SHELL_CACHE = 'pilgrim-watch-v1';
export const WATCH_MAP_CACHE = 'pilgrim-watch-map-v1';

/**
 * Strict allowlist for cacheable read-only offline map assets (R30).
 * All other `/api/*` paths remain strictly network-only.
 */
export function isCacheableMapAssetUrl(url: string): boolean {
  if (typeof url !== 'string' || !url.startsWith('/')) return false;
  const pathname = url.split('?')[0];
  return (
    pathname === '/api/v1/map/status' ||
    pathname === '/api/v1/map/style.json' ||
    pathname === '/api/v1/map/makkah.pmtiles' ||
    pathname === '/api/v1/map/rtl-text.js' ||
    pathname.startsWith('/api/v1/map/glyphs/') ||
    pathname.startsWith('/api/v1/map/sprites/')
  );
}

export async function registerWatchServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return null;

  try {
    const swUrl = withBase('/sw.js');
    const registration = await navigator.serviceWorker.register(swUrl, { scope: withBase('/') });
    return registration;
  } catch {
    return null;
  }
}

async function sendCachePackageToSw(urls: string[]): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const controller = navigator.serviceWorker.controller;
  if (!controller || typeof MessageChannel === 'undefined') return false;

  return new Promise<boolean>((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(false), 5_000);
    channel.port1.onmessage = (event) => {
      window.clearTimeout(timer);
      const data = event.data as { ok?: boolean } | undefined;
      resolve(Boolean(data?.ok));
    };
    try {
      controller.postMessage({ type: 'CACHE_PACKAGE', urls }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(false);
    }
  });
}

/**
 * Pre-cache watch package asset URLs inside the active Service Worker cache.
 * Allows non-`/api/` assets plus the explicit `/api/v1/map/*` read-only allowlist.
 */
export async function cacheWatchPackageUrls(urls: string[]): Promise<{ ok: boolean; error?: string }> {
  const safeUrls = urls
    .filter((u) => {
      if (typeof u !== 'string' || !u.startsWith('/')) return false;
      const pathname = u.split('?')[0];
      return !pathname.startsWith('/api/') || isCacheableMapAssetUrl(pathname);
    })
    // App assets (e.g. /audio/*) live under the deployed base path; API stays at origin root.
    .map((u) => (u.split('?')[0].startsWith('/api/') ? u : withBase(u)));

  if (safeUrls.length === 0) return { ok: true };

  // Prefer delegating to the active Service Worker (`CACHE_PACKAGE` message).
  const swHandled = await sendCachePackageToSw(safeUrls);
  if (swHandled) return { ok: true };

  if (typeof window === 'undefined' || typeof caches === 'undefined') {
    return { ok: false, error: 'CacheStorage unavailable' };
  }
  try {
    const [shellCache, mapCache] = await Promise.all([
      caches.open(WATCH_SHELL_CACHE),
      caches.open(WATCH_MAP_CACHE)
    ]);
    await Promise.all(
      safeUrls.map(async (u) => {
        const pathname = u.split('?')[0];
        if (isCacheableMapAssetUrl(pathname)) {
          try {
            const res = await fetch(u, { credentials: 'same-origin' });
            if (res.ok && res.status === 200) {
              await mapCache.put(pathname, res.clone());
            }
          } catch {
            // Best-effort offline map caching
          }
          return;
        }
        await shellCache.add(u).catch(() => undefined);
      })
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Delete all watch CacheStorage entries honestly — reports `cleared: true` only when all deletions succeed.
 */
export async function clearWatchCaches(): Promise<{ cleared: boolean; error?: string }> {
  if (typeof caches === 'undefined') {
    return { cleared: false, error: 'CacheStorage unavailable' };
  }
  try {
    const keys = await caches.keys();
    const results = await Promise.all(keys.map((k) => caches.delete(k)));
    const allDeleted = results.every(Boolean);
    return allDeleted
      ? { cleared: true }
      : { cleared: false, error: 'One or more cache entries could not be deleted' };
  } catch (err) {
    return { cleared: false, error: err instanceof Error ? err.message : String(err) };
  }
}
