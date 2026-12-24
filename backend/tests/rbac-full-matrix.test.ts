import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Full Cross-Platform 6-Role RBAC & Medical Isolation Matrix (SC-006, D-040)', () => {
  it('verifies permissions across all 6 roles and rejects a 7th role', async () => {
    const inst = await createTestApp();
    try {
      const cookies = {
        ops: await loginAs(inst.app, 'ops'),
        adm: await loginAs(inst.app, 'admin'),
        mv: await loginAs(inst.app, 'viewer'),
        gs: await loginAs(inst.app, 'supervisor1'),
        his: await loginAs(inst.app, 'his_sos'),
        hos: await loginAs(inst.app, 'hos_sos')
      };

      // Reject 7th role creation (D-040)
      const badRole = await inst.app.inject({
        method: 'POST', url: '/api/v1/users', headers: { cookie: cookies.adm },
        payload: { username: 'hadmin', display_name: 'Hotel Admin', password: 'Password123!', role: 'hotel_admin', hotel_id: 'H-SOS' }
      });
      expect(badRole.statusCode).toBe(400);

      // Matrix: endpoint -> allowed roles
      const checks: Array<{ method: 'GET' | 'POST'; url: string; allowed: Array<keyof typeof cookies> }> = [
        { method: 'GET', url: '/api/v1/hotels', allowed: ['ops', 'adm'] },
        { method: 'GET', url: '/api/v1/users', allowed: ['adm'] },
        { method: 'GET', url: '/api/v1/audit-logs', allowed: ['adm'] },
        { method: 'GET', url: '/api/v1/reports/daily', allowed: ['ops', 'adm', 'mv'] },
        { method: 'GET', url: '/api/v1/settings', allowed: ['ops', 'adm'] },
        { method: 'GET', url: '/api/v1/pdpl/retention-candidates', allowed: ['adm'] },
        { method: 'GET', url: '/api/v1/pilgrims/P-0001/medical', allowed: ['ops'] },
        { method: 'GET', url: '/api/v1/pilgrims/P-0001/tracks', allowed: ['ops'] },
        { method: 'GET', url: '/api/v1/alerts', allowed: ['ops', 'gs', 'hos'] },
        { method: 'GET', url: '/api/v1/notifications', allowed: ['ops', 'gs', 'hos'] }
      ];

      for (const chk of checks) {
        for (const [roleKey, cookie] of Object.entries(cookies) as Array<[keyof typeof cookies, string]>) {
          const res = await inst.app.inject({ method: chk.method, url: chk.url, headers: { cookie } });
          if (chk.allowed.includes(roleKey)) {
            expect(res.statusCode, `${roleKey} should access ${chk.url}`).toBe(200);
          } else {
            expect(res.statusCode, `${roleKey} should be denied ${chk.url}`).toBe(403);
          }
        }
      }
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
