import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type SqliteDb = DatabaseSync;

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function applySchemaV2(db: DatabaseSync, schemaV2Path?: string): void {
  // Idempotently add 6th independent hotel capability flag (D-043) defaulting to 0
  const hotelCols = db.prepare('PRAGMA table_info(hotels)').all() as Array<{ name: string }>;
  const hasJourneyOps = hotelCols.some((c) => c.name === 'cap_journey_operations');
  if (!hasJourneyOps) {
    db.exec(
      'ALTER TABLE hotels ADD COLUMN cap_journey_operations INTEGER NOT NULL DEFAULT 0 CHECK (cap_journey_operations IN (0, 1));'
    );
  }
  const resolvedV2 = schemaV2Path ?? path.join(__dirname, 'schema-v2.sql');
  const ddlV2 = fs.readFileSync(resolvedV2, 'utf8');
  db.exec(ddlV2);
}

export function applySchemaV3(db: DatabaseSync, schemaV3Path?: string): void {
  // Idempotent timestamp columns on telemetry_events (D-056)
  const telCols = db.prepare('PRAGMA table_info(telemetry_events)').all() as Array<{ name: string }>;
  if (!telCols.some((c) => c.name === 'recorded_at_ms')) {
    db.exec('ALTER TABLE telemetry_events ADD COLUMN recorded_at_ms INTEGER;');
  }
  if (!telCols.some((c) => c.name === 'gps_timestamp_ms')) {
    db.exec('ALTER TABLE telemetry_events ADD COLUMN gps_timestamp_ms INTEGER;');
  }

  // Idempotent late-SOS columns on alerts (FR-005, 2026-12-26 clarification)
  const alertCols = db.prepare('PRAGMA table_info(alerts)').all() as Array<{ name: string }>;
  if (!alertCols.some((c) => c.name === 'device_pressed_at_ms')) {
    db.exec('ALTER TABLE alerts ADD COLUMN device_pressed_at_ms INTEGER;');
  }
  if (!alertCols.some((c) => c.name === 'is_late_sos')) {
    db.exec('ALTER TABLE alerts ADD COLUMN is_late_sos INTEGER NOT NULL DEFAULT 0 CHECK (is_late_sos IN (0, 1));');
  }

  // Idempotent Phase 2 T2.3 preset-help columns on journey_alerts (D-055, data-model.md §1.1)
  const jaCols = db.prepare('PRAGMA table_info(journey_alerts)').all() as Array<{ name: string }>;
  if (!jaCols.some((c) => c.name === 'preset_help_type')) {
    db.exec(
      "ALTER TABLE journey_alerts ADD COLUMN preset_help_type TEXT CHECK (preset_help_type IS NULL OR preset_help_type IN ('pilgrim_lost', 'pilgrim_exhausted', 'pilgrim_need_help'));"
    );
  }
  if (!jaCols.some((c) => c.name === 'recorded_at_ms')) {
    db.exec('ALTER TABLE journey_alerts ADD COLUMN recorded_at_ms INTEGER;');
  }
  if (!jaCols.some((c) => c.name === 'escalation_timeout_minutes')) {
    db.exec('ALTER TABLE journey_alerts ADD COLUMN escalation_timeout_minutes INTEGER;');
  }
  if (!jaCols.some((c) => c.name === 'tier1_routing_mode')) {
    db.exec('ALTER TABLE journey_alerts ADD COLUMN tier1_routing_mode TEXT;');
  }

  // Idempotent Phase 3 T3.1 hotel-route columns on waypoint_routes (D-053, data-model.md §1.1)
  const routeCols = db.prepare('PRAGMA table_info(waypoint_routes)').all() as Array<{ name: string }>;
  if (!routeCols.some((c) => c.name === 'hotel_id')) {
    db.exec('ALTER TABLE waypoint_routes ADD COLUMN hotel_id TEXT REFERENCES hotels(id);');
  }
  if (!routeCols.some((c) => c.name === 'activity_times_json')) {
    db.exec('ALTER TABLE waypoint_routes ADD COLUMN activity_times_json TEXT;');
  }
  if (!routeCols.some((c) => c.name === 'turn_points_json')) {
    db.exec('ALTER TABLE waypoint_routes ADD COLUMN turn_points_json TEXT;');
  }
  if (!routeCols.some((c) => c.name === 'approved_by_user_id')) {
    db.exec('ALTER TABLE waypoint_routes ADD COLUMN approved_by_user_id TEXT REFERENCES users(id);');
  }
  if (!routeCols.some((c) => c.name === 'approved_at')) {
    db.exec('ALTER TABLE waypoint_routes ADD COLUMN approved_at TEXT;');
  }

  // PO-approved idempotent non-destructive rebuild of field_iot_events (D-055, Phase 1 T1.3)
  const iotMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'field_iot_events'")
    .get() as { sql: string } | undefined;
  if (iotMeta && !iotMeta.sql.includes("'pilgrim_lost'")) {
    withImmediateTransaction(db, () => {
      const beforeRow = db.prepare('SELECT COUNT(*) AS cnt FROM field_iot_events').get() as { cnt: number };
      const beforeCount = Number(beforeRow.cnt);

      db.exec(`
        CREATE TABLE field_iot_events_v3 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          watch_id TEXT NOT NULL REFERENCES watches(id),
          journey_id TEXT REFERENCES pilgrim_journeys(id),
          pilgrim_id TEXT REFERENCES pilgrims(id),
          client_event_id TEXT NOT NULL,
          state_epoch INTEGER NOT NULL,
          event_type TEXT NOT NULL CHECK (event_type IN (
            'stage_summary',
            'guide_referral',
            'ritual_sequence_conflict',
            'confirmation_reversal_notice',
            'operational_sync_ack',
            'pilgrim_lost',
            'pilgrim_exhausted',
            'pilgrim_need_help',
            'pilgrim_finished'
          )),
          compact_payload_json TEXT NOT NULL,
          sim_timestamp_ms INTEGER NOT NULL,
          ingested_wall_at TEXT NOT NULL,
          recorded_at_ms INTEGER,
          gps_timestamp_ms INTEGER,
          UNIQUE (watch_id, client_event_id)
        );
      `);

      db.exec(`
        INSERT INTO field_iot_events_v3 (
          id, watch_id, journey_id, pilgrim_id, client_event_id, state_epoch,
          event_type, compact_payload_json, sim_timestamp_ms, ingested_wall_at,
          recorded_at_ms, gps_timestamp_ms
        )
        SELECT
          id, watch_id, journey_id, pilgrim_id, client_event_id, state_epoch,
          event_type, compact_payload_json, sim_timestamp_ms, ingested_wall_at,
          sim_timestamp_ms, NULL
        FROM field_iot_events;
      `);

      const afterRow = db.prepare('SELECT COUNT(*) AS cnt FROM field_iot_events_v3').get() as { cnt: number };
      const afterCount = Number(afterRow.cnt);
      if (beforeCount !== afterCount) {
        throw new Error(`field_iot_events rebuild row count mismatch: before=${beforeCount}, after=${afterCount}`);
      }

      db.exec('DROP TABLE field_iot_events;');
      db.exec('ALTER TABLE field_iot_events_v3 RENAME TO field_iot_events;');
    });
  }

  const resolvedV3 = schemaV3Path ?? path.join(__dirname, 'schema-v3.sql');
  const ddlV3 = fs.readFileSync(resolvedV3, 'utf8');
  db.exec(ddlV3);
}

export function applySchema(db: DatabaseSync, schemaPath?: string): void {
  const resolved = schemaPath ?? path.join(__dirname, 'schema.sql');
  const ddl = fs.readFileSync(resolved, 'utf8');
  db.exec(ddl);
  if (!schemaPath) {
    applySchemaV2(db);
    applySchemaV3(db);
  }
}

/**
 * Strictly synchronous BEGIN IMMEDIATE transaction helper for node:sqlite DatabaseSync.
 * CRITICAL: Never pass an async callback or await inside `fn` — DatabaseSync is
 * synchronous and shared per process, so awaiting would interleave transactions.
 */
export function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    if (result && typeof (result as unknown as { then?: unknown }).then === 'function') {
      throw new Error('withImmediateTransaction callback must be synchronous (no Promises/await)');
    }
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback failure if SQLite already rolled back
    }
    throw err;
  }
}
