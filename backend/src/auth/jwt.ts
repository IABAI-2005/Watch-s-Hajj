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
