-- Smart Pilgrim Watch — Feature 002 Additive SQLite Schema (WAL, FOREIGN KEYS = ON)
-- Canonical reference: specs/002-ai-ritual-companion/data-model.md
-- Strictly non-destructive: preserves ALL Feature 001 tables, CHECK constraints, and audit_logs triggers untouched.

CREATE TABLE IF NOT EXISTS ritual_content_packages (
  id TEXT PRIMARY KEY,
  package_key TEXT NOT NULL,
  content_version TEXT NOT NULL,
  approval_status TEXT NOT NULL CHECK (approval_status IN ('draft_synthetic', 'scholarly_approved')),
  reviewer_authority TEXT,
  approved_at TEXT,
  provenance_json TEXT NOT NULL CHECK (length(trim(provenance_json)) > 0),
  rules_json TEXT NOT NULL,
  assistant_intents_json TEXT NOT NULL,
  audio_manifest_json TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (package_key, content_version),
  CHECK (
    approval_status = 'draft_synthetic' OR
    (
      approval_status = 'scholarly_approved' AND
      reviewer_authority IS NOT NULL AND
      length(trim(reviewer_authority)) > 0 AND
      approved_at IS NOT NULL
    )
  )
);

CREATE TABLE IF NOT EXISTS journey_templates (
  id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  pathway_type TEXT NOT NULL CHECK (pathway_type IN ('umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad')),
  ritual_package_id TEXT NOT NULL REFERENCES ritual_content_packages(id),
  default_route_id TEXT REFERENCES waypoint_routes(id),
  default_assembly_point_id TEXT REFERENCES assembly_points(id),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pilgrim_journeys (
  id TEXT PRIMARY KEY,
  pilgrim_id TEXT NOT NULL REFERENCES pilgrims(id),
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT REFERENCES hotels(id),
  hotel_stay_id TEXT REFERENCES hotel_stays(id),
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  template_id TEXT NOT NULL REFERENCES journey_templates(id),
  pathway_type TEXT NOT NULL CHECK (pathway_type IN ('umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad')),
  ritual_package_id TEXT NOT NULL REFERENCES ritual_content_packages(id),
  assigned_route_id TEXT REFERENCES waypoint_routes(id),
  assigned_assembly_point_id TEXT REFERENCES assembly_points(id),
  pref_locale TEXT NOT NULL DEFAULT 'ar' CHECK (pref_locale IN ('ar', 'en')),
  pref_volume_pct INTEGER NOT NULL DEFAULT 80 CHECK (pref_volume_pct >= 0 AND pref_volume_pct <= 100),
  pref_default_visual_mode TEXT NOT NULL DEFAULT 'simple_primary' CHECK (pref_default_visual_mode IN ('simple_primary', 'high_contrast')),
  status TEXT NOT NULL CHECK (status IN ('provisioned', 'active', 'ended_return', 'kept_detached', 'anonymized')),
  current_stage_summary TEXT,
  hotel_view_active INTEGER NOT NULL DEFAULT 1 CHECK (hotel_view_active IN (0, 1)),
  started_at_sim_ms INTEGER NOT NULL,
  ended_at_sim_ms INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pilgrim_journeys_active_watch
  ON pilgrim_journeys(watch_id)
  WHERE status IN ('provisioned', 'active');

CREATE TABLE IF NOT EXISTS provisioning_jobs (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES watches(id),
  hotel_id TEXT REFERENCES hotels(id),
  journey_id TEXT REFERENCES pilgrim_journeys(id),
  template_id TEXT REFERENCES journey_templates(id),
  ritual_package_id TEXT NOT NULL REFERENCES ritual_content_packages(id),
  channel_mode TEXT NOT NULL DEFAULT 'hotel_provisioning_local',
  bundle_manifest_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'transferring', 'verified', 'applied', 'failed')),
  initiated_by_user_id TEXT NOT NULL REFERENCES users(id),
  initiated_by_role TEXT NOT NULL,
  created_sim_ms INTEGER NOT NULL,
  completed_sim_ms INTEGER,
  failure_reason TEXT
);

CREATE TABLE IF NOT EXISTS field_iot_events (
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
    'operational_sync_ack'
  )),
  compact_payload_json TEXT NOT NULL,
  sim_timestamp_ms INTEGER NOT NULL,
  ingested_wall_at TEXT NOT NULL,
  UNIQUE (watch_id, client_event_id)
);

CREATE TABLE IF NOT EXISTS journey_alerts (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('guide_referral', 'ritual_sequence_conflict')),
  status TEXT NOT NULL CHECK (status IN ('active', 'acknowledged', 'escalated', 'disposed')),
  watch_id TEXT NOT NULL REFERENCES watches(id),
  journey_id TEXT REFERENCES pilgrim_journeys(id),
  pilgrim_id TEXT NOT NULL REFERENCES pilgrims(id),
  hotel_id TEXT REFERENCES hotels(id),
  hotel_view_active INTEGER NOT NULL DEFAULT 1 CHECK (hotel_view_active IN (0, 1)),
  group_id TEXT NOT NULL REFERENCES pilgrim_groups(id),
  compact_summary_en TEXT NOT NULL,
  compact_summary_ar TEXT NOT NULL,
  owner_user_id TEXT REFERENCES users(id),
  owner_role TEXT,
  opened_sim_ms INTEGER NOT NULL,
  acknowledged_sim_ms INTEGER,
  escalated_sim_ms INTEGER,
  closed_sim_ms INTEGER
);

CREATE TABLE IF NOT EXISTS journey_alert_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  alert_id TEXT NOT NULL REFERENCES journey_alerts(id),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'opened',
    'acknowledged',
    'manual_escalated',
    'auto_escalated_tier2',
    'disposition_recorded'
  )),
  actor_user_id TEXT REFERENCES users(id),
  actor_role TEXT,
  note TEXT,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS journey_alert_dispositions (
  id TEXT PRIMARY KEY,
  alert_id TEXT NOT NULL REFERENCES journey_alerts(id),
  disposition TEXT NOT NULL CHECK (disposition IN ('resolved_with_assistance', 'handed_over', 'unresolved_escalated')),
  transferred_to_role TEXT,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  note TEXT NOT NULL,
  sim_timestamp_ms INTEGER NOT NULL,
  wall_timestamp TEXT NOT NULL
);
