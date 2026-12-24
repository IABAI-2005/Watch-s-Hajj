# Data Model: Phase 1 Simulation Platform — Smart Pilgrim Watch

**Feature**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

Database engine for Phase 1: **SQLite (WAL mode, `FOREIGN KEYS = ON`)** behind repository interfaces portable to **PostgreSQL + PostGIS + TimescaleDB** in later phases. All timestamps are stored as ISO-8601 UTC strings or epoch milliseconds alongside `sim_timestamp` (from the shared `SimulationClock`). Encrypted columns store **AES-256-GCM** payloads (`iv:authTag:ciphertext`, base64-encoded).

---

## Entity-Relationship Diagram

```mermaid
erDiagram
    HOTELS ||--o{ USERS : "employs"
    HOTELS ||--o{ HOTEL_STAYS : "hosts"
    HOTELS ||--o{ WATCH_HOTEL_ASSIGNMENTS : "manages pool"
    PILGRIMS ||--o{ HOTEL_STAYS : "stays at"
    PILGRIM_GROUPS ||--o{ USER_GROUP_ASSIGNMENTS : "supervised by"
    USERS ||--o{ USER_GROUP_ASSIGNMENTS : "assigned to"
    PILGRIM_GROUPS ||--o{ PILGRIMS : "contains"
    PILGRIM_GROUPS ||--o{ ASSEMBLY_POINTS : "uses"
    PILGRIM_GROUPS ||--o{ WAYPOINT_ROUTES : "approved for"
    PILGRIMS ||--o| PILGRIM_MEDICAL_PROFILES : "consent-gated"
    WATCHES ||--o{ WATCH_HOTEL_ASSIGNMENTS : "pool history"
    WATCHES ||--o{ WATCH_PILGRIM_ASSIGNMENTS : "issued to"
    PILGRIMS ||--o{ WATCH_PILGRIM_ASSIGNMENTS : "wears"
    WATCHES ||--o{ WATCH_LIFECYCLE_EVENTS : "lifecycle"
    WATCHES ||--o{ WATCH_COMMANDS : "receives"
    WATCHES ||--o{ TELEMETRY_EVENTS : "emits (PII-free)"
    WATCH_PILGRIM_ASSIGNMENTS ||--o{ TELEMETRY_EVENTS : "anchors owner"
    PILGRIMS ||--o{ ALERTS : "subject of"
    WATCHES ||--o{ ALERTS : "source"
    ALERTS ||--o{ ALERT_EVENTS : "history"
    ALERTS ||--o{ NOTIFICATION_LOGS : "dispatches"
```

---

## Core Tables & Field Specifications

### 1. `hotels`
Represents participating hotels, their isolated tenant boundary, configurable Tier 1 routing, and the **5 independently toggleable Phase 1 capability flags** (`D-019`, `D-020`, `D-021`, `D-027`).
- `id` (TEXT PK), `name_en` (TEXT NOT NULL), `name_ar` (TEXT NOT NULL), `code` (TEXT UNIQUE NOT NULL)
- `lat` (REAL), `lon` (REAL) — hotel location on offline Makkah map
- `tier1_routing_mode` (TEXT NOT NULL CHECK IN `'supervisor_only'`, `'hotel_only'`, `'co_tier1'`)
- `cap_device_health` (INTEGER NOT NULL DEFAULT 0) — boolean `0/1`
- `cap_live_location` (INTEGER NOT NULL DEFAULT 0)
- `cap_route_compliance_off_route` (INTEGER NOT NULL DEFAULT 0)
- `cap_sos_awareness_readonly` (INTEGER NOT NULL DEFAULT 0)
- `cap_sos_response` (INTEGER NOT NULL DEFAULT 0)
- `created_at` (TEXT), `updated_at` (TEXT)
- *Note:* Inventory & lifecycle management is always enabled for every hotel (no flag needed).

### 2. `users` & `user_group_assignments`
Six distinct RBAC roles (`D-006`, `D-020`).
- `users`: `id` (TEXT PK), `username` (TEXT UNIQUE NOT NULL), `display_name` (TEXT NOT NULL), `password_hash` (TEXT NOT NULL, `scrypt`), `role` (TEXT NOT NULL CHECK IN `'group_supervisor'`, `'operations_room_operator'`, `'system_admin'`, `'ministry_viewer'`, `'hotel_inventory_staff'`, `'hotel_operations_staff'`), `hotel_id` (TEXT FK `hotels.id` NULLABLE — **required** for hotel roles, **must be NULL** for Ministry/Supervisor/Admin roles), `locale` (TEXT DEFAULT `'en'`), `is_active` (INTEGER DEFAULT 1), `created_at` (TEXT)
- `user_group_assignments`: `(user_id, group_id)` PK — scopes `group_supervisor` to assigned group(s) only.

