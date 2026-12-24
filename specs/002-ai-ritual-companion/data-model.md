# Data Model: Offline-First AI Hajj & Umrah Companion (`002-ai-ritual-companion`)

**Feature**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Additive Migration Strategy (`D-041`):** Feature 002 uses **non-destructive additive SQLite extensions** (`backend/src/db/schema-v2.sql`) applied idempotently on top of Feature 001's `schema.sql`. Feature 001 tables, partial unique indexes, `alerts` `CHECK` constraints, and `audit_logs` immutability triggers remain **completely intact**. Database engine remains **SQLite WAL (`node:sqlite` `DatabaseSync`)** with strictly synchronous `BEGIN IMMEDIATE` transactions and repository interfaces portable to PostgreSQL/PostGIS.

---

## Additive Entity-Relationship Diagram (Integrating with Feature 001)

```mermaid
erDiagram
    HOTELS ||--o{ PILGRIM_JOURNEYS : "scoped active stay"
    PILGRIMS ||--o{ PILGRIM_JOURNEYS : "assigned journey"
    WATCHES ||--o{ PILGRIM_JOURNEYS : "carries journey"
    HOTEL_STAYS ||--o{ PILGRIM_JOURNEYS : "visibility anchor"
    RITUAL_CONTENT_PACKAGES ||--o{ JOURNEY_TEMPLATES : "governs rules/audio"
    JOURNEY_TEMPLATES ||--o{ PILGRIM_JOURNEYS : "instantiates"
    WATCHES ||--o{ PROVISIONING_JOBS : "Hotel Provisioning Channel"
    JOURNEY_TEMPLATES ||--o{ PROVISIONING_JOBS : "provisioned template"
    WATCHES ||--o{ FIELD_IOT_EVENTS : "Field IoT Channel"
    PILGRIM_JOURNEYS ||--o{ JOURNEY_ALERTS : "guide/conflict alerts"
    WATCHES ||--o{ JOURNEY_ALERTS : "source watch"
    JOURNEY_ALERTS ||--o{ JOURNEY_ALERT_DISPOSITIONS : "mandatory handoff"
    JOURNEY_ALERTS ||--o{ JOURNEY_ALERT_EVENTS : "immutable timeline"
```

---

## Additive Extension to Feature 001 Table

### 1. `hotels` (Additive Column — `D-043`)
- **`cap_journey_operations`** (`INTEGER NOT NULL DEFAULT 0 CHECK (cap_journey_operations IN (0, 1))`)
  - Sixth independently toggleable per-hotel capability flag.
  - Defaults to **`0`** for all existing hotels (zero unintended permission expansion on Feature 001 profiles).
  - Independent of Feature 001's five flags (`cap_device_health`, `cap_live_location`, `cap_route_compliance_off_route`, `cap_sos_awareness_readonly`, `cap_sos_response`).
  - **NEVER** granted to `hotel_inventory_staff` (`HIS`).

---

## New Feature 002 Tables

### 2. `ritual_content_packages` (`D-044`, `FR-007`, `FR-008`)
Versioned packages of Umrah, Hajj Tamattu, Hajj Qiran, and Hajj Ifrad rules, stages, variations, modeled elderly/assisted exceptions, approved assistant response templates, and Arabic audio manifest metadata.
- `id` (TEXT PK)
- `package_key` (TEXT NOT NULL)
- `content_version` (TEXT NOT NULL — e.g. `1.0.0-draft`)
- `approval_status` (TEXT NOT NULL CHECK IN `'draft_synthetic'`, `'scholarly_approved'`)
- `reviewer_authority` (TEXT NULLABLE — required when `scholarly_approved`)
- `approved_at` (TEXT NULLABLE — ISO-8601 UTC; required when `scholarly_approved`)
- `provenance_json` (TEXT NOT NULL — source/review record; non-empty)
- `rules_json` (TEXT NOT NULL — declarative pathway graph)
- `assistant_intents_json` (TEXT NOT NULL — closed-domain intents & approved response templates)
- `audio_manifest_json` (TEXT NOT NULL — local clip keys, MSA script metadata, dynamic number fragments, and explicit asset category `neutral_ui_tone` \| `neutral_ui_prompt` \| `synthetic_test_placeholder` \| `scholarly_approved_religious`; unapproved religious audio MUST NOT be played as actual pilgrimage guidance — production religious audio requires Gate 1 scholarly approval)
- `created_by_user_id` (TEXT NOT NULL FK `users.id`)
- `created_at` (TEXT NOT NULL)
- **Unique:** `UNIQUE(package_key, content_version)`
- **Scholarly Approval DB Check Constraint:**
  ```sql
  CHECK (
    approval_status = 'draft_synthetic' OR
    (approval_status = 'scholarly_approved' AND reviewer_authority IS NOT NULL AND length(trim(reviewer_authority)) > 0 AND approved_at IS NOT NULL)
  )
  ```
