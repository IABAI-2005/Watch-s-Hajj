import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';

function safeResolve(baseDir: string, rel: string): string | null {
  const normalized = path.normalize(rel).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.resolve(baseDir, normalized);
  if (!full.startsWith(path.resolve(baseDir))) return null;
  return full;
}

/**
 * Authenticated local offline map serving from runtime MAP_DATA_DIR (default data/map/,
 * strictly outside frontend/public/). Supports HTTP Range (206 Partial Content) for .pmtiles.
 * Zero external URLs (D-013, D-034).
 */
export function registerMapRoutes(app: FastifyInstance, ctx: AppContext): void {
  const mapDir = ctx.config.mapDataDir;

  const requireMapAccess = (request: FastifyRequest) => {
    const user = ctx.tryAuth(request);
    if (user) return;
    const watchSession = ctx.tryWatchSession(request);
    if (watchSession) return;
    throw Errors.unauthorized();
  };

  app.get('/api/v1/map/status', async (request) => {
    requireMapAccess(request);
    const manifestPath = path.join(mapDir, 'manifest.json');
    const pmtilesPath = path.join(mapDir, 'makkah.pmtiles');
    const installed = fs.existsSync(pmtilesPath) && fs.existsSync(manifestPath);
    if (!installed) {
      return {
        installed: false,
        verified: false,
        source: null,
        license: null,
        attribution: null,
        bounds: null,
        minZoom: null,
        maxZoom: null,
        message: 'Offline map dataset not installed in runtime MAP_DATA_DIR (UNVERIFIED external gate).'
      };
    }
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
      return { installed: true, ...manifest };
    } catch {
      return { installed: false, verified: false, error: 'Invalid manifest.json' };
    }
  });

  app.get('/api/v1/map/style.json', async (request, reply) => {
    requireMapAccess(request);
    const p = path.join(mapDir, 'style.json');
    if (!fs.existsSync(p)) throw Errors.notFound('Offline map style.json not installed', 'ملف نمط الخريطة غير مثبت');
    reply.type('application/json').send(fs.readFileSync(p, 'utf8'));
  });

  app.get('/api/v1/map/makkah.pmtiles', async (request, reply) => {
    requireMapAccess(request);
    const p = path.join(mapDir, 'makkah.pmtiles');
    if (!fs.existsSync(p)) throw Errors.notFound('Offline makkah.pmtiles not installed', 'ملف الخريطة غير مثبت');
    const stat = fs.statSync(p);
    const total = stat.size;
    const rangeHeader = request.headers.range;

    reply.header('Accept-Ranges', 'bytes');
    reply.header('Content-Type', 'application/octet-stream');

    if (rangeHeader) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
      if (!match) {
        return reply.status(416).send();
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (start >= total || start > end) {
        reply.header('Content-Range', `bytes */${total}`);
        return reply.status(416).send();
      }
      reply.status(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${total}`);
      reply.header('Content-Length', String(end - start + 1));
      return reply.send(fs.createReadStream(p, { start, end }));
    }

    reply.header('Content-Length', String(total));
    return reply.send(fs.createReadStream(p));
  });

  app.get('/api/v1/map/glyphs/:fontstack/:range', async (request, reply) => {
    requireMapAccess(request);
    const { fontstack, range } = request.params as { fontstack: string; range: string };
    const full = safeResolve(path.join(mapDir, 'glyphs'), path.join(fontstack, range));
    if (!full || !fs.existsSync(full)) throw Errors.notFound('Glyph range not found', 'الخط غير موجود');
    reply.type('application/x-protobuf').send(fs.createReadStream(full));
  });

  app.get('/api/v1/map/sprites/*', async (request, reply) => {
    requireMapAccess(request);
    const wildcard = (request.params as { '*': string })['*'] || '';
    const full = safeResolve(path.join(mapDir, 'sprites'), wildcard);
    if (!full || !fs.existsSync(full)) throw Errors.notFound('Sprite asset not found', 'أيقونة الخريطة غير موجودة');
    const ct = full.endsWith('.json') ? 'application/json' : 'image/png';
    reply.type(ct).send(fs.createReadStream(full));
  });

  app.get('/api/v1/map/rtl-text.js', async (request, reply) => {
    requireMapAccess(request);
    const p = path.join(mapDir, 'rtl-text.js');
    if (!fs.existsSync(p)) throw Errors.notFound('rtl-text.js not found', 'ملف عرض العربية غير مثبت');
    reply.type('application/javascript').send(fs.readFileSync(p, 'utf8'));
  });
}
