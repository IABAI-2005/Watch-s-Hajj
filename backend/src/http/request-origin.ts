import type { FastifyRequest } from 'fastify';

/**
 * Resolve the browser-visible origin for generated watch links.
 * Prefers a valid same-site Origin header, then Host (with the direct request protocol).
 */
export function resolveRequestOrigin(request: FastifyRequest): string {
  const originHeader = request.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    try {
      const parsed = new URL(originHeader);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin;
    } catch {
      // fall through to Host header
    }
  }
  const host = request.headers.host || request.hostname || '127.0.0.1';
  const protocol = request.protocol === 'https' ? 'https' : 'http';
  return `${protocol}://${host}`;
}