- **Invariant:** Synthetic/unverified content stays `draft_synthetic` and is blocked from being promoted/flagged as production-approved without complete scholarly metadata (`SC-004`).

### 3. `journey_templates` (`D-043`, `D-044`, `FR-020`)
Reusable approved pilgrimage templates managed exclusively by `ADM` / `OPS`.
- `id` (TEXT PK)
- `name_en` (TEXT NOT NULL), `name_ar` (TEXT NOT NULL)
- `pathway_type` (TEXT NOT NULL CHECK IN `'umrah'`, `'hajj_tamattu'`, `'hajj_qiran'`, `'hajj_ifrad'`)
- `ritual_package_id` (TEXT NOT NULL FK `ritual_content_packages.id`)
- `default_route_id` (TEXT NULLABLE FK `waypoint_routes.id`)
- `default_assembly_point_id` (TEXT NULLABLE FK `assembly_points.id`)
- `is_active` (INTEGER NOT NULL DEFAULT 1 CHECK IN `(0, 1)`)
- `created_by_user_id` (TEXT NOT NULL FK `users.id`)
- `created_at` (TEXT NOT NULL), `updated_at` (TEXT NOT NULL)

### 4. `pilgrim_journeys` (`D-043`, `D-050`, `FR-021`, `FR-023`, `FR-028`)
Time-bounded journey instance assigned to a staying pilgrim and watch. Stores **minimized operational summary state only** (detailed ritual confirmations & assistant interactions remain local-first on the watch!).
- `id` (TEXT PK)
- `pilgrim_id` (TEXT NOT NULL FK `pilgrims.id`)
- `watch_id` (TEXT NOT NULL FK `watches.id`)
- `hotel_id` (TEXT NULLABLE FK `hotels.id` — `NULL` for `ownership_transferred_kept` watches)
- `hotel_stay_id` (TEXT NULLABLE FK `hotel_stays.id` — active visibility anchor for `HOS`)
- `group_id` (TEXT NOT NULL FK `pilgrim_groups.id`)
- `template_id` (TEXT NOT NULL FK `journey_templates.id`)
- `pathway_type` (TEXT NOT NULL CHECK IN `'umrah'`, `'hajj_tamattu'`, `'hajj_qiran'`, `'hajj_ifrad'`) — **immutable to `HOS`!**
- `ritual_package_id` (TEXT NOT NULL FK `ritual_content_packages.id`) — **immutable to `HOS`!**
- `assigned_route_id` (TEXT NULLABLE FK `waypoint_routes.id`) — editable by `HOS` only within pilgrim's group approved routes (`cap_journey_operations = 1`)
- `assigned_assembly_point_id` (TEXT NULLABLE FK `assembly_points.id`) — editable by `HOS` only within pilgrim's group
- `pref_locale` (TEXT NOT NULL DEFAULT `'ar'` CHECK IN `'ar'`, `'en'`) — non-religious preference
- `pref_volume_pct` (INTEGER NOT NULL DEFAULT 80 CHECK `>= 0 AND <= 100`) — non-religious preference
- `pref_default_visual_mode` (TEXT NOT NULL DEFAULT `'simple_primary'` CHECK IN `'simple_primary'`, `'high_contrast'`) — non-religious preference
- `status` (TEXT NOT NULL CHECK IN `'provisioned'`, `'active'`, `'ended_return'`, `'kept_detached'`, `'anonymized'`)
- `current_stage_summary` (TEXT NULLABLE — minimized operational stage code only, never full ritual history)
- `hotel_view_active` (INTEGER NOT NULL DEFAULT 1 CHECK IN `(0, 1)`) — immediately set to `0` on Return or Keep-the-Watch!
- `started_at_sim_ms` (INTEGER NOT NULL), `ended_at_sim_ms` (INTEGER NULLABLE)
- `created_at` (TEXT NOT NULL), `updated_at` (TEXT NOT NULL)
- **Partial Unique Index:** At most one active journey per watch (`WHERE status IN ('provisioned', 'active')`).

