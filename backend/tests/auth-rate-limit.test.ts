import { describe, expect, it } from 'vitest';
import { createTestApp } from './test-helpers.ts';

const WRONG_PASSWORD = 'not-the-demo-password';

async function attemptLogin(
  app: Awaited<ReturnType<typeof createTestApp>>['app'],
  options: { remoteAddress?: string; forwardedFor?: string; password?: string } = {}
) {
  return app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    remoteAddress: options.remoteAddress,
    headers: options.forwardedFor ? { 'x-forwarded-for': options.forwardedFor } : undefined,
    payload: { username: 'ops', password: options.password ?? WRONG_PASSWORD }
  });
}

describe('Auth and pilgrim-session rate limiting', () => {
  it('rate-limits repeated failed logins from one client IP', async () => {
    const inst = await createTestApp();
    try {
      for (let i = 0; i < 10; i++) {
        const res = await attemptLogin(inst.app);
        expect(res.statusCode).toBe(401);
      }
      const blocked = await attemptLogin(inst.app);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });

  it('trusts X-Forwarded-For only when the socket peer is 127.0.0.1', async () => {
    const inst = await createTestApp();
    try {
      for (let i = 0; i < 10; i++) {
        const res = await attemptLogin(inst.app, {
          remoteAddress: '127.0.0.1',
          forwardedFor: '203.0.113.10'
        });
        expect(res.statusCode).toBe(401);
      }
      const sameForwarded = await attemptLogin(inst.app, {
        remoteAddress: '127.0.0.1',
        forwardedFor: '203.0.113.10'
      });
      expect(sameForwarded.statusCode).toBe(429);

      const otherForwarded = await attemptLogin(inst.app, {
        remoteAddress: '127.0.0.1',
        forwardedFor: '203.0.113.11'
      });
      expect(otherForwarded.statusCode).toBe(401);

      // A non-loopback peer cannot escape its own bucket by spoofing the header.
      const nonLocalInst = await createTestApp();
      try {
        for (let i = 0; i < 10; i++) {
          const res = await attemptLogin(nonLocalInst.app, {
            remoteAddress: '198.51.100.20',
            forwardedFor: `203.0.113.${100 + i}`
          });
          expect(res.statusCode).toBe(401);
        }
        const blocked = await attemptLogin(nonLocalInst.app, {
          remoteAddress: '198.51.100.20',
          forwardedFor: '203.0.113.200'
        });
        expect(blocked.statusCode).toBe(429);
      } finally {
        await nonLocalInst.close();
        nonLocalInst.db.close();
      }
    } finally {
      await inst.close();
      inst.db.close();
    }
  });

  it('rate-limits repeated invalid watch access code exchanges', async () => {
    const inst = await createTestApp();
    try {
      for (let i = 0; i < 10; i++) {
        const res = await inst.app.inject({
          method: 'POST',
          url: '/api/v1/pilgrim/session',
          payload: { code: `invalid-code-attempt-${String(i).padStart(4, '0')}` }
        });
        expect(res.statusCode).toBe(401);
      }
      const blocked = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: 'another-invalid-code-attempt-0000' }
      });
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json().error.code).toBe('RATE_LIMITED');
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
