-- Smart Pilgrim Watch — Feature 003 Additive SQLite Schema (WAL, FOREIGN KEYS = ON)
-- Canonical reference: specs/003-watch-offline/data-model.md
-- Strictly non-destructive: preserves ALL Feature 001 and Feature 002 tables, CHECK constraints, and audit_logs triggers.
--
-- Note: Idempotent ALTER TABLE additions are applied in backend/src/db/client.ts (`applySchemaV3`):
--   - telemetry_events.(recorded_at_ms, gps_timestamp_ms)
--   - alerts.(device_pressed_at_ms, is_late_sos)
--   - field_iot_events rebuild (expanding event_type CHECK to 9 values + recorded_at_ms, gps_timestamp_ms)
--   - journey_alerts.(preset_help_type, recorded_at_ms, escalation_timeout_minutes, tier1_routing_mode)  [Phase 2 T2.3 / D-055]
--   - waypoint_routes.(hotel_id, activity_times_json, turn_points_json, approved_by_user_id, approved_at) [Phase 3 T3.1 / D-053]

CREATE TABLE IF NOT EXISTS hotel_packages (
  id TEXT PRIMARY KEY,
  hotel_id TEXT NOT NULL REFERENCES hotels(id),
  version INTEGER NOT NULL,
  checksum_sha256 TEXT NOT NULL,
  manifest_json TEXT NOT NULL,
  map_version TEXT,
  audio_pack_version TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  UNIQUE (hotel_id, version)
);

CREATE TABLE IF NOT EXISTS watch_handovers (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT REFERENCES hotels(id),
  package_id TEXT REFERENCES hotel_packages(id),
  package_complete INTEGER NOT NULL CHECK (package_complete IN (0, 1)),
  gps_permission_ok INTEGER NOT NULL CHECK (gps_permission_ok IN (0, 1)),
  sound_test_ok INTEGER NOT NULL CHECK (sound_test_ok IN (0, 1)),
  airplane_reload_ok INTEGER NOT NULL CHECK (airplane_reload_ok IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
  verified_by_user_id TEXT NOT NULL REFERENCES users(id),
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_device_wipes (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT REFERENCES hotels(id),
  unsent_events_action TEXT NOT NULL CHECK (unsent_events_action IN ('none', 'flushed', 'handed_over')),
  unsent_events_count INTEGER NOT NULL DEFAULT 0,
  indexeddb_wiped INTEGER NOT NULL CHECK (indexeddb_wiped IN (0, 1)),
  cache_wiped INTEGER NOT NULL CHECK (cache_wiped IN (0, 1)),
  wipe_confirmed INTEGER NOT NULL CHECK (wipe_confirmed IN (0, 1)),
  failure_note TEXT,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);
