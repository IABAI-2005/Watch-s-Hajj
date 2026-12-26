import type { FastifyInstance } from 'fastify';
import { clearWatchSessionCookie, setWatchSessionCookie, signWatchSessionJwt } from '../auth/jwt.ts';
import { Errors } from '../http/errors.ts';
import { resolveClientIp } from '../http/client-ip.ts';
import { resolveRequestOrigin } from '../http/request-origin.ts';
import type { FailureRateLimiter } from '../http/rate-limit.ts';
import type { AppContext } from '../context.ts';
import type { WatchAccessService } from '../services/watch-access.service.ts';

/**
 * Pilgrim (watch-scoped) identity + operator code issuance routes (D-052, Review Step 0/2/3).
 * - `POST /api/v1/pilgrim/session` exchanges a per-watch code for a limited watch-session cookie.
 * - `GET /api/v1/pilgrim/me` returns only that watch's identity and current ritual stage.
 * - Operators/admin (and same-hotel inventory staff) issue/regenerate codes on assigned watches.
 */
export function registerPilgrimAccessRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  watchAccessService: WatchAccessService,
  sessionRateLimiter: FailureRateLimiter
): void {
  app.post('/api/v1/pilgrim/session', async (request, reply) => {
    const clientIp = resolveClientIp(request);
    const limit = sessionRateLimiter.check(clientIp);
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds));
      throw Errors.rateLimited(limit.retryAfterSeconds);
    }

    const body = (request.body ?? {}) as { code?: unknown };
    const now = ctx.clockService.nowMs();
    const redeemed = watchAccessService.redeemCode(body.code, now);
    if (!redeemed) {
      sessionRateLimiter.recordFailure(clientIp);
      throw Errors.unauthorized(
        'Invalid or expired watch access code',
        'رمز دخول الساعة غير صالح أو منتهي الصلاحية'
      );
    }
    sessionRateLimiter.reset(clientIp);
    const ttlSeconds = watchAccessService.getSessionTtlSeconds(redeemed.watchId);
    const token = signWatchSessionJwt(redeemed.watchId, redeemed.codeId, ctx.config.jwtSecret, ttlSeconds);
    setWatchSessionCookie(reply, token, ttlSeconds);
    return watchAccessService.getPilgrimState(redeemed.watchId, now);
  });

  app.get('/api/v1/pilgrim/me', async (request, reply) => {
    const session = ctx.requireWatchSession(request);
    // D-054: silently refresh the sliding watch-session cookie while the stay remains active.
    const ttlSeconds = watchAccessService.getSessionTtlSeconds(session.watchId);
    const refreshed = signWatchSessionJwt(session.watchId, session.codeId, ctx.config.jwtSecret, ttlSeconds);
    setWatchSessionCookie(reply, refreshed, ttlSeconds);
    return watchAccessService.getPilgrimState(session.watchId, ctx.clockService.nowMs());
  });

  app.post('/api/v1/pilgrim/logout', async (_request, reply) => {
    clearWatchSessionCookie(reply);
    return { ok: true };
  });

  app.post('/api/v1/watches/:id/access-code', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const baseUrl = ctx.config.publicBaseUrl || resolveRequestOrigin(request);
    return watchAccessService.issueCode(id, user, ctx.clockService.nowMs(), baseUrl);
  });

  app.post('/api/v1/watches/:id/access-code/revoke', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return watchAccessService.revokeCode(id, user, ctx.clockService.nowMs());
  });

  app.get('/api/v1/watches/:id/access-code/status', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return watchAccessService.getCodeStatus(id, user, ctx.clockService.nowMs());
  });
}
