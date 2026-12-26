import { describe, expect, it } from 'vitest';
import { applySchemaV3 } from '../src/db/client.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

function getAssignedWatch(db: Awaited<ReturnType<typeof createTestApp>>['db']) {
  return db
    .prepare(`
      SELECT w.id, w.state_epoch, wpa.pilgrim_id, wpa.hotel_id, p.group_id
      FROM watches w
      JOIN watch_pilgrim_assignments wpa ON wpa.watch_id = w.id AND wpa.ended_at_sim_ms IS NULL
      JOIN pilgrims p ON p.id = wpa.pilgrim_id
      WHERE w.pool_status = 'assigned' AND w.device_has_pilgrim_data = 1
      ORDER BY w.id ASC
      LIMIT 1
    `)
    .get() as { id: string; state_epoch: number; pilgrim_id: string; hotel_id: string | null; group_id: string };
}

describe('Feature 003 Phase 2 T2.3 — Preset Help Alerts (D-055), Tier 1 Routing (D-031/D-035) & Watch Map Access', () => {
  it('applies idempotent journey_alerts Phase 2 columns on schema v3', async () => {
    const inst = await createTestApp();
    try {
      applySchemaV3(inst.db);
      applySchemaV3(inst.db);
      const cols = (inst.db.prepare('PRAGMA table_info(journey_alerts)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      expect(cols).toContain('preset_help_type');
      expect(cols).toContain('recorded_at_ms');
      expect(cols).toContain('escalation_timeout_minutes');
      expect(cols).toContain('tier1_routing_mode');
    } finally {
      await inst.close();
    }
  });

  it('opens preset help alerts with preserved recorded_at_ms, single 5-min escalation, dedup, and pilgrim_finished log-only', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watch = getAssignedWatch(inst.db);
      expect(watch.hotel_id).toBeTruthy();

      // Enable cap_journey_operations and set co_tier1 so hotel & supervisor routing are verified.
      inst.db
        .prepare("UPDATE hotels SET cap_journey_operations = 1, tier1_routing_mode = 'co_tier1' WHERE id = ?")
        .run(watch.hotel_id);
      inst.db
        .prepare("UPDATE pilgrim_groups SET tier1_routing_mode = 'co_tier1' WHERE id = ?")
        .run(watch.group_id);

      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code } = issue.json();

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      const t0 = inst.ctx.clockService.nowMs();
      const deviceTime = Date.now() - 45_000;

      // 1. Trigger pilgrim_lost via watch session
      const r1 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-lost-1',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: t0,
          recordedAtMs: deviceTime,
          eventType: 'pilgrim_lost',
          compactPayload: { stageCode: 'umrah_tawaf' }
        }
      });
      expect(r1.statusCode).toBe(200);
      const b1 = r1.json();
      expect(b1.accepted).toBe(true);
      expect(b1.deduplicated).toBe(false);
      expect(typeof b1.ackId).toBe('string');
      expect(typeof b1.receivedAtMs).toBe('number');
      expect(b1.journeyAlertId).toBeTruthy();

      const alert = inst.db
        .prepare('SELECT * FROM journey_alerts WHERE id = ?')
        .get(b1.journeyAlertId) as Record<string, unknown>;
      expect(alert.type).toBe('guide_referral');
      expect(alert.preset_help_type).toBe('pilgrim_lost');
      expect(Number(alert.recorded_at_ms)).toBe(deviceTime);
      expect(Number(alert.escalation_timeout_minutes)).toBe(5);
      expect(alert.status).toBe('active');
      expect(alert.tier1_routing_mode).toBeTruthy();

      // 2. Duplicate clientEventId is idempotent (no second alert)
      const r1Dup = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-lost-1',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: t0,
          recordedAtMs: deviceTime,
          eventType: 'pilgrim_lost',
          compactPayload: { stageCode: 'umrah_tawaf' }
        }
      });
      expect(r1Dup.statusCode).toBe(200);
      expect(r1Dup.json().deduplicated).toBe(true);
      expect(r1Dup.json().journeyAlertId).toBeNull();

      // 3. pilgrim_finished is log-only: ZERO alert, ZERO ritual completion
      const beforeAlerts = Number(
        (inst.db.prepare('SELECT COUNT(*) AS c FROM journey_alerts').get() as { c: number }).c
      );
      const rFin = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-finished-1',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: t0,
          recordedAtMs: deviceTime,
          eventType: 'pilgrim_finished',
          compactPayload: { stageCode: 'umrah_tawaf' }
        }
      });
      expect(rFin.statusCode).toBe(200);
      expect(rFin.json().journeyAlertId).toBeNull();
      const afterAlerts = Number(
        (inst.db.prepare('SELECT COUNT(*) AS c FROM journey_alerts').get() as { c: number }).c
      );
      expect(afterAlerts).toBe(beforeAlerts);

      // 4. Reject forbidden PII on preset help wire
      const rPii = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-pii-bad',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: t0,
          recordedAtMs: deviceTime,
          eventType: 'pilgrim_need_help',
          compactPayload: { name: 'Should Be Rejected' }
        }
      });
      expect(rPii.statusCode).toBe(400);

      // 5. Non-preset guide_referral keeps default 10-min escalation
      const rGuide = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'non-preset-guide-1',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: t0,
          recordedAtMs: deviceTime,
          eventType: 'guide_referral',
          compactPayload: { stageCode: 'umrah_sai' }
        }
      });
      expect(rGuide.statusCode).toBe(200);
      const guideAlertId = rGuide.json().journeyAlertId as string;

      // Advance 4 min -> neither alert escalated
      inst.ctx.clockService.update({ advanceMs: 4 * 60_000 });
      expect(
        (inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(b1.journeyAlertId) as { status: string }).status
      ).toBe('active');
      expect(
        (inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(guideAlertId) as { status: string }).status
      ).toBe('active');

      // Advance +1 min (= 5 min total) -> preset help escalates ONCE; non-preset guide_referral stays active
      inst.ctx.clockService.update({ advanceMs: 60_000 });
      expect(
        (inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(b1.journeyAlertId) as { status: string }).status
      ).toBe('escalated');
      expect(
        (inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(guideAlertId) as { status: string }).status
      ).toBe('active');

      // Advance +10 min (= 15 min total) -> preset help has ONLY 1 auto_escalated_tier2 event; non-preset now escalated
      inst.ctx.clockService.update({ advanceMs: 10 * 60_000 });
      const escalations = Number(
        (
          inst.db
            .prepare(
              "SELECT COUNT(*) AS c FROM journey_alert_events WHERE alert_id = ? AND event_type = 'auto_escalated_tier2'"
            )
            .get(b1.journeyAlertId) as { c: number }
        ).c
      );
      expect(escalations).toBe(1);
      expect(
        (inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(guideAlertId) as { status: string }).status
      ).toBe('escalated');

      // 6. tier2_fallback when hotel_only and cap_journey_operations = 0 (D-031/D-035)
      inst.db
        .prepare("UPDATE hotels SET cap_journey_operations = 0, tier1_routing_mode = 'hotel_only' WHERE id = ?")
        .run(watch.hotel_id);
      inst.db
        .prepare("UPDATE pilgrim_groups SET tier1_routing_mode = 'hotel_only' WHERE id = ?")
        .run(watch.group_id);
      const rExh = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-exhausted-fallback',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: inst.ctx.clockService.nowMs(),
          recordedAtMs: Date.now(),
          eventType: 'pilgrim_exhausted',
          compactPayload: {}
        }
      });
      expect(rExh.statusCode).toBe(200);
      const exhAlert = inst.db
        .prepare('SELECT tier1_routing_mode, preset_help_type FROM journey_alerts WHERE id = ?')
        .get(rExh.json().journeyAlertId) as { tier1_routing_mode: string; preset_help_type: string };
      expect(exhAlert.tier1_routing_mode).toBe('tier2_fallback');
      expect(exhAlert.preset_help_type).toBe('pilgrim_exhausted');

      // Also verify pilgrim_need_help opens a preset_help_type alert with 5-min escalation timeout
      const rNeed = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId: watch.id,
          clientEventId: 'preset-need-help-1',
          stateEpoch: Number(watch.state_epoch),
          simTimestampMs: inst.ctx.clockService.nowMs(),
          recordedAtMs: Date.now(),
          eventType: 'pilgrim_need_help',
          compactPayload: {}
        }
      });
      expect(rNeed.statusCode).toBe(200);
      const needAlert = inst.db
        .prepare('SELECT preset_help_type, escalation_timeout_minutes FROM journey_alerts WHERE id = ?')
        .get(rNeed.json().journeyAlertId) as { preset_help_type: string; escalation_timeout_minutes: number };
      expect(needAlert.preset_help_type).toBe('pilgrim_need_help');
      expect(Number(needAlert.escalation_timeout_minutes)).toBe(5);

      // 7. Watch session can access /api/v1/map/status; unauthenticated caller gets 401
      const mapUnauth = await inst.app.inject({ method: 'GET', url: '/api/v1/map/status' });
      expect(mapUnauth.statusCode).toBe(401);
      const mapWatch = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/map/status',
        headers: { cookie: watchCookie }
      });
      expect(mapWatch.statusCode).toBe(200);
    } finally {
      await inst.close();
    }
  });
});
