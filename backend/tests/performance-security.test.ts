import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Performance & Security Hardening (SC-002)', () => {
  it('keeps local REST p95 latency well under 150 ms and blocks simple CSRF posts', async () => {
    const inst = await createTestApp();
    try {
      const ops = await loginAs(inst.app, 'ops');
      const latencies: number[] = [];
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now();
        const r = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: ops } });
        latencies.push(performance.now() - t0);
        expect(r.statusCode).toBe(200);
      }
      latencies.sort((a, b) => a - b);
      const p95 = latencies[Math.floor(latencies.length * 0.95)];
      expect(p95).toBeLessThan(150);

      // Form-urlencoded mutating request with body and no CSRF header -> 403
      const csrf = await inst.app.inject({
        method: 'POST', url: '/api/v1/simulation/clock',
        headers: { cookie: ops, 'content-type': 'application/x-www-form-urlencoded' },
        payload: 'speedMultiplier=60'
      });
      expect(csrf.statusCode).toBe(403);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
