-- Smart Pilgrim Watch — Phase 1 SQLite Schema (WAL, FOREIGN KEYS = ON)
-- Canonical reference: specs/001-phase1-simulation-platform/data-model.md

CREATE TABLE IF NOT EXISTS hotels (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL,
  lat REAL,
  lon REAL,
  tier1_routing_mode TEXT NOT NULL CHECK (tier1_routing_mode IN ('supervisor_only', 'hotel_only', 'co_tier1')),
  cap_device_health INTEGER NOT NULL DEFAULT 0 CHECK (cap_device_health IN (0, 1)),
  cap_live_location INTEGER NOT NULL DEFAULT 0 CHECK (cap_live_location IN (0, 1)),
  cap_route_compliance_off_route INTEGER NOT NULL DEFAULT 0 CHECK (cap_route_compliance_off_route IN (0, 1)),
  cap_sos_awareness_readonly INTEGER NOT NULL DEFAULT 0 CHECK (cap_sos_awareness_readonly IN (0, 1)),
  cap_sos_response INTEGER NOT NULL DEFAULT 0 CHECK (cap_sos_response IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN (
    'group_supervisor',
    'operations_room_operator',
    'system_admin',
    'ministry_viewer',
    'hotel_inventory_staff',
    'hotel_operations_staff'
  )),
  hotel_id TEXT REFERENCES hotels(id),
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  CHECK (
    (role IN ('hotel_inventory_staff', 'hotel_operations_staff') AND hotel_id IS NOT NULL) OR
    (role NOT IN ('hotel_inventory_staff', 'hotel_operations_staff') AND hotel_id IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS waypoint_routes (
  id TEXT PRIMARY KEY,
  group_id TEXT,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  version INTEGER NOT NULL,
  waypoints_json TEXT NOT NULL,
  published_at_sim_ms INTEGER NOT NULL,
  is_approved INTEGER NOT NULL DEFAULT 1 CHECK (is_approved IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pilgrim_groups (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  default_route_id TEXT REFERENCES waypoint_routes(id),
  tier1_routing_mode TEXT CHECK (tier1_routing_mode IS NULL OR tier1_routing_mode IN ('supervisor_only', 'hotel_only', 'co_tier1')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_group_assignments (
  user_id TEXT NOT NULL REFERENCES users(id),
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  PRIMARY KEY (user_id, group_id)
);

CREATE TABLE IF NOT EXISTS assembly_points (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  radius_m REAL NOT NULL DEFAULT 20
);

CREATE TABLE IF NOT EXISTS pilgrims (
  id TEXT PRIMARY KEY,
  name_enc TEXT,
  passport_id_enc TEXT,
  external_ref_id_enc TEXT,
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  accommodation_room TEXT,
  accommodation_camp TEXT,
  accommodation_tent TEXT,
  anonymized_token TEXT UNIQUE,
  is_anonymized INTEGER NOT NULL DEFAULT 0 CHECK (is_anonymized IN (0, 1)),
  anonymized_at TEXT,
  created_at_sim_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hotel_stays (
  id TEXT PRIMARY KEY,
  pilgrim_id TEXT NOT NULL REFERENCES pilgrims(id),
  hotel_id TEXT NOT NULL REFERENCES hotels(id),
  room TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'ended_return', 'ended_keep_transfer', 'ended_checkout')),
  hotel_view_active INTEGER NOT NULL DEFAULT 1 CHECK (hotel_view_active IN (0, 1)),
  started_at_sim_ms INTEGER NOT NULL,
  ended_at_sim_ms INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_hotel_stays_active_pilgrim
  ON hotel_stays(pilgrim_id)
  WHERE status = 'active';

-- Separate table for defense-in-depth medical isolation (D-026, D-037)
CREATE TABLE IF NOT EXISTS pilgrim_medical_profiles (
  pilgrim_id TEXT PRIMARY KEY REFERENCES pilgrims(id),
  blood_type_enc TEXT,
  chronic_illnesses_enc TEXT,
  consent_granted INTEGER NOT NULL DEFAULT 0 CHECK (consent_granted IN (0, 1)),
  consent_granted_at TEXT,
  consent_revoked_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watches (
  id TEXT PRIMARY KEY,
  pool_status TEXT NOT NULL CHECK (pool_status IN (
    'available',
    'assigned',
    'returned_pending_reset',
    'maintenance',
    'ownership_transferred_kept'
  )),
  current_hotel_id TEXT REFERENCES hotels(id),
  kept_by_pilgrim_id TEXT REFERENCES pilgrims(id),
  inventory_ownership_type TEXT NOT NULL DEFAULT 'unspecified',
  battery_pct INTEGER NOT NULL DEFAULT 100 CHECK (battery_pct >= 0 AND battery_pct <= 100),
  connection_status TEXT NOT NULL CHECK (connection_status IN ('connected', 'offline', 'standby')),
  duty_cycle_mode TEXT NOT NULL CHECK (duty_cycle_mode IN ('normal', 'sos', 'standby')),
  active_route_id TEXT REFERENCES waypoint_routes(id),
  synced_route_version INTEGER,
  synced_at_sim_ms INTEGER,
  state_epoch INTEGER NOT NULL DEFAULT 1,
  device_has_pilgrim_data INTEGER NOT NULL DEFAULT 0 CHECK (device_has_pilgrim_data IN (0, 1)),
  simulated_device_state_json TEXT,
  last_seen_sim_ms INTEGER,
  last_lat REAL,
  last_lon REAL
);

CREATE TABLE IF NOT EXISTS watch_hotel_assignments (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT NOT NULL REFERENCES hotels(id),
  assigned_at_sim_ms INTEGER NOT NULL,
  released_at_sim_ms INTEGER,
  release_reason TEXT CHECK (release_reason IS NULL OR release_reason IN ('transferred_hotel', 'kept_by_pilgrim', 'retired'))
);

CREATE TABLE IF NOT EXISTS watch_pilgrim_assignments (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT NOT NULL REFERENCES hotels(id),
  pilgrim_id TEXT NOT NULL REFERENCES pilgrims(id),
  started_at_sim_ms INTEGER NOT NULL,
  ended_at_sim_ms INTEGER,
  end_reason TEXT CHECK (end_reason IS NULL OR end_reason IN ('returned', 'kept_same_pilgrim', 'reassigned')),
  active_in_hotel_view INTEGER NOT NULL DEFAULT 1 CHECK (active_in_hotel_view IN (0, 1))
);

CREATE TABLE IF NOT EXISTS watch_lifecycle_events (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT REFERENCES hotels(id),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'pool_assigned',
    'issued_to_pilgrim',
    'returned_pending_reset',
    'clean_and_wipe_completed',
    'kept_same_pilgrim_transfer',
    'subsequent_user_transfer_wipe',
    'maintenance_flag',
    'maintenance_cleared'
  )),
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  device_status_note TEXT,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_commands (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  command_type TEXT NOT NULL CHECK (command_type IN (
    'route_switch',
    'duty_cycle',
    'ping_status',
    'route_sync',
    'sos_closed'
  )),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'delivered', 'acknowledged', 'failed')),
  result TEXT CHECK (result IS NULL OR result IN ('applied', 'rejected')),
  issued_by_user_id TEXT NOT NULL REFERENCES users(id),
  issued_by_role TEXT NOT NULL,
  created_sim_ms INTEGER NOT NULL,
  delivered_sim_ms INTEGER,
  acked_sim_ms INTEGER
);

CREATE TABLE IF NOT EXISTS telemetry_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  assignment_id TEXT REFERENCES watch_pilgrim_assignments(id),
  pilgrim_id TEXT REFERENCES pilgrims(id),
  client_event_id TEXT NOT NULL,
  command_id TEXT REFERENCES watch_commands(id),
  seq INTEGER NOT NULL,
  state_epoch INTEGER NOT NULL,
  lat REAL,
  lon REAL,
  battery_pct INTEGER,
  connection_status TEXT NOT NULL,
  route_status TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'location',
    'sos',
    'off_route',
    'battery_low',
    'route_outdated',
    'command_ack'
  )),
  sim_timestamp_ms INTEGER NOT NULL,
  ingested_wall_at TEXT NOT NULL,
  UNIQUE (watch_id, client_event_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('sos', 'off_route', 'low_battery', 'lost_connection')),
  status TEXT NOT NULL CHECK (status IN ('active', 'acknowledged', 'escalated', 'resolved', 'false_alarm', 'auto_cleared')),
  watch_id TEXT NOT NULL REFERENCES watches(id),
  assignment_id TEXT REFERENCES watch_pilgrim_assignments(id),
  pilgrim_id TEXT NOT NULL REFERENCES pilgrims(id),
  hotel_id TEXT REFERENCES hotels(id),
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  tier1_routing_mode TEXT NOT NULL CHECK (tier1_routing_mode IN ('supervisor_only', 'hotel_only', 'co_tier1', 'tier2_fallback')),
  owner_user_id TEXT REFERENCES users(id),
  owner_role TEXT,
  opened_sim_ms INTEGER NOT NULL,
  acknowledged_sim_ms INTEGER,
  escalated_sim_ms INTEGER,
  last_reflagged_sim_ms INTEGER,
  closed_sim_ms INTEGER,
  closed_by_user_id TEXT REFERENCES users(id),
  closure_reason TEXT,
  fallback_to_tier2_reason TEXT,
  last_lat REAL,
  last_lon REAL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_one_open_per_watch_type
  ON alerts(watch_id, type)
  WHERE status IN ('active', 'acknowledged', 'escalated');

CREATE TABLE IF NOT EXISTS alert_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id TEXT NOT NULL REFERENCES alerts(id),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'opened',
    'repeat_sos_followup',
    'repeat_off_route_point',
    'acknowledged',
    'ack_conflict_rejected',
    'escalated_tier2',
    'reflagged',
    'manual_escalated',
    'tier2_takeover',
    'missing_tier1_fallback',
    'returned_to_route_note',
    'auto_cleared',
    'resolved',
    'false_alarm'
  )),
  actor_user_id TEXT REFERENCES users(id),
  actor_role TEXT,
  lat REAL,
  lon REAL,
  note TEXT,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id TEXT NOT NULL REFERENCES alerts(id),
  channel TEXT NOT NULL CHECK (channel IN ('sms', 'push', 'voice')),
  recipient_role TEXT NOT NULL,
  recipient_user_id TEXT REFERENCES users(id),
  template_key TEXT NOT NULL,
  message_en TEXT NOT NULL,
  message_ar TEXT NOT NULL,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_user_id TEXT REFERENCES users(id),
  actor_role TEXT,
  actor_hotel_id TEXT REFERENCES hotels(id),
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('allowed', 'denied', 'conflict')),
  sensitive_data_accessed INTEGER NOT NULL DEFAULT 0 CHECK (sensitive_data_accessed IN (0, 1)),
  metadata_json TEXT,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
  BEFORE UPDATE ON audit_logs
  BEGIN
    SELECT RAISE(ABORT, 'audit_logs is immutable');
  END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
  BEFORE DELETE ON audit_logs
  BEGIN
    SELECT RAISE(ABORT, 'audit_logs is immutable');
  END;

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by_user_id TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS simulation_clock_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sim_now_ms INTEGER NOT NULL,
  speed_multiplier INTEGER NOT NULL CHECK (speed_multiplier IN (1, 10, 60)),
  is_paused INTEGER NOT NULL DEFAULT 0 CHECK (is_paused IN (0, 1)),
  updated_at TEXT NOT NULL
);

-- Feature 002 (D-052): per-watch pilgrim access codes. Only the SHA-256 hash is stored;
-- the raw code is shown once when issued and is exchanged for a watch-scoped session.
CREATE TABLE IF NOT EXISTS watch_access_codes (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  code_hash TEXT NOT NULL UNIQUE,
  created_by_user_id TEXT REFERENCES users(id),
  created_at_wall TEXT NOT NULL,
  created_sim_ms INTEGER NOT NULL,
  revoked_at_wall TEXT,
  revoked_at_sim_ms INTEGER,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_watch_access_codes_watch_active
  ON watch_access_codes(watch_id)
  WHERE revoked_at_wall IS NULL;
