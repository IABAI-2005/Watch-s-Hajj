import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Ministry Medical (D-037) & Historical Tracks (D-038) Isolation (US4)', () => {
  it('restricts medical create/read/update and historical tracks strictly to OPS', async () => {
    const inst = await createTestApp();
    try {
      const ops = await loginAs(inst.app, 'ops');
      const adm = await loginAs(inst.app, 'admin');
      const gs1 = await loginAs(inst.app, 'supervisor1');
      const mv = await loginAs(inst.app, 'viewer');
      const his = await loginAs(inst.app, 'his_sos');
      const hos = await loginAs(inst.app, 'hos_sos');

      // OPS reads and updates consented medical profile P-0001
      const medGet = await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims/P-0001/medical', headers: { cookie: ops } });
      expect(medGet.statusCode).toBe(200);
      expect(medGet.json().medical.bloodType).toBeDefined();

      const medPut = await inst.app.inject({
        method: 'PUT', url: '/api/v1/pilgrims/P-0001/medical', headers: { cookie: ops },
        payload: { bloodType: 'O-', chronicIllnesses: 'Asthma (synthetic)' }
      });
      expect(medPut.statusCode).toBe(200);
      expect(medPut.json().medical.bloodType).toBe('O-');

      // All other roles MUST receive 403 on medical read/write
      for (const c of [adm, gs1, mv, his, hos]) {
        expect((await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims/P-0001/medical', headers: { cookie: c } })).statusCode).toBe(403);
        expect((await inst.app.inject({
          method: 'PUT', url: '/api/v1/pilgrims/P-0001/medical', headers: { cookie: c },
          payload: { bloodType: 'A+' }
        })).statusCode).toBe(403);
      }

      // OPS reads historical tracks; ALL other roles (including GS and ADM) receive 403 (D-038)
      expect((await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims/P-0001/tracks', headers: { cookie: ops } })).statusCode).toBe(200);
      for (const c of [adm, gs1, mv, his, hos]) {
        expect((await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims/P-0001/tracks', headers: { cookie: c } })).statusCode).toBe(403);
      }

      // Verify GS STILL retains live operational watch/location visibility for assigned groups (G-1, G-2)
      const gsWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: gs1 } });
      expect(gsWatches.statusCode).toBe(200);
      expect(gsWatches.json().watches.length).toBeGreaterThan(0);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