### 5. `provisioning_jobs` (`Hotel Provisioning Channel` — `D-048`, `FR-021`, `FR-026`)
Separately models high-bandwidth local resource delivery at hotel assignment, checkout, and authorized maintenance (completely separate from `watch_commands` and `field_iot_events`!).
- `id` (TEXT PK)
- `watch_id` (TEXT NOT NULL FK `watches.id`)
- `hotel_id` (TEXT NULLABLE FK `hotels.id`)
- `journey_id` (TEXT NULLABLE FK `pilgrim_journeys.id`)
- `template_id` (TEXT NULLABLE FK `journey_templates.id`)
- `ritual_package_id` (TEXT NOT NULL FK `ritual_content_packages.id`)
- `channel_mode` (TEXT NOT NULL DEFAULT `'hotel_provisioning_local'` — transport-neutral label; does not lock USB/BLE/Wi-Fi)
- `bundle_manifest_json` (TEXT NOT NULL — versions/checksums of offline map ref, audio pack, ritual package, assistant resource, journey plan)
- `status` (TEXT NOT NULL CHECK IN `'queued'`, `'transferring'`, `'verified'`, `'applied'`, `'failed'`)
- `initiated_by_user_id` (TEXT NOT NULL FK `users.id`), `initiated_by_role` (TEXT NOT NULL)
- `created_sim_ms` (INTEGER NOT NULL), `completed_sim_ms` (INTEGER NULLABLE)
- `failure_reason` (TEXT NULLABLE)
- **Non-PII Rule:** `HIS` may read own-hotel `provisioning_jobs` status/manifest versions without seeing ritual progression or personal location history.

### 6. `field_iot_events` (`Field IoT Channel` — `D-048`, `D-050`, `FR-026`, `FR-029`)
Compact operational event summaries received over the transport-agnostic `Field IoT Channel`. **Explicitly pseudonymous-on-wire / server-identifiable** (never described as "anonymous" until formally anonymized under `D-033`).
- `id` (INTEGER PK AUTOINCREMENT)
- `watch_id` (TEXT NOT NULL FK `watches.id`)
- `journey_id` (TEXT NULLABLE FK `pilgrim_journeys.id`)
- `pilgrim_id` (TEXT NULLABLE FK `pilgrims.id` — resolved server-side only, never sent on wire!)
- `client_event_id` (TEXT NOT NULL)
- `state_epoch` (INTEGER NOT NULL)
- `event_type` (TEXT NOT NULL CHECK IN `'stage_summary'`, `'guide_referral'`, `'ritual_sequence_conflict'`, `'confirmation_reversal_notice'`, `'operational_sync_ack'`)
- `compact_payload_json` (TEXT NOT NULL — strictly excludes direct PII, raw voice recordings, and unrestricted conversations)
- `sim_timestamp_ms` (INTEGER NOT NULL), `ingested_wall_at` (TEXT NOT NULL)
- **Constraint:** `UNIQUE(watch_id, client_event_id)` (zero duplicates on retry!).

