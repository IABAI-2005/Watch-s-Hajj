# REST API Contracts: 003-watch-offline

**Feature Branch**: `003-watch-offline`
**Date**: 2026-12-26
**Governance**: `DECISIONS.md` (`D-001`–`D-056`), Constitution `v2.1.0`, clarified `spec.md` (`2026-12-26`).

All endpoints remain same-origin on the local hotel/camp gateway. Zero external hosts. Zero direct PII on watch uplink payloads (`D-004`, `D-008`, `D-050`).

---

## 1. Watch Session & Pilgrim Files (`D-052`, `D-054`)

- **`POST /api/v1/pilgrim/session`** — Exchanges per-watch access code for HTTP-only `spw_watch_session` cookie.
  - TTL: **sliding `24 h`** when anchored to `hotel_stays.status = 'active'`; **`12 h`** renewable for `ownership_transferred_kept` (`D-036`).
- **`GET /api/v1/pilgrim/me`** — Requires valid watch session; silently refreshes session cookie if stay is active and code is unrevoked.
  - Returns minimal watch state **plus compact per-pilgrim file**: `{ watchId, stateEpoch, poolStatus, stayStatus, stage, journey, simNowMs, pilgrimPlan: { room, camp, tent, assemblyPoint, activeRoute, activityTimes, turnPoints, missingDayScript, hotelPackage: { id, version, checksumSha256 } | null } }`.
- **`GET /api/v1/pilgrim/package`** — Requires valid watch session; returns the active versioned, checksummed `hotel_packages` manifest strictly for the watch's current hotel (or `null` if none / `kept`).
- **`POST /api/v1/watches/:id/access-code/revoke`** — Roles: `OPS`, `ADM`, `HIS` (own hotel only). Immediately revokes active codes for `:id` and logs audit entry.

## 2. Telemetry & Field IoT Uplinks (`D-055`, `D-056`)

- **`POST /api/v1/telemetry/uplink`** — Operator (`OPS`/`ADM`) or watch session (own `watchId` only).
  - Accepts additive fields: `recordedAtMs: number`, `gpsTimestampMs?: number | null`, `queuedOffline?: boolean`.
  - Server stores `recorded_at_ms` & `gps_timestamp_ms` alongside `sim_timestamp_ms` (server receipt) and **never overwrites** device timestamps.
  - Late SOS (`queuedOffline === true || (Date.now() - recordedAtMs) > 60_000`, using **server wall clock `Date.now()`** vs. device wall clock `recordedAtMs`) flags alert `is_late_sos = 1`, `device_pressed_at_ms = recordedAtMs`; escalation timers remain strictly separate and run from server simulation clock receipt (`opened_sim_ms`).
  - Response adds `receivedAtMs: number` (ack timestamp) and `ackId: string` so UI shows `"تم التسليم"` only after HTTP 200 ack.
  - Returns `409 CONFLICT_STALE_EPOCH` when `stateEpoch < watch.state_epoch`.
- **`POST /api/v1/field-iot/uplink`** — Operator (`OPS`/`ADM`) or watch session (own `watchId` only).
  - Accepts additive `eventType` values: `'pilgrim_lost' | 'pilgrim_exhausted' | 'pilgrim_need_help' | 'pilgrim_finished'`, plus `recordedAtMs`, `gpsTimestampMs?`.
  - First 3 open `journey_alerts` (`type = 'guide_referral'`, `preset_help_type`, `escalation_timeout_minutes = 5`) routed via hotel Tier 1 eligibility (`D-031`/`D-035`) with **single** auto-escalation to `OPS` after `5 min` from receipt.
  - `'pilgrim_finished'` is **log-only** (no alert, no escalation, no ritual completion `D-045`).
  - Strictly rejects forbidden PII / raw-audio keys (`400 VALIDATION_ERROR`). Idempotent by `(watchId, clientEventId)`.

## 3. Hotel Routes & Approval (`D-053`)

