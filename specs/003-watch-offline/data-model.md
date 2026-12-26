# Data Model: 003-watch-offline

**Feature Branch**: `003-watch-offline`
**Date**: 2026-12-26
**Governance**: `DECISIONS.md` (`D-053`–`D-056`), Constitution `v2.1.0`, clarified `spec.md` (`2026-12-26`).

---

## 1. Server-Side SQLite Additive Schema (`backend/src/db/schema-v3.sql` + `applySchemaV3`)

Executed idempotently from `applySchema()` in `backend/src/db/client.ts` after `applySchemaV2()`. Preserves 100% of Feature 001 and Feature 002 tables, triggers, and rows.

### 1.1 Idempotent `ALTER TABLE` Additions (guarded via `PRAGMA table_info`)

| Table | Column | Type & Constraints | Purpose |
|---|---|---|---|
| `waypoint_routes` | `hotel_id` | `TEXT REFERENCES hotels(id)` (nullable) | Own hotel for `HOS`-authored routes (`D-053`); `NULL` = global/ministry route. |
| `waypoint_routes` | `activity_times_json` | `TEXT` (nullable) | Non-religious staff-entered activity times (JSON array of `{ stageId?, labelAr, labelEn, startsAtMs, endsAtMs? }`). |
| `waypoint_routes` | `turn_points_json` | `TEXT` (nullable) | Precomputed turn points generated deterministically on `OPS`/`ADM` approval (`FR-018`). |
| `waypoint_routes` | `approved_by_user_id` | `TEXT REFERENCES users(id)` (nullable) | Approver audit reference (`OPS`/`ADM`). |
| `waypoint_routes` | `approved_at` | `TEXT` (nullable) | ISO-8601 UTC approval timestamp. |
| `telemetry_events` | `recorded_at_ms` | `INTEGER` (nullable for legacy rows) | Original device wall-clock capture time (`D-056`). Never overwritten. |
| `telemetry_events` | `gps_timestamp_ms` | `INTEGER` (nullable) | Optional GPS fix timestamp (`pos.timestamp`). Never overwritten. |
| `alerts` | `device_pressed_at_ms` | `INTEGER` (nullable) | Original device SOS press time for late-arriving SOS (`FR-005`). |
| `alerts` | `is_late_sos` | `INTEGER NOT NULL DEFAULT 0 CHECK (is_late_sos IN (0, 1))` | `1` when received `> 60 s` after `recorded_at_ms` or queued offline (`2026-12-26`). |
| `journey_alerts` | `preset_help_type` | `TEXT CHECK (preset_help_type IS NULL OR preset_help_type IN ('pilgrim_lost', 'pilgrim_exhausted', 'pilgrim_need_help'))` | Identifies `D-055` preset help alerts. |
| `journey_alerts` | `recorded_at_ms` | `INTEGER` (nullable) | Original device capture time (`D-056`). |
| `journey_alerts` | `escalation_timeout_minutes` | `INTEGER` (nullable) | `5` for `D-055` preset help; `NULL` uses Feature 002 `guide_referral` default (`10`). |
| `journey_alerts` | `tier1_routing_mode` | `TEXT` (nullable) | Resolved `supervisor_only` / `hotel_only` / `co_tier1` / `tier2_fallback` (`D-031`/`D-035`). |

### 1.2 Approved Idempotent Non-Destructive Rebuild: `field_iot_events` (`D-055`, Phase 1 — `T1.3`)
Guarded by inspecting `SELECT sql FROM sqlite_master WHERE type='table' AND name='field_iot_events'` for `'pilgrim_lost'`. Executed in **Phase 1 (`T1.3`)** inside `applySchemaV3()` using a single synchronous `BEGIN IMMEDIATE` transaction so `T1.4` immediately has `recorded_at_ms` and `gps_timestamp_ms` available:
1. Create `field_iot_events_v3`:
   - Preserves all existing columns (`id`, `watch_id`, `journey_id`, `pilgrim_id`, `client_event_id`, `state_epoch`, `event_type`, `compact_payload_json`, `sim_timestamp_ms`, `ingested_wall_at`, `UNIQUE (watch_id, client_event_id)`).
   - Expands `event_type CHECK` to:
     `'stage_summary'`, `'guide_referral'`, `'ritual_sequence_conflict'`, `'confirmation_reversal_notice'`, `'operational_sync_ack'`, `'pilgrim_lost'`, `'pilgrim_exhausted'`, `'pilgrim_need_help'`, `'pilgrim_finished'`.
   - Adds `recorded_at_ms INTEGER` and `gps_timestamp_ms INTEGER`.