### 7. `journey_alerts`, `journey_alert_events` & `journey_alert_dispositions` (`D-050`, `Q2` Option C, `FR-030`–`FR-034`)
Kept in separate tables so Feature 001's `alerts` table (`sos`, `off_route`, `low_battery`, `lost_connection`) remains untouched.
- `journey_alerts`:
  - `id` (TEXT PK)
  - `type` (TEXT NOT NULL CHECK IN `'guide_referral'`, `'ritual_sequence_conflict'`)
  - `status` (TEXT NOT NULL CHECK IN `'active'`, `'acknowledged'`, `'escalated'`, `'disposed'`)
  - `watch_id` (TEXT NOT NULL FK `watches.id`)
  - `journey_id` (TEXT NULLABLE FK `pilgrim_journeys.id`)
  - `pilgrim_id` (TEXT NOT NULL FK `pilgrims.id`)
  - `hotel_id` (TEXT NULLABLE FK `hotels.id` — cleared/hidden from hotel view immediately on Return or Keep-the-Watch while record stays intact for `GS`/`OPS`!)
  - `hotel_view_active` (INTEGER NOT NULL DEFAULT 1 CHECK IN `(0, 1)`) — immediately set to `0` on Return or Keep-the-Watch (`M4`)
  - `group_id` (TEXT NOT NULL FK `pilgrim_groups.id`)
  - `compact_summary_en` (TEXT NOT NULL), `compact_summary_ar` (TEXT NOT NULL) — **zero medical values / raw voice**
  - `owner_user_id` (TEXT NULLABLE FK `users.id`), `owner_role` (TEXT NULLABLE)
  - `opened_sim_ms` (INTEGER NOT NULL), `acknowledged_sim_ms` (INTEGER NULLABLE), `escalated_sim_ms` (INTEGER NULLABLE), `closed_sim_ms` (INTEGER NULLABLE)
- `journey_alert_events`:
  - `id` (INTEGER PK AUTOINCREMENT), `alert_id` (TEXT NOT NULL FK `journey_alerts.id`), `event_type` (`'opened'`, `'acknowledged'`, `'manual_escalated'`, `'auto_escalated_tier2'`, `'disposition_recorded'`), `actor_user_id` (NULLABLE), `actor_role` (NULLABLE), `note` (TEXT NULLABLE), `sim_timestamp_ms` (INTEGER NOT NULL), `wall_timestamp` (TEXT NOT NULL)
- `journey_alert_dispositions` *(Mandatory Handoff / Soft-Gate record required before Watch Return)*:
  - `id` (TEXT PK), `alert_id` (TEXT NOT NULL FK `journey_alerts.id`), `disposition` (TEXT NOT NULL CHECK IN `'resolved_with_assistance'`, `'handed_over'`, `'unresolved_escalated'`), `transferred_to_role` (TEXT NULLABLE — e.g. `'group_supervisor'`, `'operations_room_operator'`), `actor_user_id` (TEXT NOT NULL FK `users.id`), `actor_role` (TEXT NOT NULL), `note` (TEXT NOT NULL), `sim_timestamp_ms` (INTEGER NOT NULL), `wall_timestamp` (TEXT NOT NULL)

### 8. Additive `system_settings` Keys (`D-045`, `Q1`, `Q2`)
- `ritual_correction_window_seconds = '120'` (configurable window for reversing **only** the most recently confirmed step with zero dependent transitions)
- `guide_referral_escalation_minutes = '10'` (single automatic escalation to `OPS` for unacknowledged `guide_referral`, zero SOS-style repeat re-flagging; `ritual_sequence_conflict` never auto-escalates)

---

## State Machines

