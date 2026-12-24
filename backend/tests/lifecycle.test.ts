import { describe, expect, it } from 'vitest';
import { BASE_SIM_MS } from '../src/db/seed.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Watch Lifecycle — Return Wipe, Keep-the-Watch, Maintenance & Isolation (US3)', () => {
  it('verifies pre-assignment guest visibility, cross-hotel assignment block, active-alert block, two-step Return wipe, Keep-the-Watch non-wipe & D-036 continuity', async () => {
    const inst = await createTestApp();
    try {
      const ops = await loginAs(inst.app, 'ops');
      const adm = await loginAs(inst.app, 'admin');
      const hisSos = await loginAs(inst.app, 'hos_sos'); // Wait: need HIS
      void hisSos;
      const his = await loginAs(inst.app, 'his_sos');
      const hisMon = await loginAs(inst.app, 'his_mon');

      // Pilgrim P-0046 is checked into H-SOS (46 % 3 -> index 0 = H-SOS) with NO watch yet
      const preGuests = await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims', headers: { cookie: his } });
      expect(preGuests.json().pilgrims.some((p: { id: string }) => p.id === 'P-0046')).toBe(true);

      // Cross-hotel assignment blocked (H-MON watch W-0047 cannot be issued to H-SOS guest P-0046)
      const crossAssign = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/watches/W-0047/assign-pilgrim',
        headers: { cookie: hisMon },
        payload: { pilgrimId: 'P-0046' }
      });
      expect(crossAssign.statusCode).toBe(403);

      // Valid maintenance toggle on available watch W-0052
      expect((await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0052/maintenance', headers: { cookie: his } })).statusCode).toBe(200);
      expect((await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0052/return-to-pool', headers: { cookie: his } })).statusCode).toBe(200);

      // HIS route-sync allowed on available watch, blocked on assigned watch
      expect((await inst.app.inject({
        method: 'POST', url: '/api/v1/watches/W-0052/route-sync', headers: { cookie: his }, payload: { routeId: 'R-HARAM-01' }
      })).statusCode).toBe(200);
      expect((await inst.app.inject({
        method: 'POST', url: '/api/v1/watches/W-0001/route-sync', headers: { cookie: his }, payload: { routeId: 'R-HARAM-01' }
      })).statusCode).toBe(403);

      // Open SOS blocks Return and Keep-the-Watch (409)
      await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: ops },
        payload: {
          watchId: 'W-0001', clientEventId: 'SOS-LC', seq: 1, stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 1000, lat: 21.4225, lon: 39.8262,
          batteryPct: 15, connectionStatus: 'connected', routeStatus: 'on_route', eventType: 'sos'
        }
      });
      expect((await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0001/return', headers: { cookie: his } })).statusCode).toBe(409);
      expect((await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0001/keep-transfer', headers: { cookie: his } })).statusCode).toBe(409);

      // Close SOS then run two-step Return on W-0001
      const alertId = (await inst.app.inject({ method: 'GET', url: '/api/v1/alerts', headers: { cookie: ops } })).json().alerts.find((a: { type: string }) => a.type === 'sos').id;
      await inst.app.inject({
        method: 'POST', url: `/api/v1/alerts/${alertId}/close`, headers: { cookie: ops },
        payload: { status: 'resolved', note: 'Safe' }
      });

      const ret1 = await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0001/return', headers: { cookie: his } });
      expect(ret1.statusCode).toBe(200);
      expect(ret1.json().watch.pool_status).toBe('returned_pending_reset');

      // Hotel PII immediately vanishes on Return
      const postRetGuests = await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrims', headers: { cookie: his } });
      expect(postRetGuests.json().pilgrims.some((p: { id: string }) => p.id === 'P-0001')).toBe(false);

      // Step 2: Complete Clean & Wipe -> device_has_pilgrim_data = 0, state_epoch bumped
      const ret2 = await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0001/complete-reset', headers: { cookie: his } });
      expect(ret2.statusCode).toBe(200);
      expect(ret2.json().watch.pool_status).toBe('available');
      expect(ret2.json().watch.device_has_pilgrim_data).toBe(0);
      expect(ret2.json().watch.state_epoch).toBeGreaterThan(1);

      // Same-pilgrim Keep-the-Watch on W-0004 (H-SOS) -> NO auto-wipe, hotel loses access immediately, continues operating (D-036)
      const kept = await inst.app.inject({ method: 'POST', url: '/api/v1/watches/W-0004/keep-transfer', headers: { cookie: his } });
      expect(kept.statusCode).toBe(200);
      expect(kept.json().watch.pool_status).toBe('ownership_transferred_kept');
      expect(kept.json().watch.current_hotel_id).toBeNull();
      expect(kept.json().watch.kept_by_pilgrim_id).toBe('P-0004');
      expect(kept.json().watch.device_has_pilgrim_data).toBe(1);

      // Previous hotel can NO LONGER see W-0004 or P-0004
      const hotelWatchesAfterKeep = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: his } });
      expect(hotelWatchesAfterKeep.json().watches.some((w: { id: string }) => w.id === 'W-0004')).toBe(false);

      // Kept watch continues sending telemetry for P-0004, visible to OPS via LEFT JOIN (D-036)
      const keptUp = await inst.app.inject({
        method: 'POST', url: '/api/v1/telemetry/uplink', headers: { cookie: ops },
        payload: {
          watchId: 'W-0004', clientEventId: 'KEPT-LOC-1', seq: 1, stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 5000, lat: 21.4133, lon: 39.8933,
          batteryPct: 80, connectionStatus: 'connected', routeStatus: 'on_route', eventType: 'location'
        }
      });
      expect(keptUp.statusCode).toBe(200);
      const opsWatches = await inst.app.inject({ method: 'GET', url: '/api/v1/watches', headers: { cookie: ops } });
      expect(opsWatches.json().watches.some((w: { id: string }) => w.id === 'W-0004')).toBe(true);

      // Subsequent transfer wipe clears data & kept_by_pilgrim_id
      const wipedKept = await inst.app.inject({
        method: 'POST', url: '/api/v1/watches/W-0004/simulate-subsequent-transfer-wipe', headers: { cookie: adm }
      });
      expect(wipedKept.statusCode).toBe(200);
      expect(wipedKept.json().watch.device_has_pilgrim_data).toBe(0);
      expect(wipedKept.json().watch.kept_by_pilgrim_id).toBeNull();
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