### 3. `pilgrim_groups`, `assembly_points`, `waypoint_routes`
Core operational entities (`D-002`, `D-004`, `D-028`).
- `pilgrim_groups`: `id` (TEXT PK), `name_en`, `name_ar`, `default_route_id` (FK `waypoint_routes.id` NULLABLE), `tier1_routing_mode` (TEXT NULLABLE override; falls back to hotel setting or `'supervisor_only'`), `created_at`
- `assembly_points`: `id` (TEXT PK), `group_id` (FK `pilgrim_groups.id`), `name_en`, `name_ar`, `lat` (REAL), `lon` (REAL), `radius_m` (REAL DEFAULT 20)
- `waypoint_routes`: `id` (TEXT PK), `group_id` (FK `pilgrim_groups.id` NULLABLE), `name_en`, `name_ar`, `version` (INTEGER NOT NULL), `waypoints_json` (TEXT — ordered `[{lat, lon, label_en?, label_ar?}]`), `published_at_sim_ms` (INTEGER NOT NULL), `is_approved` (INTEGER DEFAULT 1), `created_at`

### 4. `pilgrims`, `hotel_stays` & `pilgrim_medical_profiles` (Separated for Defense-in-Depth)
Synthetic PII, explicit hotel stays, & consent-gated medical data (`D-008`, `D-012`, `D-024`, `D-026`, `D-033`).
- `pilgrims`:
  - `id` (TEXT PK)
  - `name_enc` (TEXT NULLABLE — scrubbed to NULL when anonymized)
  - `passport_id_enc` (TEXT NULLABLE — scrubbed to NULL when anonymized)
  - `external_ref_id_enc` (TEXT NULLABLE — optional Nusuk/RFID placeholder; scrubbed to NULL when anonymized)
  - `group_id` (TEXT FK `pilgrim_groups.id`)
  - `accommodation_room` (TEXT NULLABLE), `accommodation_camp` (TEXT NULLABLE), `accommodation_tent` (TEXT NULLABLE)
  - `anonymized_token` (TEXT UNIQUE NULLABLE — non-reversible token assigned on PDPL anonymisation)
  - `is_anonymized` (INTEGER NOT NULL DEFAULT 0), `anonymized_at` (TEXT NULLABLE)
  - `created_at_sim_ms` (INTEGER NOT NULL) — baseline simulation timestamp for dynamic PDPL retention evaluation
  - `created_at`, `updated_at`
  - *Dynamic PDPL Retention Evaluation (Technical Proposal — Category B):* Rather than storing a static `retention_expires_at_sim_ms` column that goes stale when `pdpl_retention_days` changes, retention candidates are evaluated dynamically against `simulation_clock_state.sim_now_ms`: `COALESCE(last_ended_stay_or_assignment_sim_ms, created_at_sim_ms) + system_settings.pdpl_retention_days * 86400000 <= sim_now_ms` (default 90 days per `D-028`). Formal legal retention start-trigger under Saudi PDPL remains open pending legal review (`D-008`).
- `hotel_stays` *(explicit hotel-stay boundary — single source of truth for hotel guest visibility)*:
  - `id` (TEXT PK), `pilgrim_id` (TEXT FK `pilgrims.id`), `hotel_id` (TEXT FK `hotels.id`), `room` (TEXT NULLABLE)
  - `status` (TEXT NOT NULL CHECK IN `'active'`, `'ended_return'`, `'ended_keep_transfer'`, `'ended_checkout'`)
  - `hotel_view_active` (INTEGER NOT NULL DEFAULT 1)
  - `started_at_sim_ms` (INTEGER NOT NULL), `ended_at_sim_ms` (INTEGER NULLABLE)
  - **Partial Unique Index:** At most one active stay per pilgrim (`WHERE status = 'active'`).
  - *Invariant:* ALL hotel-scoped queries (`GET /pilgrims`, `GET /watches`, `GET /alerts`, `POST /watches/:id/assign-pilgrim`) join strictly against `hotel_stays WHERE hotel_id = user.hotel_id AND hotel_view_active = 1`. Eligible active guests are visible to `HIS` *before* a watch is issued; Watch Return or Keep-the-Watch atomically sets `hotel_stays.hotel_view_active = 0` (`status = 'ended_return' | 'ended_keep_transfer'`) and `watch_pilgrim_assignments.active_in_hotel_view = 0`, immediately removing all hotel visibility of that pilgrim's PII.
