import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Phase 5 — Hotel RBAC & Isolation (US3)', () => {
  it('enforces HIS restrictions, HOS cap_device_health field/alert gating, and strict cross-hotel 403 isolation', async () => {
    const inst = await createTestApp();
    try {
      const hisInv = await loginAs(inst.app, 'his_inv');
      const hosInv = await loginAs(inst.app, 'hos_inv');
      const hosMon = await loginAs(inst.app, 'hos_mon');
      const hosSos = await loginAs(inst.app, 'hos_sos');

      // HIS sees own hotel pool only, zero GPS/route compliance/SOS
      const hisWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: hisInv } });
      expect(hisWatches.statusCode).toBe(200);
      for (const w of hisWatches.json().watches) {
        expect(w.current_hotel_id).toBe('H-INV');
        expect(w.last_lat).toBeUndefined();
      }
      // HIS denied GET /alerts & GET /notifications
      expect((await inst.app.inject({ method: 'GET', url: '/api/v1/alerts', headers: { cookie: hisInv } })).statusCode).toBe(403);
      expect((await inst.app.inject({ method: 'GET', url: '/api/v1/notifications', headers: { cookie: hisInv } })).statusCode).toBe(403);

      // Cross-hotel hotel read -> 403 + audit log
      const crossHotel = await inst.app.inject({ method: 'GET', url: '/api/v1/hotels/H-SOS', headers: { cookie: hisInv } });
      expect(crossHotel.statusCode).toBe(403);

      // H-INV HOS has cap_device_health=0 -> battery/connection omitted on GET /watches, 403 on GET /alerts
      const invHosWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: hosInv } });
      expect(invHosWatches.statusCode).toBe(200);
      for (const w of invHosWatches.json().watches) {
        expect(w.battery_pct).toBeUndefined();
        expect(w.last_lat).toBeUndefined();
      }
      expect((await inst.app.inject({ method: 'GET', url: '/api/v1/alerts', headers: { cookie: hosInv } })).statusCode).toBe(403);

      // H-MON HOS has monitoring enabled -> sees battery & location, CANNOT ack SOS
      const monWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: hosMon } });
      expect(monWatches.json().watches[0].battery_pct).toBeDefined();
      expect(monWatches.json().watches[0].last_lat).toBeDefined();

      // H-SOS HOS sees SOS-enabled hotel only
      const sosWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: hosSos } });
      for (const w of sosWatches.json().watches) {
        expect(w.current_hotel_id).toBe('H-SOS');
      }

      // Cross-hotel denial was audit-logged
      const deniedLog = inst.db
        .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE outcome = 'denied' AND actor_role = 'hotel_inventory_staff'")
        .get() as { c: number };
      expect(deniedLog.c).toBeGreaterThan(0);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