2. Copy all existing rows (`recorded_at_ms = sim_timestamp_ms`, `gps_timestamp_ms = NULL`).
3. Verify source row count equals destination row count; throw to roll back on mismatch.
4. `DROP TABLE field_iot_events; ALTER TABLE field_iot_events_v3 RENAME TO field_iot_events;`.

### 1.3 New Additive Tables

- **`hotel_packages`** (`D-053`, `FR-025`):
  - `id TEXT PRIMARY KEY`
  - `hotel_id TEXT NOT NULL REFERENCES hotels(id)`
  - `version INTEGER NOT NULL`
  - `checksum_sha256 TEXT NOT NULL`
  - `manifest_json TEXT NOT NULL` (approved route IDs + precomputed turn points + activity times + map reference + audio pack metadata)
  - `map_version TEXT`
  - `audio_pack_version TEXT`
  - `created_by_user_id TEXT NOT NULL REFERENCES users(id)`
  - `created_at TEXT NOT NULL`
  - `is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))`
  - `UNIQUE (hotel_id, version)`

- **`watch_handovers`** (`FR-026`):
  - `id TEXT PRIMARY KEY`
  - `watch_id TEXT NOT NULL REFERENCES watches(id)`
  - `hotel_id TEXT REFERENCES hotels(id)`
  - `package_id TEXT REFERENCES hotel_packages(id)`
  - `package_complete INTEGER NOT NULL CHECK (package_complete IN (0, 1))`
  - `gps_permission_ok INTEGER NOT NULL CHECK (gps_permission_ok IN (0, 1))`
  - `sound_test_ok INTEGER NOT NULL CHECK (sound_test_ok IN (0, 1))`
  - `airplane_reload_ok INTEGER NOT NULL CHECK (airplane_reload_ok IN (0, 1))`
  - `status TEXT NOT NULL CHECK (status IN ('pending', 'ready'))`
  - `verified_by_user_id TEXT NOT NULL REFERENCES users(id)`
  - `sim_timestamp_ms INTEGER NOT NULL`
  - `wall_timestamp TEXT NOT NULL`

- **`watch_device_wipes`** (`FR-027`, `D-056`):
  - `id TEXT PRIMARY KEY`
  - `watch_id TEXT NOT NULL REFERENCES watches(id)`
  - `hotel_id TEXT REFERENCES hotels(id)`
  - `unsent_events_action TEXT NOT NULL CHECK (unsent_events_action IN ('none', 'flushed', 'handed_over'))`
  - `unsent_events_count INTEGER NOT NULL DEFAULT 0`
  - `indexeddb_wiped INTEGER NOT NULL CHECK (indexeddb_wiped IN (0, 1))`
  - `cache_wiped INTEGER NOT NULL CHECK (cache_wiped IN (0, 1))`
  - `wipe_confirmed INTEGER NOT NULL CHECK (wipe_confirmed IN (0, 1))`
  - `failure_note TEXT`
  - `actor_user_id TEXT NOT NULL REFERENCES users(id)`
  - `sim_timestamp_ms INTEGER NOT NULL`
  - `wall_timestamp TEXT NOT NULL`

---

## 2. Client-Side IndexedDB Schema (`watch-offline-v1`)

