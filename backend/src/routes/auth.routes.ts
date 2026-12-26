import type { FastifyInstance } from 'fastify';
import { verifyPassword } from '../crypto/password.ts';
import { clearSessionCookie, setSessionCookie, signSessionJwt } from '../auth/jwt.ts';
import { Errors } from '../http/errors.ts';
import { resolveClientIp } from '../http/client-ip.ts';
import type { FailureRateLimiter } from '../http/rate-limit.ts';
import type { AppContext } from '../context.ts';

export function registerAuthRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  loginRateLimiter: FailureRateLimiter
): void {
  app.post('/api/v1/auth/login', async (request, reply) => {
    const clientIp = resolveClientIp(request);
    const limit = loginRateLimiter.check(clientIp);
    if (!limit.allowed) {
      reply.header('Retry-After', String(limit.retryAfterSeconds));
      throw Errors.rateLimited(limit.retryAfterSeconds);
    }

    const body = (request.body ?? {}) as { username?: string; password?: string };
    const username = (body.username ?? '').trim();
    const password = body.password ?? '';
    if (!username || !password) {
      throw Errors.validation('Username and password are required', 'اسم المستخدم وكلمة المرور مطلوبان');
    }

    const row = ctx.db
      .prepare('SELECT id, username, display_name, password_hash, role, hotel_id, locale, is_active FROM users WHERE username = ?')
      .get(username) as {
      id: string;
      username: string;
      display_name: string;
      password_hash: string;
      role: string;
      hotel_id: string | null;
      locale: 'en' | 'ar';
      is_active: number;
    } | undefined;

    if (!row || row.is_active !== 1 || !verifyPassword(password, row.password_hash)) {
      loginRateLimiter.recordFailure(clientIp);
      ctx.auditService.log({
        actorUserId: row?.id ?? null,
        actorRole: row?.role ?? null,
        actorHotelId: row?.hotel_id ?? null,
        action: 'auth_login',
        targetType: 'user',
        targetId: username,
        outcome: 'denied',
        simTimestampMs: ctx.clockService.nowMs(),
        metadata: { reason: 'invalid_credentials' }
      });
      throw Errors.unauthorized('Invalid username or password', 'اسم المستخدم أو كلمة المرور غير صحيحة');
    }

    loginRateLimiter.reset(clientIp);
    const token = signSessionJwt(
      { sub: row.id, username: row.username, role: row.role, hotelId: row.hotel_id },
      ctx.config.jwtSecret
    );
    setSessionCookie(reply, token);
    ctx.auditService.log({
      actorUserId: row.id,
      actorRole: row.role,
      actorHotelId: row.hotel_id,
      action: 'auth_login',
      targetType: 'user',
      targetId: row.id,
      outcome: 'allowed',
      simTimestampMs: ctx.clockService.nowMs()
    });
    return { user: ctx.loadAuthUser(row.id) };
  });

  app.post('/api/v1/auth/logout', async (request, reply) => {
    const user = ctx.tryAuth(request);
    clearSessionCookie(reply);
    if (user) {
      ctx.auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'auth_logout',
        targetType: 'user',
        targetId: user.id,
        outcome: 'allowed',
        simTimestampMs: ctx.clockService.nowMs()
      });
    }
    return { ok: true };
  });

  app.get('/api/v1/auth/me', async (request) => {
    const user = ctx.requireAuth(request);
    return { user };
  });

  app.patch('/api/v1/auth/locale', async (request) => {
    const user = ctx.requireAuth(request);
    const body = (request.body ?? {}) as { locale?: string };
    if (body.locale !== 'en' && body.locale !== 'ar') {
      throw Errors.validation('locale must be en or ar', 'اللغة يجب أن تكون en أو ar');
    }
    ctx.db.prepare('UPDATE users SET locale = ? WHERE id = ?').run(body.locale, user.id);
    return { locale: body.locale };
  });
}
