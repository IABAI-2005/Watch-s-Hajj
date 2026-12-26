import net from 'node:net';
import type { FastifyRequest } from 'fastify';

function normalizeIp(ip: string): string {
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
}

/**
 * Resolve the client IP for rate limiting. Forwarded headers are trusted ONLY
 * when the direct socket peer is the local reverse proxy at 127.0.0.1.
 */
export function resolveClientIp(request: FastifyRequest): string {
  const remoteAddress = normalizeIp(request.socket.remoteAddress ?? request.ip ?? 'unknown');
  if (remoteAddress !== '127.0.0.1') return remoteAddress;

  const rawHeader = request.headers['x-forwarded-for'];
  const header = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!header) return remoteAddress;

  const first = header.split(',')[0]?.trim() ?? '';
  if (!first || !net.isIP(first)) return remoteAddress;
  return normalizeIp(first);
}