### A. Ritual Step Confirmation & Bounded Reversal (`D-045`, `D-046`, `Q1`)
```text
pending
  ├── [contextual GPS/time/sensor cue] → remains pending (prompt only; NEVER auto-completes!)
  ├── [pilgrim: completed] → confirmed_completed (immutable confirmation event logged)
  ├── [pilgrim: not_completed] → confirmed_incomplete (prompt remains available)
  ├── [pilgrim: not_sure] → uncertain (simple Arabic explanation + guide referral offered)
  └── [conflict detected] → conflict_warning (simple Arabic explanation + confirm or guide referral)

confirmed_completed (ONLY if most recent step AND within correction window AND zero dependent transitions)
  └── [pilgrim: reverse + Ritual Rules Engine validates safe] → pending (separate immutable reversal event appended; original confirmation NEVER deleted!)
  └── [dependent step exists / window expired / uncertain] → BLOCKED → guide_referral offered
```

### B. `Guide Referral` vs. `Ritual Sequence Conflict` Escalation (`Q2` Option C)
```text
guide_referral:
  active (GS / HOS with cap_journey_operations=1)
    ├── [acknowledge] → acknowledged
    ├── [10 min default unacknowledged] → escalated (single escalation to OPS; NO 2-min repeat re-flag!)
    └── [explicit disposition] → disposed (resolved_with_assistance | handed_over | unresolved_escalated)

ritual_sequence_conflict:
  active (GS / HOS with cap_journey_operations=1)
    ├── [acknowledge] → acknowledged
    ├── [manual escalate ONLY — never auto-escalates] → escalated
    └── [explicit disposition] → disposed (resolved_with_assistance | handed_over | unresolved_escalated)
```

### C. Watch Return Soft-Gate vs. Hard-Block (`D-032`, `D-050`)
1. Open Feature 001 `sos` or `off_route` alert → **HARD BLOCK (`409 CONFLICT_OPEN_ALERT`)** — unchanged!
2. Open Feature 002 `guide_referral` or `ritual_sequence_conflict` alert without a `journey_alert_dispositions` record → **SOFT-GATE (`409 CONFLICT_HANDOFF_REQUIRED`)** — never silently auto-closed!
3. All open `journey_alerts` have documented dispositions (and zero open `sos`/`off_route`) → **Return allowed**:
   - Step 1 (`return`): `hotel_stays.hotel_view_active = 0`, `pilgrim_journeys.hotel_view_active = 0`, `journey_alerts.hotel_view_active = 0`, `pool_status = 'returned_pending_reset'`.
   - Step 2 (`complete-reset`): wipes `journeyPlan`, `ritualState`, `assistantHistory`, routes, and personal data on watch (`device_has_pilgrim_data = 0`), increments `state_epoch`, emits SSE `watch_state_reset`.
4. `Keep-the-Watch`: `hotel_stays.hotel_view_active = 0`, `pilgrim_journeys.hotel_view_active = 0`, `pilgrim_journeys.status = 'kept_detached'`, `journey_alerts.hotel_view_active = 0` (**hotel visibility ends immediately** while unresolved alert records remain intact and visible to `GS` / `OPS`!).

---

## Extended PDPL Scrubbing & Wipe Matrix (`D-033`, `D-036`, `D-050`)

- **On Return + Complete Clean & Wipe (reusable watch):** Wipe `journeyPlan`, `ritualState`, `localConfirmationHistory`, `assistantHistory`, routes, offline queue, and personal data from simulated watch; mark `pilgrim_journeys.status = 'ended_return'`, `hotel_view_active = 0`.
- **On Keep-the-Watch (same pilgrim):** Do NOT wipe authorized data from watch; set `hotel_view_active = 0` on stay, journey, and journey alerts so hotel loses all visibility immediately while `GS`/`OPS` keep unresolved alert records.
- **On Subsequent User Transfer & Wipe:** Execute full wipe identically to Return Wipe + clear `kept_by_pilgrim_id = NULL` + bump `state_epoch`.
- **On PDPL Anonymisation (`D-033` + Option A):** Scrub PII/medical as in Feature 001; set `pilgrim_journeys.status = 'anonymized'`, `current_stage_summary = NULL`, `hotel_view_active = 0`, and preserve only non-identifying counts/immutable audit logs (`zero` raw voice recordings ever stored!).