| Store | `keyPath` | Indexes | Contents & Retention Rules (`2026-12-26`) |
|---|---|---|---|
| `package` | out-of-line key (`'hotel_package'`, `'pilgrim_plan'`) | — | Versioned hotel package + checksum, compact per-pilgrim file (plan, room/camp, assembly point). |
| `progress` | out-of-line key (`'ritual_progress'`) | — | Current `LocalRitualState` (read/updated strictly via `ritual-engine.ts` with explicit pilgrim confirmation). |
| `track` | `'id'` (auto-generated monotonic key) or `'seq'` | `by-recordedAtMs` | `{ seq, lat, lon, accuracy, recordedAtMs, gpsTimestampMs, batteryPct, simulated }`. Retains **≥ 24 h** of 10 s points (`8,640` points) where space permits; under storage pressure prunes **oldest routine track points only** and emits honest storage-full warning. |
| `outbox` | `'clientEventId'` | `by-seq`, `by-channel`, `by-recordedAtMs` | `{ clientEventId, seq, channel: 'telemetry' \| 'field_iot', eventType, payload, recordedAtMs, gpsTimestampMs, queuedOffline, status: 'pending' \| 'acked', attempts, nextRetryAtMs, lastError }`. **Safety invariant**: discrete safety/operational events (`sos`, `pilgrim_lost`, `pilgrim_exhausted`, `pilgrim_need_help`, `pilgrim_finished`, ritual confirmations) are **never** silently evicted before server ack or formal `D-050` handover. |
| `meta` | out-of-line key | — | `stateEpoch`, `lastSyncMs`, `lowBatteryWarned`, `audioUnlocked`, `hiddenGapLog`, `storageWarning`, `lastWipeResult`. |

---

## 3. Core Validation Rules & State Transitions
- **Stale location fix**: `nowMs - fix.recordedAtMs > 30_000` → stale; never shown as live (`FR-011`).
- **Late SOS**: `queuedOffline === true || (Date.now() - recordedAtMs) > 60_000` (comparing **server wall clock `Date.now()`** against device wall clock `recordedAtMs`, never against the simulated clock) → `alerts.is_late_sos = 1`, `alerts.device_pressed_at_ms = recordedAtMs`. Escalation timers remain strictly separate and run from `opened_sim_ms` (server simulation clock receipt time via `clockService.nowMs()`) so accelerated simulation (`10×`/`60×`) never corrupts late-SOS detection (`FR-005`).
- **Low-battery sampling**: `batteryPct <= 20 && !sosActive` → local recording slows `10 s → 60 s`; reverts to `10 s` if `sosActive || batteryPct > 20` (`FR-022`).
- **Off-route trigger**: `(distanceToRouteMeters - accuracyMeters) > 30` continuously for `>= 60_000 ms` (`FR-017`).
- **Poor GPS accuracy (`"الموقع غير دقيق الآن"`)**: Triggered **only** when GPS accuracy is genuinely poor (`accuracyMeters === null || accuracyMeters > 30`, or when `distanceToRouteMeters > 30 && (distanceToRouteMeters - accuracyMeters) <= 30`, where accuracy uncertainty masks an apparent `> 30 m` deviation). A good-accuracy fix (`accuracyMeters <= 30`, e.g., `±3 m`) on or near the approved route (`distanceToRouteMeters <= 30`) MUST **never** display `"الموقع غير دقيق الآن"`.
- **Straight-line direction mode**: no approved route OR `distanceToRouteMeters > 150` → arrow + straight-line distance to nearest approved-route point (or assembly point if no route or closer), explicitly labelled as a direction, not a path (`FR-018`).
- **Handover status**: `status = 'ready'` (`"جاهزة"`) only when all 4 flags (`package_complete`, `gps_permission_ok`, `sound_test_ok`, `airplane_reload_ok`) equal `1`.
- **Wipe confirmation**: `wipe_confirmed = 1` (`"تم المسح"`) only when `indexeddb_wiped = 1` AND `cache_wiped = 1` after actual deletion completes without error.