- `pilgrim_medical_profiles` *(separate table — read strictly via `operations_room_operator` guard)*:
  - `pilgrim_id` (TEXT PK FK `pilgrims.id`)
  - `blood_type_enc` (TEXT NULLABLE — scrubbed on revoke/anonymisation)
  - `chronic_illnesses_enc` (TEXT NULLABLE — scrubbed on revoke/anonymisation)
  - `consent_granted` (INTEGER NOT NULL DEFAULT 0)
  - `consent_granted_at` (TEXT NULLABLE), `consent_revoked_at` (TEXT NULLABLE)
  - `updated_at`
  - *Access Boundary (`D-026`, `D-037`):* `operations_room_operator` (`OPS`) is the **only** role allowed to create, read, or update `blood_type_enc` and `chronic_illnesses_enc` (strictly when `consent_granted = 1`, every create/read/update audit-logged with `sensitive_data_accessed = 1` and zero plaintext medical values in `metadata_json`). `system_admin` (`ADM`) manages `consent_granted` toggle/revocation only (never reads, creates, or updates medical values). All hotel roles (`HIS`, `HOS`), `group_supervisor` (`GS`), and `ministry_viewer` (`MV`) have zero access to both tables.

### 5. `watches`, `watch_hotel_assignments`, `watch_pilgrim_assignments`, `watch_lifecycle_events`
Captures **all 6 required `D-019` distinctions** plus `D-024` & `D-032`.
- `watches`:
  - `id` (TEXT PK — short device ID, e.g. `W-0001`)
  - `pool_status` (TEXT NOT NULL CHECK IN `'available'`, `'assigned'`, `'returned_pending_reset'`, `'maintenance'`, `'ownership_transferred_kept'`)
  - `current_hotel_id` (TEXT FK `hotels.id` NULLABLE — NULL after Keep-the-Watch transfer)
  - `kept_by_pilgrim_id` (TEXT FK `pilgrims.id` NULLABLE — set to the staying `pilgrim_id` on `keep-transfer` per `D-036` while `current_hotel_id = NULL` and `hotel_stays.hotel_view_active = 0`; cleared to `NULL` on `simulate-subsequent-transfer-wipe` **OR** on PDPL anonymisation / retention expiry so future telemetry is never associated with an anonymized pilgrim identity)
  - `inventory_ownership_type` (TEXT NOT NULL DEFAULT `'unspecified'` — keeps legal ownership open per `D-019`!)
  - `battery_pct` (INTEGER NOT NULL DEFAULT 100)
  - `connection_status` (TEXT NOT NULL CHECK IN `'connected'`, `'offline'`, `'standby'`)
  - `duty_cycle_mode` (TEXT NOT NULL CHECK IN `'normal'`, `'sos'`, `'standby'`)
  - `active_route_id` (TEXT FK `waypoint_routes.id` NULLABLE)
  - `synced_route_version` (INTEGER NULLABLE), `synced_at_sim_ms` (INTEGER NULLABLE)
  - `state_epoch` (INTEGER NOT NULL DEFAULT 1 — monotonic epoch incremented on `assign-pilgrim`, `complete-reset`, `route-sync`, and `simulate-subsequent-transfer-wipe` to prevent stale browser `localStorage` from overwriting server-side wipes/syncs)
  - `device_has_pilgrim_data` (INTEGER NOT NULL DEFAULT 0 — explicit verifiable flag proving wipe on Return and non-wipe on same-pilgrim Keep-the-Watch!)
  - `simulated_device_state_json` (TEXT — canonical `WatchState`: orthogonal navigation/SOS/battery flags, local offline queue, simulated GNSS position, route cursor)
  - `last_seen_sim_ms` (INTEGER NULLABLE), `last_lat` (REAL NULLABLE), `last_lon` (REAL NULLABLE)
