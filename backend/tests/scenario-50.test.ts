import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('50-Pilgrim Lossless Scenario Simulation (SC-005, SC-010)', () => {
  it('does not expose reset for the configured project or test database', async () => {
    const inst = await createTestApp();
    try {
      const ops = await loginAs(inst.app, 'ops');
      const status = await inst.app.inject({
        method: 'GET', url: '/api/v1/simulation/demo/status', headers: { cookie: ops }
      });
      expect(status.statusCode).toBe(200);
      expect(status.json().resetAvailable).toBe(false);

      const reset = await inst.app.inject({
        method: 'POST', url: '/api/v1/simulation/demo/reset', headers: { cookie: ops }
      });
      expect(reset.statusCode).toBe(403);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });

  it('ingests all 50 pilgrims with offline bursts, retries, off-route, and SOS with zero loss and zero duplicate SOS', async () => {
    const inst = await createTestApp();
    try {
      const ops = await loginAs(inst.app, 'ops');
      // Assign watches W-0046..W-0050 to pilgrims P-0046..P-0050 so all 50 pilgrims are active for SC-005
      // (the default seed keeps P-0046..P-0050 unassigned for pre-assignment guest visibility testing).
      const nowMs = inst.ctx.clockService.nowMs();
      for (let i = 46; i <= 50; i++) {
        const pId = `P-${String(i).padStart(4, '0')}`;
        const wId = `W-${String(i).padStart(4, '0')}`;
        const stay = inst.db
          .prepare("SELECT hotel_id FROM hotel_stays WHERE pilgrim_id = ? AND status = 'active' LIMIT 1")
          .get(pId) as { hotel_id: string };
        inst.db
          .prepare("UPDATE watches SET pool_status = 'assigned', device_has_pilgrim_data = 1, last_seen_sim_ms = ? WHERE id = ?")
          .run(nowMs, wId);
        inst.db
          .prepare(`
            INSERT INTO watch_pilgrim_assignments (
              id, watch_id, hotel_id, pilgrim_id, started_at_sim_ms, ended_at_sim_ms, end_reason, active_in_hotel_view
            ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 1)
          `)
          .run(`WPA-SCEN-${wId}`, wId, stay.hotel_id, pId, nowMs);
      }

      const res = await inst.app.inject({
        method: 'POST', url: '/api/v1/simulation/scenarios/run', headers: { cookie: ops },
        payload: { preset: '50-pilgrim-lossless' }
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.pilgrimCount).toBe(50);
      expect(body.ingestedCount + body.deduplicatedCount).toBe(body.emittedCount);
      expect(body.deduplicatedCount).toBe(body.duplicateRetriesSimulated);
      expect(body.sosTriggered).toBe(5); // every 10th pilgrim
      expect(body.offRouteTriggered).toBe(12); // every 4th pilgrim (floor(50/4))
      expect(body.elapsedTickMs).toBeLessThan(2000);

      const dbSos = inst.db.prepare("SELECT COUNT(*) as c FROM alerts WHERE type = 'sos'").get() as { c: number };
      expect(dbSos.c).toBe(5);

      // A fresh server-generated run must remain valid after watches receive telemetry.
      const repeated = await inst.app.inject({
        method: 'POST', url: '/api/v1/simulation/scenarios/run', headers: { cookie: ops },
        payload: { preset: '50-pilgrim-lossless' }
      });
      expect(repeated.statusCode).toBe(200);
      const repeatedBody = repeated.json();
      expect(repeatedBody.ingestedCount + repeatedBody.deduplicatedCount).toBe(repeatedBody.emittedCount);
      expect(repeatedBody.deduplicatedCount).toBe(repeatedBody.duplicateRetriesSimulated);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
