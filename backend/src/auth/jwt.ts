import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const SESSION_COOKIE_NAME = 'spw_session';

export interface SessionClaims {
  sub: string;
  username: string;
  role: string;
  hotelId: string | null;
  iat: number;
  exp: number;
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export function signSessionJwt(payload: Omit<SessionClaims, 'iat' | 'exp'>, secret: string, ttlSeconds = 86_400): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims: SessionClaims = { ...payload, iat: now, exp: now + ttlSeconds };
  const body = b64url(JSON.stringify(claims));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifySessionJwt(token: string, secret: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionClaims;
    if (claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 86_400
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}

// Feature 002 pilgrim device identity (D-052): a separate, watch-scoped session cookie.
// It is NEVER a user session: it has no role in `users`, cannot open operator routes,
// and its claims are bound to one watch + one active access-code row (revocable).
export const WATCH_SESSION_COOKIE_NAME = 'spw_watch_session';
export const WATCH_SESSION_TTL_SECONDS = 12 * 60 * 60;
/** Feature 003 (D-054): sliding 24 h cookie TTL while the linked hotel stay remains active. */
export const WATCH_STAY_SLIDING_TTL_SECONDS = 24 * 60 * 60;

export interface WatchSessionClaims {
  sub: string;
  watchId: string;
  codeId: string;
  tokenUse: 'watch_device';
  iat: number;
  exp: number;
}

export function signWatchSessionJwt(
  watchId: string,
  codeId: string,
  secret: string,
  ttlSeconds = WATCH_SESSION_TTL_SECONDS
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims: WatchSessionClaims = {
    sub: watchId,
    watchId,
    codeId,
    tokenUse: 'watch_device',
    iat: now,
    exp: now + ttlSeconds
  };
  const body = b64url(JSON.stringify(claims));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyWatchSessionJwt(token: string, secret: string): WatchSessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as WatchSessionClaims;
    if (claims.tokenUse !== 'watch_device') return null;
    if (typeof claims.watchId !== 'string' || !claims.watchId) return null;
    if (typeof claims.codeId !== 'string' || !claims.codeId) return null;
    if (typeof claims.exp !== 'number' || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

export function setWatchSessionCookie(
  reply: FastifyReply,
  token: string,
  ttlSeconds = WATCH_SESSION_TTL_SECONDS
): void {
  reply.setCookie(WATCH_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: ttlSeconds
  });
}

export function clearWatchSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(WATCH_SESSION_COOKIE_NAME, { path: '/' });
}

export function hasSafeCsrfHeader(request: FastifyRequest): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const ct = (request.headers['content-type'] || '').toLowerCase();
  const xRequested = request.headers['x-spw-csrf'];
  // Allow JSON requests or explicit same-origin header
  if (ct.includes('application/json') || xRequested === '1') return true;
  // Block browser-possible simple cross-site CSRF content types before body parsing
  if (
    ct.includes('application/x-www-form-urlencoded') ||
    ct.includes('multipart/form-data') ||
    ct.includes('text/plain')
  ) {
    return false;
  }
  const contentLength = request.headers['content-length'];
  if (contentLength === undefined || contentLength === '0') {
    return true;
  }
  return false;
}