- `watch_hotel_assignments`: `id` (TEXT PK), `watch_id` (FK `watches.id`), `hotel_id` (FK `hotels.id`), `assigned_at_sim_ms`, `released_at_sim_ms` (NULLABLE), `release_reason` (`'transferred_hotel'`, `'kept_by_pilgrim'`, `'retired'`)
- `watch_pilgrim_assignments`: `id` (TEXT PK), `watch_id` (FK `watches.id`), `hotel_id` (FK `hotels.id`), `pilgrim_id` (FK `pilgrims.id`), `started_at_sim_ms`, `ended_at_sim_ms` (NULLABLE), `end_reason` (`'returned'`, `'kept_same_pilgrim'`, `'reassigned'`), `active_in_hotel_view` (INTEGER NOT NULL DEFAULT 1 — immediately set to `0` together with `hotel_stays.hotel_view_active = 0` on Return **or** Keep-the-Watch!)
  - *Invariant:* `active_in_hotel_view = 0` and `hotel_stays.hotel_view_active = 0` immediately hide pilgrim PII from all hotel endpoints while preserving `pilgrim_id` linkage for Ministry/audit tracks (`D-015`, `D-024`).
- `watch_lifecycle_events`: `id` (TEXT PK), `watch_id` (FK `watches.id`), `hotel_id` (FK `hotels.id` NULLABLE), `event_type` (`'pool_assigned'`, `'issued_to_pilgrim'`, `'returned_pending_reset'`, `'clean_and_wipe_completed'`, `'kept_same_pilgrim_transfer'`, `'subsequent_user_transfer_wipe'`, `'maintenance_flag'`, `'maintenance_cleared'`), `actor_user_id` (FK `users.id`), `device_status_note` (TEXT — non-PII only!), `sim_timestamp_ms` (INTEGER), `wall_timestamp` (TEXT)
  - *Non-PII Guarantee:* Hotels query **only** `watch_lifecycle_events` (zero pilgrim columns!) for post-stay metadata.

### 6. `watch_commands`
Simulated Phase 1 small-command queue, Route Synchronization, and internal SOS-closure downlink (`D-014`, `D-029`).
- `id` (TEXT PK), `watch_id` (FK `watches.id`), `command_type` (TEXT CHECK IN `'route_switch'`, `'duty_cycle'`, `'ping_status'`, `'route_sync'`, `'sos_closed'`), `payload_json` (TEXT), `status` (TEXT CHECK IN `'queued'`, `'delivered'`, `'acknowledged'`, `'failed'`), `result` (TEXT CHECK IN `'applied'`, `'rejected'` NULLABLE), `issued_by_user_id` (FK `users.id`), `issued_by_role` (TEXT), `created_sim_ms`, `delivered_sim_ms` (NULLABLE), `acked_sim_ms` (NULLABLE)
- *Note:* `'sos_closed'` is an **internal server-generated** downlink queued strictly after an authorized human responder closes an SOS alert (`resolved` / `false_alarm`), allowing the watch to clear `sosActive` and restore its normal duty cycle. It is NOT a pilgrim cancel and does NOT expand the `D-014` operator command set.

### 7. `telemetry_events` (Strictly PII-Free)
Persists simulated LoRaWAN uplinks (`D-004`, `D-008`, `D-010`).
- `id` (INTEGER PK AUTOINCREMENT)
- `watch_id` (TEXT FK `watches.id`), `assignment_id` (TEXT FK `watch_pilgrim_assignments.id` NULLABLE — allows unassigned pool health/ping packets without FK failure), `pilgrim_id` (TEXT FK `pilgrims.id` NULLABLE — resolved server-side from active assignment, never sent in payload!)
- `client_event_id` (TEXT NOT NULL) — idempotency key from watch offline queue
- `command_id` (TEXT FK `watch_commands.id` NULLABLE — populated when `event_type = 'command_ack'`)
- `seq` (INTEGER NOT NULL), `state_epoch` (INTEGER NOT NULL)
- `lat` (REAL), `lon` (REAL), `battery_pct` (INTEGER), `connection_status` (TEXT), `route_status` (TEXT), `event_type` (`'location'`, `'sos'`, `'off_route'`, `'battery_low'`, `'route_outdated'`, `'command_ack'`)
- `sim_timestamp_ms` (INTEGER NOT NULL), `ingested_wall_at` (TEXT NOT NULL)
- **Constraint:** `UNIQUE(watch_id, client_event_id)` (guarantees 0 duplicates on retry).
- *Keep-the-Watch Operational Continuity (`D-036`):* For an `ownership_transferred_kept` watch (`kept_by_pilgrim_id IS NOT NULL`), the watch may continue operating for that same pilgrim. The server resolves `pilgrim_id = watches.kept_by_pilgrim_id` with `assignment_id = NULL` and `hotel_id = NULL`, continuing approved consent and retention rules with zero previous-hotel visibility or management. Once PDPL anonymisation or retention expiry clears `kept_by_pilgrim_id = NULL`, the watch remains operational offline for its current holder without returning to hotel inventory or restoring hotel access, and future telemetry MUST NOT be associated with the anonymized pilgrim identity or silently create a new identity / resume personal-data collection. Commercial connectivity subscription, ownership, and warranty policies remain **Open** (`D-019`).

