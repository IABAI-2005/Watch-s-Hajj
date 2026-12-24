import { describe, expect, it } from 'vitest';
import { BASE_SIM_MS } from '../src/db/seed.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('PDPL, DB Audit Immutability, Daily Reports & Clock RBAC (US5)', () => {
  it('enforces DB triggers on audit_logs, ADM consent-only shape, D-033 + Option A anonymization, dynamic retention, 0-PII CSV & clock RBAC', async () => {
    const inst = await createTestApp();
    try {
      const adm = await loginAs(inst.app, 'admin');
      const mv = await loginAs(inst.app, 'viewer');
      const gs1 = await loginAs(inst.app, 'supervisor1');
      const his = await loginAs(inst.app, 'his_sos');

      // 1. DB-level audit_logs immutability triggers
      expect(() => inst.db.exec("UPDATE audit_logs SET action = 'tampered' WHERE id = 1")).toThrow(/immutable/i);
      expect(() => inst.db.exec('DELETE FROM audit_logs WHERE id = 1')).toThrow(/immutable/i);

      // 2. ADM consent response shape MUST contain ONLY 4 fields (zero medical values, D-037)
      const consent = await inst.app.inject({
        method: 'PUT', url: '/api/v1/pilgrims/P-0001/medical/consent', headers: { cookie: adm },
        payload: { consentGranted: false }
      });
      expect(consent.statusCode).toBe(200);
      expect(Object.keys(consent.json()).sort()).toEqual([
        'consentGranted', 'consentGrantedAt', 'consentRevokedAt', 'pilgrimId'
      ]);

      // 3. D-033 guard blocks anonymization while active temporary watch assignment exists
      expect((await inst.app.inject({ method: 'POST', url: '/api/v1/pdpl/pilgrims/P-0001/anonymize', headers: { cookie: adm } })).statusCode).toBe(409);

      // 4. Option A: pilgrim with ownership_transferred_kept watch & NO open alert CAN be anonymized
      await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0004/keep-transfer', headers: { cookie: his } });
      const anon = await inst.app.inject({ method: 'POST', url: '/api/v1/pdpl/pilgrims/P-0004/anonymize', headers: { cookie: adm } });
      expect(anon.statusCode).toBe(200);
      expect(anon.json().anonymizedToken).toMatch(/^ANON-/);
      expect(anon.json().unlinkedKeptWatches).toEqual(['W-0004']);
      const w4 = inst.db.prepare('SELECT kept_by_pilgrim_id, current_hotel_id FROM watches WHERE id = ?').get('W-0004') as {
        kept_by_pilgrim_id: string | null;
        current_hotel_id: string | null;
      };
      expect(w4.kept_by_pilgrim_id).toBeNull();
      expect(w4.current_hotel_id).toBeNull();

      // Future uplink from W-0004 MUST NOT associate with anonymized P-0004
      const ops = await loginAs(inst.app, 'ops');
      await inst.app.inject({
        method: 'POST', url: '/api/v1/telemetry/uplink', headers: { cookie: ops },
        payload: {
          watchId: 'W-0004', clientEventId: 'AFTER-ANON', seq: 1, stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 10_000, lat: 21.4133, lon: 39.8933,
          batteryPct: 80, connectionStatus: 'connected', routeStatus: 'on_route', eventType: 'location'
        }
      });
      const te = inst.db.prepare("SELECT pilgrim_id FROM telemetry_events WHERE client_event_id = 'AFTER-ANON'").get() as { pilgrim_id: string | null };
      expect(te.pilgrim_id).toBeNull();

      // 5. Dynamic PDPL retention candidates reflect accelerated clock
      await inst.app.inject({
        method: 'POST', url: '/api/v1/simulation/clock', headers: { cookie: adm },
        payload: { advanceMs: 91 * 86_400_000 }
      });
      const ret = await inst.app.inject({ method: 'GET', url: '/api/v1/pdpl/retention-candidates', headers: { cookie: adm } });
      expect(ret.statusCode).toBe(200);
      expect(ret.json().candidates.length).toBeGreaterThan(0);

      // 6. ADM audit log CSV export self-logs audit_log_exported (D-029)
      const csvAudit = await inst.app.inject({ method: 'GET', url: '/api/v1/audit-logs/export', headers: { cookie: adm } });
      expect(csvAudit.statusCode).toBe(200);
      const exportLog = inst.db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'audit_log_exported'").get() as { c: number };
      expect(exportLog.c).toBe(1);

      // 7. MV daily report CSV contains ZERO PII
      const mvCsv = await inst.app.inject({ method: 'GET', url: '/api/v1/reports/daily/export', headers: { cookie: mv } });
      expect(mvCsv.statusCode).toBe(200);
      expect(mvCsv.body).not.toMatch(/Synthetic Pilgrim|SYN-PASS|EXT-NUSUK|Hypertension|Diabetes/i);

      // 8. POST /simulation/clock strictly OPS/ADM (403 for GS, MV, HIS — D-039)
      for (const c of [gs1, mv, his]) {
        expect((await inst.app.inject({
          method: 'POST', url: '/api/v1/simulation/clock', headers: { cookie: c }, payload: { speedMultiplier: 60 }
        })).statusCode).toBe(403);
      }
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
