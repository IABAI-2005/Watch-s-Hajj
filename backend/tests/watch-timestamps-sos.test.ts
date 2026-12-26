import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase, applySchema, applySchemaV2, applySchemaV3 } from '../src/db/client.ts';
import { seedDatabase } from '../src/db/seed.ts';
import crypto from 'node:crypto';
import { createTestApp, loginAs } from './test-helpers.ts';

function getAssignedWatchId(db: ReturnType<typeof openDatabase>): string {
  const row = db
    .prepare("SELECT id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 ORDER BY id ASC LIMIT 1")
    .get() as { id: string };
  return row.id;
}

describe('Feature 003 Phase 1 — Schema v3, Timestamps, Late SOS & Field IoT Rebuild', () => {
  it('rebuilds field_iot_events non-destructively in an upgraded Feature 002 DB and is idempotent', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spw-v3-mig-'));
    const dbPath = path.join(tmpDir, 'upgrade.sqlite');
    try {
      const db = openDatabase(dbPath);
      const schemaV1 = path.resolve(process.cwd(), 'src/db/schema.sql');
      applySchema(db, schemaV1);
      applySchemaV2(db);
      seedDatabase(db, crypto.randomBytes(32));

      const watchId = getAssignedWatchId(db);
      const legacyTs = 1_700_000_123_456;
      db.prepare(`
        INSERT INTO field_iot_events (
          watch_id, journey_id, pilgrim_id, client_event_id, state_epoch,
          event_type, compact_payload_json, sim_timestamp_ms, ingested_wall_at
        ) VALUES (?, NULL, NULL, 'legacy-ev-1', 1, 'stage_summary', '{}', ?, ?)
      `).run(watchId, legacyTs, new Date().toISOString());

      // First run rebuilds table and preserves 100% of rows
      applySchemaV3(db);
      const row = db
        .prepare("SELECT * FROM field_iot_events WHERE client_event_id = 'legacy-ev-1'")
        .get() as Record<string, unknown>;
      expect(row).toBeDefined();
      expect(Number(row.recorded_at_ms)).toBe(legacyTs);
      expect(row.gps_timestamp_ms).toBeNull();

      // New preset help event_type values are accepted by expanded CHECK constraint
      const ddl = (
        db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='field_iot_events'").get() as { sql: string }
      ).sql;
      expect(ddl).toContain("'pilgrim_lost'");
      expect(ddl).toContain("'pilgrim_exhausted'");
      expect(ddl).toContain("'pilgrim_need_help'");
      expect(ddl).toContain("'pilgrim_finished'");

      // Second run is strictly idempotent
      applySchemaV3(db);
      const cnt = (db.prepare('SELECT COUNT(*) AS cnt FROM field_iot_events').get() as { cnt: number }).cnt;
      expect(Number(cnt)).toBe(1);

      db.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('preserves device recordedAtMs & gpsTimestampMs without overwrite and returns ack metadata', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watchId = getAssignedWatchId(inst.db);
      const deviceTime = Date.now() - 12_000;
      const gpsTime = Date.now() - 13_500;

      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchId}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code } = issue.json();

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      const up = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId,
          clientEventId: 'ts-check-1',
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: 999,
          recordedAtMs: deviceTime,
          gpsTimestampMs: gpsTime,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 88,
          connectionStatus: 'connected',
          routeStatus: 'no_route',
          eventType: 'location'
        }
      });
      expect(up.statusCode).toBe(200);
      const body = up.json();
      expect(body.accepted).toBe(true);
      expect(body.deduplicated).toBe(false);
      expect(typeof body.receivedAtMs).toBe('number');
      expect(typeof body.ackId).toBe('string');

      const stored = inst.db
        .prepare("SELECT sim_timestamp_ms, recorded_at_ms, gps_timestamp_ms FROM telemetry_events WHERE client_event_id = 'ts-check-1'")
        .get() as { sim_timestamp_ms: number; recorded_at_ms: number; gps_timestamp_ms: number };
      expect(Number(stored.recorded_at_ms)).toBe(deviceTime);
      expect(Number(stored.gps_timestamp_ms)).toBe(gpsTime);
      expect(Number(stored.sim_timestamp_ms)).not.toBe(999);

      // Duplicate clientEventId is deduplicated
      const dup = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId,
          clientEventId: 'ts-check-1',
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: 123,
          recordedAtMs: deviceTime,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 88,
          connectionStatus: 'connected',
          routeStatus: 'no_route',
          eventType: 'location'
        }
      });
      expect(dup.json().deduplicated).toBe(true);
    } finally {
      await inst.close();
    }
  });

  it('flags late SOS via server wall clock Date.now() vs recordedAtMs while escalating from sim receipt clock', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watchId = getAssignedWatchId(inst.db);

      // Deliberately shift the simulation clock far into the future to prove H2 isolation
      const simClock = inst.ctx.clockService.nowMs();
      const pressedFiveMinAgoWall = Date.now() - 5 * 60_000;

      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchId}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code } = issue.json();

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      const sos = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId,
          clientEventId: 'late-sos-1',
          seq: 2,
          stateEpoch: 1,
          simTimestampMs: pressedFiveMinAgoWall,
          recordedAtMs: pressedFiveMinAgoWall,
          queuedOffline: true,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 50,
          connectionStatus: 'connected',
          routeStatus: 'no_route',
          eventType: 'sos'
        }
      });
      expect(sos.statusCode).toBe(200);

      const alert = inst.db
        .prepare("SELECT * FROM alerts WHERE watch_id = ? AND type = 'sos' ORDER BY opened_sim_ms DESC LIMIT 1")
        .get(watchId) as { id: string; is_late_sos: number; device_pressed_at_ms: number; opened_sim_ms: number; status: string };
      expect(alert.is_late_sos).toBe(1);
      expect(Number(alert.device_pressed_at_ms)).toBe(pressedFiveMinAgoWall);
      expect(Number(alert.opened_sim_ms)).toBeGreaterThanOrEqual(simClock);
      expect(alert.status).toBe('active');

      // D-030: Repeat SOS attaches to the open incident instead of opening a duplicate alert
      const repeatSos = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId,
          clientEventId: 'late-sos-repeat',
          seq: 3,
          stateEpoch: 1,
          simTimestampMs: Date.now(),
          recordedAtMs: Date.now(),
          queuedOffline: false,
          lat: 21.4226,
          lon: 39.8263,
          batteryPct: 49,
          connectionStatus: 'connected',
          routeStatus: 'no_route',
          eventType: 'sos'
        }
      });
      expect(repeatSos.statusCode).toBe(200);
      const sosAlertCount = Number(
        (inst.db.prepare("SELECT COUNT(*) AS c FROM alerts WHERE watch_id = ? AND type = 'sos'").get(watchId) as { c: number }).c
      );
      expect(sosAlertCount).toBe(1);
      const followups = Number(
        (
          inst.db
            .prepare("SELECT COUNT(*) AS c FROM alert_events WHERE alert_id = ? AND event_type = 'repeat_sos_followup'")
            .get(alert.id) as { c: number }
        ).c
      );
      expect(followups).toBe(1);

      // Escalation runs strictly from server receipt opened_sim_ms (3 min), NOT device_pressed_at_ms (5 min old)
      inst.ctx.clockService.update({ advanceMs: 2 * 60_000 });
      expect(
        (inst.db.prepare('SELECT status FROM alerts WHERE id = ?').get(alert.id) as { status: string }).status
      ).toBe('active');
      inst.ctx.clockService.update({ advanceMs: 60_000 });
      expect(
        (inst.db.prepare('SELECT status FROM alerts WHERE id = ?').get(alert.id) as { status: string }).status
      ).toBe('escalated');
    } finally {
      await inst.close();
    }
  });

  it.each([
    { label: 'fresh online SOS -> not late', ageMs: 2_000, queuedOffline: false, expectedLate: 0 },
    { label: 'delayed online SOS (61 s) -> late', ageMs: 61_000, queuedOffline: false, expectedLate: 1 },
    { label: 'fresh offline-queued SOS -> late', ageMs: 2_000, queuedOffline: true, expectedLate: 1 }
  ])('MC/DC late-SOS flag: $label', async ({ ageMs, queuedOffline, expectedLate }) => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watchId = getAssignedWatchId(inst.db);
      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchId}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: issue.json().code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      const recordedAtMs = Date.now() - ageMs;
      const res = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: watchCookie },
        payload: {
          watchId,
          clientEventId: `mcdc-sos-${ageMs}-${queuedOffline}`,
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: recordedAtMs,
          recordedAtMs,
          queuedOffline,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 80,
          connectionStatus: 'connected',
          routeStatus: 'no_route',
          eventType: 'sos'
        }
      });
      expect(res.statusCode).toBe(200);
      const row = inst.db
        .prepare("SELECT is_late_sos FROM alerts WHERE watch_id = ? AND type = 'sos' ORDER BY opened_sim_ms DESC LIMIT 1")
        .get(watchId) as { is_late_sos: number };
      expect(row.is_late_sos).toBe(expectedLate);
    } finally {
      await inst.close();
    }
  });
});