### 8. `alerts`, `alert_events`, `notification_logs`
SOS, off-route, low-battery, and lost-connection state tracking (`D-005`, `D-009`, `D-012`, `D-015`, `D-021`, `D-025`, `D-030`, `D-031`).
- `alerts`:
  - `id` (TEXT PK), `type` (TEXT CHECK IN `'sos'`, `'off_route'`, `'low_battery'`, `'lost_connection'`)
  - `status` (TEXT CHECK IN `'active'`, `'acknowledged'`, `'escalated'`, `'resolved'`, `'false_alarm'`, `'auto_cleared'`)
  - `watch_id` (FK `watches.id`), `assignment_id` (TEXT FK `watch_pilgrim_assignments.id` NULLABLE — allows alerts from `ownership_transferred_kept` watches with no active hotel assignment), `pilgrim_id` (FK `pilgrims.id`), `hotel_id` (FK `hotels.id` NULLABLE — **single source of truth:** derived strictly from the active `watch_pilgrim_assignments.hotel_id` matching the active `hotel_stays.hotel_id`, or `NULL` when no active hotel stay exists), `group_id` (FK `pilgrim_groups.id`)
  - *Keep-the-Watch Query Join Invariant:* `OPS` and `GS` queries (`GET /watches`, `GET /alerts`, `GET /pilgrims/:id/tracks`) MUST use **`LEFT JOIN hotels`** and **`LEFT JOIN watch_pilgrim_assignments`** (with `GS` resolving active assigned-group pilgrim via `COALESCE(active_assignment.pilgrim_id, watches.kept_by_pilgrim_id)`) so `hotel_id = NULL` / `assignment_id = NULL` kept-watch rows are never excluded. `HIS` and `HOS` queries stay strictly isolated (`current_hotel_id = user.hotel_id` and `hotel_stays.hotel_view_active = 1`), so hotels never gain access to kept-watch records.
  - `tier1_routing_mode` (TEXT — `'supervisor_only'`, `'hotel_only'`, `'co_tier1'`, `'tier2_fallback'`)
  - *Routing Precedence, Per-Alert Eligibility & Fallback Rules (`D-031`, `D-035`):* `pilgrim_groups.tier1_routing_mode` overrides `hotels.tier1_routing_mode`; if no hotel stay is active (including `ownership_transferred_kept` watches per `D-036`), `alerts.hotel_id = NULL` and routing defaults to `'supervisor_only'`. For each alert type independently, only Tier 1 recipients who are explicitly eligible and possess the required capability receive that alert (`cap_sos_response` for `sos`; `cap_route_compliance_off_route` for `off_route`; active assigned `group_supervisor` for the group). An ineligible recipient MUST NOT receive an alert merely because they participate in `Co-Tier 1` for another alert type. If only one Tier 1 party is eligible, route solely to that eligible party (audit-logged); if **zero** eligible Tier 1 responders exist, route immediately to Tier 2 (`tier1_routing_mode = 'tier2_fallback'`, appending `missing_tier1_fallback` in `alert_events` + audit log). Existing acknowledgement ownership, escalation, and audit requirements remain unchanged.
  - *Assignment-End Auto-Clear:* On successful Watch Return or Keep-the-Watch (already blocked if open `sos`/`off_route` exists), any open assignment-specific `low_battery` or `lost_connection` alert tied to that `assignment_id` is atomically transitioned to `auto_cleared` (`closure_reason = 'assignment_ended'`, logged in `alert_events`).
  - `owner_user_id` (FK `users.id` NULLABLE), `owner_role` (TEXT NULLABLE)
  - `opened_sim_ms` (INTEGER), `acknowledged_sim_ms` (INTEGER NULLABLE), `escalated_sim_ms` (INTEGER NULLABLE), `last_reflagged_sim_ms` (INTEGER NULLABLE), `closed_sim_ms` (INTEGER NULLABLE)
  - `closed_by_user_id` (FK `users.id` NULLABLE), `closure_reason` (TEXT NULLABLE), `fallback_to_tier2_reason` (TEXT NULLABLE)
  - `last_lat` (REAL), `last_lon` (REAL)
  - **Partial Unique Index (Dedupe):** One open alert per `(watch_id, type)` where `status IN ('active', 'acknowledged', 'escalated')` (guarantees repeat SOS presses and repeated off-route excursions append to `alert_events` instead of opening duplicates!).