- **`GET /api/v1/routes`** — Scoped strictly by role:
  - `OPS` / `ADM`: all routes (including unapproved drafts).
  - `HOS`: own `hotel_id` (approved + pending drafts) + global approved (`hotel_id IS NULL AND is_approved = 1`).
  - `HIS`: own `hotel_id` **approved only** + global approved (`is_approved = 1`).
  - `GS`: assigned groups only (existing behavior).
- **`POST /api/v1/routes`** — Roles:
  - `ADM`: global route (`hotel_id = NULL`, default `is_approved = 1` for Feature 001 compatibility).
  - `HOS` with `cap_journey_operations = 1`: own-hotel draft (`hotel_id = user.hotelId`, **forced `is_approved = 0`**), optional `activityTimes`.
  - Denied (`403`) for `HIS`, `HOS` without flag, `MV`, `GS`.
- **`PATCH /api/v1/routes/:id`** — Roles: `ADM` (any) or `HOS` with `cap_journey_operations = 1` (own `hotel_id` only; editing resets `is_approved = 0`).
- **`POST /api/v1/routes/:id/approve`** — Roles: `OPS`, `ADM` only. Sets `is_approved = 1`, records `approved_by_user_id` & `approved_at`, deterministically computes `turn_points_json`.

## 4. Hotel Packages (`D-053`, `FR-025`)

- **`POST /api/v1/hotels/:hotelId/packages`** — Roles: `ADM`, or `HOS` with `cap_journey_operations = 1` (own `:hotelId` only). Bundles approved own-hotel routes + precomputed turn points + map metadata + audio pack manifest into a versioned row with SHA-256 checksum.
- **`GET /api/v1/hotels/:hotelId/packages/latest`** — Roles: `OPS`, `ADM`, or `HOS`/`HIS` strictly for own `:hotelId`. Cross-hotel requests return `403` and audit denial.

## 5. Staff Handover & Honest Wipe (`FR-026`, `FR-027`, `D-050`, `D-056`)

- **`POST /api/v1/watches/:id/handover`** — Roles: `HIS`, `HOS` (own hotel), `OPS`, `ADM`.
  - Body: `{ packageId, packageComplete, gpsPermissionOk, soundTestOk, airplaneReloadOk }`.
  - Sets `status = 'ready'` (`"جاهزة"`) **only** when all four booleans are `true`.
  - **Privacy rule (`2026-12-26`)**: response returns readiness status only — zero location history, zero SOS history, zero ritual history exposed to `HIS`.
- **`POST /api/v1/watches/:id/wipe-report`** — Roles: `HIS`, `HOS` (own hotel), `OPS`, `ADM`.
  - Body: `{ unsentEventsAction: 'none' | 'flushed' | 'handed_over', unsentEventsCount, indexeddbWiped, cacheWiped, failureNote? }`.
  - Server computes `wipeConfirmed = (indexeddbWiped && cacheWiped) ? 1 : 0` (never trusts a spoofed summary flag) and inserts immutable record in `watch_device_wipes`.

## 6. Role Authorization Summary (`2026-12-26` Clarification)

| Capability | `HIS` | `HOS` (`cap_journey_operations=1`) | `GS` | `OPS` | `ADM` | `MV` |
|---|---|---|---|---|---|---|
| Author/edit own-hotel route drafts | ❌ | ✅ (`is_approved=0`) | ❌ | ❌ | ✅ (global) | ❌ |
| Approve routes (`is_approved=1`) | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ |
| Provision approved routes/packages | ✅ (own/global) | ❌ | ❌ | ✅ | ✅ | ❌ |
| Handover readiness checklist (`"جاهزة"`) | ✅ (readiness only) | ✅ (own hotel) | ❌ | ✅ | ✅ | ❌ |
| On-device track replay (local IndexedDB) | ❌ | ✅ (own hotel, active stay, `cap_live_location=1`) | ✅ (active group) | ✅ | ❌ | ❌ |
| Server historical tracks (`GET /pilgrims/:id/tracks`) | ❌ | ❌ | ❌ | ✅ (`D-038`) | ❌ | ❌ |
| Preset help alerts (`pilgrim_lost/exhausted/need_help`) | ❌ | ✅ (own hotel Tier 1) | ✅ (group) | ✅ (Tier 2) | ❌ | ❌ |