- `alert_events`: `id` (INTEGER PK AUTOINCREMENT), `alert_id` (FK `alerts.id`), `event_type` (`'opened'`, `'repeat_sos_followup'`, `'repeat_off_route_point'`, `'acknowledged'`, `'ack_conflict_rejected'`, `'escalated_tier2'`, `'reflagged'`, `'manual_escalated'`, `'tier2_takeover'`, `'missing_tier1_fallback'`, `'returned_to_route_note'`, `'auto_cleared'`, `'resolved'`, `'false_alarm'`), `actor_user_id` (NULLABLE), `actor_role` (NULLABLE), `lat` (REAL NULLABLE), `lon` (REAL NULLABLE), `note` (TEXT NULLABLE), `sim_timestamp_ms` (INTEGER), `wall_timestamp` (TEXT)
- `notification_logs`: `id` (INTEGER PK AUTOINCREMENT), `alert_id` (FK `alerts.id`), `channel` (`'sms'`, `'push'`, `'voice'`), `recipient_role` (TEXT), `recipient_user_id` (NULLABLE), `template_key` (TEXT), `message_en` (TEXT), `message_ar` (TEXT), `sim_timestamp_ms` (INTEGER), `wall_timestamp` (TEXT)
  - *Strict Non-Medical Invariant:* `message_en` and `message_ar` MUST **NEVER** contain medical fields (`blood_type`, `chronic_illnesses`) or decrypted passport/ID numbers, because `group_supervisor` and authorized `hotel_operations_staff` can read `GET /notifications`.

### 9. `audit_logs`, `system_settings`, `simulation_clock_state`
- `audit_logs` *(append-only immutable table — enforced at BOTH API and SQLite DB level)*:
  - `id` (INTEGER PK AUTOINCREMENT), `actor_user_id` (NULLABLE), `actor_role` (NULLABLE), `actor_hotel_id` (NULLABLE), `action` (TEXT NOT NULL), `target_type` (TEXT), `target_id` (TEXT), `outcome` (TEXT CHECK IN `'allowed'`, `'denied'`, `'conflict'`), `sensitive_data_accessed` (INTEGER DEFAULT 0), `metadata_json` (TEXT — scrubbed of plaintext PII/medical values!), `sim_timestamp_ms` (INTEGER), `wall_timestamp` (TEXT)
  - **DB-Level Immutability Triggers:** `BEFORE UPDATE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is immutable'); END;` and `BEFORE DELETE ON audit_logs BEGIN SELECT RAISE(ABORT, 'audit_logs is immutable'); END;`
- **SQLite Pragmas & Transaction Safety (`node:sqlite` `DatabaseSync`):**
  - Connection opens with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`.
  - All `BEGIN IMMEDIATE` transactions (such as `Co-Tier 1` ownership locks, Watch Return/Keep-the-Watch transitions, and PDPL anonymisation) MUST execute **strictly synchronously** inside a helper — **never** `await` inside a `DatabaseSync` transaction block, preventing interleaved transactions on the shared single-process connection.
- `system_settings` (seeded from **D-028**):
  - `key` (TEXT PK), `value` (TEXT NOT NULL), `updated_by_user_id` (NULLABLE), `updated_at`
  - Seeded defaults: `sos_long_press_seconds=3`, `sos_escalation_minutes=3`, `sos_reflag_minutes=2`, `off_route_distance_meters=30`, `off_route_confirm_seconds=60`, `off_route_escalation_minutes=5`, `low_battery_pct=20`, `lost_connection_minutes=15`, `outdated_route_days=30`, `duty_cycle_normal_minutes=5`, `duty_cycle_sos_seconds=30`, `duty_cycle_standby_minutes=60`, `pdpl_retention_days=90`
- `simulation_clock_state`: single row (`id = 1`), `sim_now_ms` (INTEGER), `speed_multiplier` (INTEGER CHECK IN `1, 10, 60`), `is_paused` (INTEGER DEFAULT 0), `updated_at` (TEXT)

---

## Key State Machines

### A. Watch Lifecycle (`D-019`, `D-024`, `D-032`)
```mermaid
stateDiagram-v2
    [*] --> available : Assign to Hotel Pool
    available --> assigned : Temporary Issue to Pilgrim
    assigned --> returned_pending_reset : Watch Return (BLOCKED if open SOS/off-route) — hides hotel PII immediately
    returned_pending_reset --> available : Complete Clean & Wipe (wipes watch data)
    assigned --> ownership_transferred_kept : Keep-the-Watch (BLOCKED if open SOS/off-route) — ends hotel access, NO auto-wipe
    ownership_transferred_kept --> ownership_transferred_kept : Simulate Subsequent User Transfer & Wipe (wipes watch data)
    available --> maintenance : Flag Maintenance
    maintenance --> available : Return to Pool
```

### B. SOS Alert Lifecycle (`D-009`, `D-021`, `D-030`)
```text
active (Tier 1 or Tier 2 fallback)
  ├── [repeat SOS press] → append alert_events(repeat_sos_followup), stay in current state
  ├── [first authorized Tier 1 ack] → acknowledged (atomic owner_user_id lock; second ack → 409 conflict)
  ├── [3 min unacknowledged] → escalated (Tier 2 Ministry Ops Room; re-flag every 2 min until ack)
  ├── [Tier 1 manual escalate] → escalated (audit-logged reason)
  ├── [Tier 2 intervention/takeover] → acknowledged/closed by Operations Room Operator (audit-logged reason)
  └── [explicit human close] → resolved | false_alarm (terminal; no pilgrim cancel)
```

### C. Off-Route Alert Lifecycle (`D-009`, `D-015`, `D-025`, `D-031`)
```text
active (Tier 1 or immediate Tier 2 fallback if Tier 1 absent / lacks route_compliance_off_route)
  ├── [repeated deviation while open] → append alert_events(repeat_off_route_point)
  ├── [pilgrim returns to route] → append alert_events(returned_to_route_note); stays open!
  ├── [5 min default unacknowledged] → escalated ONCE to Tier 2 (no 2-min re-flagging)
  ├── [first authorized Tier 1 ack] → acknowledged (atomic owner lock)
  └── [explicit human close] → resolved (terminal)
```

### D. Low-Battery & Lost-Connection Alerts (`D-009`, `D-015`)
```text
active (NO Tier 2 escalation) ──[condition recovers]──▶ auto_cleared (every transition logged in alert_events)
```

---

## PDPL Anonymisation Scrubbing Matrix (`D-033`)

- **Precondition (`D-033`):** Blocked (`409 Conflict`) **ONLY** if pilgrim has an active temporary `watch_pilgrim_assignments` row (`ended_at_sim_ms IS NULL`) **or** an open `sos` / `off_route` alert (`status IN ('active', 'acknowledged', 'escalated')`, whether from a hotel-assigned or kept watch). An `ownership_transferred_kept` watch with no open `sos` / `off_route` alert MUST NOT block manual anonymisation or retention expiry.
- **Keep-the-Watch Anonymisation Behavior:** When anonymisation or retention expiry executes for a pilgrim with an `ownership_transferred_kept` watch (and no open alert), scrub PII and medical fields on the server, preserve historical records only in anonymized form per `D-033`, set `watches.kept_by_pilgrim_id = NULL`, keep the watch operational offline for its current holder, do NOT return it to hotel inventory, do NOT restore access/management permissions to the previous hotel, do NOT accept or associate future telemetry with the anonymized pilgrim identity, and do NOT silently create a new identity or resume personal-data collection without a separately authorized, consent-compliant process.
- **Scrubbed / Irreversibly Removed:** `pilgrims.name_enc`, `pilgrims.passport_id_enc`, `pilgrims.external_ref_id_enc`, `pilgrim_medical_profiles.blood_type_enc`, `pilgrim_medical_profiles.chronic_illnesses_enc` → set to `NULL`; `pilgrims.is_anonymized = 1`, `pilgrims.anonymized_token = random/non-reversible token`.
- **Preserved:** Pseudonymised `telemetry_events` tracks, `alerts` & `alert_events` counts, daily-report aggregates, and immutable `audit_logs` (with zero plaintext PII).
