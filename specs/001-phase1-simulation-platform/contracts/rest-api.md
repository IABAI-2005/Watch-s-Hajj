# REST API & Real-Time Stream Contract (Phase 1)

**Feature**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Base Path**: `/api/v1`

All protected endpoints require a signed **HTTP-only JWT session cookie** (`spw_session`). Unauthenticated requests return `401 Unauthorized`. Authorization failures return `403 Forbidden` and **always** write a `denied` entry to `audit_logs`. Conflict/guard failures return `409 Conflict`.

---

## Role Abbreviations Used in Matrix
*Exactly **6 RBAC roles** exist (`D-006`, `D-020`, `D-040`). Do NOT introduce a seventh "Hotel Admin" role; `ADM` is a platform/Ministry administrator and never hotel staff.*
- **`GS`** = `group_supervisor` *(scoped strictly to assigned `group_ids`)*
- **`OPS`** = `operations_room_operator` *(platform-wide oversight; **only** role permitted medical values & detailed historical tracks)*
- **`ADM`** = `system_admin` *(admin + CSV audit export + consent toggle/revoke only; **no** SOS handling, **no** medical values, **no** detailed historical tracks)*
- **`MV`** = `ministry_viewer` *(read-only aggregate reports; **zero PII**)*
- **`HIS`** = `hotel_inventory_staff` *(scoped to own `hotel_id`; inventory/lifecycle **only**, never monitoring/location/SOS)*
- **`HOS`** = `hotel_operations_staff` *(scoped to own `hotel_id`; requires matching per-hotel capability flag)*

---

## Endpoint & Authorization Matrix

### Authentication & Session
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `POST /auth/login` | Public | Verifies `scrypt` password hash; sets HTTP-only cookie; logs login |
| `POST /auth/logout` | Any authenticated | Clears session cookie |
| `GET /auth/me` | Any authenticated | Returns user role, hotel capability profile (if hotel user), assigned groups, locale |
| `PATCH /auth/locale` | Any authenticated | Updates `'ar' \| 'en'` preference |

### Hotels, Users, Groups & Routes
| Method & Path | Allowed Roles | Notes / Isolation |
|---|---|---|
| `GET /hotels`, `POST /hotels`, `PATCH /hotels/:id/capabilities` | `ADM`, `OPS` (read only) | Updates 5 independent flags + `tier1_routing_mode`; audit-logged. *(Technical proposal — Category B: warn/reject `tier1_routing_mode = 'hotel_only'` when neither `cap_sos_response` nor `cap_route_compliance_off_route` is enabled; runtime `tier2_fallback` remains fail-safe.)* |
| `GET /hotels/:id` | `ADM`, `OPS`, `HIS`/`HOS` (own `hotel_id` ONLY) | Cross-hotel access → `403` + audit log |
| `GET /users`, `POST /users`, `PATCH /users/:id` | `ADM` | Creates users across 6 roles; enforces `hotel_id` null/non-null invariants |
| `GET /groups`, `POST /groups`, `PATCH /groups/:id` | `ADM`, `OPS` (read), `GS` (assigned groups read) | Includes assembly points management (`POST /groups/:id/assembly-points`) |
| `GET /routes`, `POST /routes`, `PATCH /routes/:id` | `ADM` (write), `OPS` (read), `GS` (assigned groups read), `HIS` (own-pool approved route list for checkout sync) | Versioned Waypoint Routes (`published_at_sim_ms`) |

### Pilgrims & PDPL Privacy
| Method & Path | Allowed Roles | Notes / Isolation |
|---|---|---|
| `GET /pilgrims` | `OPS` (all), `ADM` (admin list, no medical), `GS` (assigned groups), `HIS` (active `hotel_stays` at own hotel: minimal check-in fields only — **no GPS/medical**), `HOS` (active `hotel_stays` at own hotel, filtered by enabled flags — **no medical**) | Hotel queries join strictly on `hotel_stays WHERE hotel_id = user.hotel_id AND hotel_view_active = 1`: eligible active guests are visible to `HIS` *before* watch assignment, and visibility ends **immediately** on Return or Keep-the-Watch |
| `GET /pilgrims/:id/tracks` | **`OPS` ONLY** | Detailed historical tracks preserved strictly under original pilgrim / `anonymized_token` (`D-015`, `D-024`, `D-038`, `FR-027`); audit-logged (`sensitive_data_accessed = 1` on identifiable PII). **`403` + audit log** for `GS` (operational active-group location/route views only — no unrestricted historical tracks), `ADM` (even when pseudonymized), `MV`, `HIS`, and `HOS` |
| `POST /pilgrims`, `PATCH /pilgrims/:id` | `ADM` (or `OPS` accommodation note) | Encrypts `name`, `passport_id`, `external_ref_id` with AES-256-GCM; creates/updates active `hotel_stays` row |
| `GET /pilgrims/:id/medical` | **`OPS` ONLY** | Requires `consent_granted = 1`; **403** for `HIS`, `HOS`, `GS`, `ADM`, `MV` (even during active SOS!); writes `sensitive_data_accessed = 1` audit log (`D-026`, `D-037`) |
| `PUT /pilgrims/:id/medical` | **`OPS` ONLY** | Creates or updates encrypted `blood_type` / `chronic_illnesses` strictly when `consent_granted = 1` (`409 Conflict` if consent not granted); writes `sensitive_data_accessed = 1` audit log with **zero plaintext medical values** in `metadata_json`; **`403` + audit log** for `ADM`, `GS`, `MV`, `HIS`, `HOS` (`D-037`) |
| `PUT /pilgrims/:id/medical/consent` | **`ADM` ONLY** | Toggles/revokes `consent_granted` flag **ONLY**; **MUST NEVER accept, read, create, update, or return medical field values (`blood_type`, `chronic_illnesses`)**. Returns **only** `{ pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }`. Revoking scrubs medical fields immediately to `NULL` and audit-logs. `403` for `HIS`, `HOS`, `GS`, `MV`, `OPS` (`D-037`) |
| `POST /pdpl/pilgrims/:id/anonymize` | `ADM` | **409 Conflict** ONLY if active temporary `watch_pilgrim_assignments` row or open `sos`/`off_route` alert (`D-033`). An `ownership_transferred_kept` watch without an open alert does **not** block anonymisation or retention expiry: irreversibly scrubs PII + medical + `external_ref_id`, assigns non-reversible `anonymized_token`, preserves anonymized history per `D-033`, sets `watches.kept_by_pilgrim_id = NULL`, keeps watch operational offline for its current holder (no return to hotel inventory, no restored hotel access), and prevents future uplinks from associating with the anonymized identity |
| `GET /pdpl/retention-candidates` | `ADM` | Dynamically evaluates synthetic profiles against `simulation_clock_state.sim_now_ms` and configured `pdpl_retention_days` (default 90 days) |

### Watch Inventory & Lifecycle (`D-019`, `D-024`, `D-029`, `D-032`)
| Method & Path | Allowed Roles | Notes / Isolation |
|---|---|---|
| `GET /watches` | `OPS` (all), `ADM` (all), `HIS` (own hotel pool inventory + device health/sync status — zero GPS/route compliance/SOS), `HOS` (own hotel pool active `hotel_stays` only; field-gated below), `GS` (assigned groups) | `OPS` and `GS` use `LEFT JOIN hotels` / `LEFT JOIN watch_pilgrim_assignments` (with `GS` resolving active assigned-group pilgrim via `COALESCE(active_assignment.pilgrim_id, watches.kept_by_pilgrim_id)`) so kept-watch rows (`hotel_id = NULL`) are never dropped. For `HOS`: `battery_pct`, `connection_status`, `synced_at_sim_ms`, `synced_route_version` require `cap_device_health = 1`; `last_lat`, `last_lon`, `last_seen_sim_ms` require `cap_live_location = 1`; `route_status` requires `cap_route_compliance_off_route = 1`. `HIS`/`HOS` never see kept-watch records; cross-hotel access → `403` + audit log |
| `POST /watches/:id/assign-hotel` | `ADM` | Assigns watch to hotel pool (`watch_hotel_assignments`) |
| `POST /watches/:id/assign-pilgrim` | `HIS` (own hotel), `ADM` | Validates **both** `watch.current_hotel_id === targetHotelId` (`pool_status = 'available'`) **and** pilgrim has an active `hotel_stays` row at the exact same `targetHotelId`; cross-hotel → `403` + audit log; increments `watches.state_epoch` |
| `POST /watches/:id/return` | `HIS` (own hotel), `ADM` | **Step 1:** **409** if open `sos`/`off_route`; atomically sets `returned_pending_reset`, `active_in_hotel_view = 0`, `hotel_stays.hotel_view_active = 0` (`ended_return`), and auto-clears open assignment-specific `low_battery`/`lost_connection` alerts |
| `POST /watches/:id/complete-reset` | `HIS` (own hotel), `ADM` | **Step 2:** wipes `simulated_device_state_json`, sets `device_has_pilgrim_data = 0`, sets `pool_status = available`, increments `watches.state_epoch`, emits SSE `watch_state_reset` |
| `POST /watches/:id/keep-transfer` | `HIS` (own hotel), `ADM` | **409** if open `sos`/`off_route`; atomically sets `ownership_transferred_kept`, `current_hotel_id = NULL`, `kept_by_pilgrim_id = pilgrim_id` (`D-036`), `active_in_hotel_view = 0`, `hotel_stays.hotel_view_active = 0` (`ended_keep_transfer`), auto-clears open assignment-specific `low_battery`/`lost_connection` alerts, and **preserves `device_has_pilgrim_data = 1` (no auto-wipe!)** |
| `POST /watches/:id/simulate-subsequent-transfer-wipe` | `ADM` | Phase 1 test action on `ownership_transferred_kept` watch (`D-032`, `D-036`): securely wipes device data (`device_has_pilgrim_data = 0`), clears `kept_by_pilgrim_id = NULL`, increments `watches.state_epoch`, emits SSE `watch_state_reset`, logs event |
| `POST /watches/:id/maintenance` | `HIS` (own hotel), `ADM` | Transitions `available` → `maintenance`; logs `maintenance_flag` (non-PII) |
| `POST /watches/:id/return-to-pool` | `HIS` (own hotel), `ADM` | Transitions `maintenance` → `available`; logs `maintenance_cleared` (non-PII) |
| `GET /watches/:id/lifecycle` | `HIS` (own hotel, **non-PII metadata only!**), `OPS`, `ADM` | Returns `watch_lifecycle_events` with zero pilgrim PII for hotel accounts |
| `GET /watches/:id/commands` | `OPS`, `ADM`, `HIS` (own-hotel `route_sync` status only) | Lists command delivery & acknowledgement status (`queued`, `delivered`, `acknowledged`, `failed`, `result`) |
| `POST /watches/:id/commands` | `OPS`, `ADM` | `command_type`: `route_switch`, `duty_cycle`, `ping_status` (`D-029`); `403` for `GS` / `HOS` / `HIS` |
| `POST /watches/:id/route-sync` | `OPS`, `ADM`, `HIS` (strictly own-hotel `available` / `returned_pending_reset` checkout/reset ONLY) | Loads approved Waypoint Route onto watch, clears Outdated-Route Warning (`D-029`), increments `watches.state_epoch`; `403`/`409` for `ownership_transferred_kept`, `maintenance`, or cross-hotel |
| `GET /watches/:id/device-state` | `OPS`, `ADM` | Returns canonical `WatchState`, `stateEpoch`, and pending commands for browser `/watch` bootstrap and stale-`localStorage` wipe reconciliation |

### Telemetry, Alerts & Notifications
| Method & Path | Allowed Roles | Notes / Concurrency |
|---|---|---|
| `POST /telemetry/uplink` | **`OPS`, `ADM`** (HTTP-only session cookie for browser `/watch`; server Scenario Simulator invokes ingestion service in-process — **zero** static secrets in frontend code) | Accepts strictly PII-free `LoRaPayload`; rejects stale `stateEpoch` (`409 CONFLICT_STALE_EPOCH`) after a server wipe; deduplicates on `UNIQUE(watch_id, client_event_id)` (`200 OK { deduplicated: true }`); for `ownership_transferred_kept` watches (`D-036`), resolves `pilgrim_id = kept_by_pilgrim_id` (`assignment_id = NULL`, `hotel_id = NULL`, zero previous-hotel visibility); once `kept_by_pilgrim_id` is cleared to `NULL` by PDPL anonymisation/retention expiry or subsequent-transfer wipe, future uplinks are **not** associated with the anonymized identity and do **not** silently create a new identity or resume personal-data collection; processes `command_ack` (`commandId`) → `watch_commands.status = 'acknowledged'`; returns `UplinkResponse { accepted, deduplicated, stateEpoch, pendingCommands, serverSyncHints }` (marking returned commands `delivered`). *(Commercial connectivity subscription, ownership, and warranty policies remain open per `D-019`.)* |
| `GET /alerts` | `OPS` (all), `GS` (assigned groups), `HOS` (own hotel active `hotel_stays` only, alert-type gated) | `OPS` and `GS` use `LEFT JOIN hotels` / `LEFT JOIN watch_pilgrim_assignments` so kept-watch alerts (`assignment_id = NULL`, `hotel_id = NULL`) are never dropped. Per-alert-type eligibility (`D-035`): an ineligible Tier 1 recipient MUST NOT receive an alert merely because they participate in `Co-Tier 1` for another alert type. For `HOS`: `low_battery`/`lost_connection` require `cap_device_health = 1`; `off_route` requires `cap_route_compliance_off_route = 1`; `sos` requires `cap_sos_awareness_readonly = 1` OR `cap_sos_response = 1` (`403` if none enabled). Zero eligible Tier 1 triggers immediate `tier2_fallback` (`D-031`, `D-035`). `HIS`/`HOS` never see kept-watch alerts. `403` for `HIS`, `ADM`, `MV` |
| `POST /alerts/:id/acknowledge` | Authorized Tier 1 (`GS` for group or `HOS` with `sos_response` / `route_compliance_off_route` matching routing mode) or `OPS` | `sos_awareness_readonly` alone → `403`. Atomic `BEGIN IMMEDIATE` lock (`WHERE owner_user_id IS NULL`); already claimed → `409 Conflict` + logged |
| `POST /alerts/:id/escalate` | Accountable Tier 1 (`GS` or `HOS`) | Manual escalation to Tier 2 (`OPS`) with audit-logged reason (`D-030`) |
| `POST /alerts/:id/takeover` | **`OPS` ONLY** | Tier 2 intervention/takeover on active/acknowledged SOS with mandatory reason (`D-030`) |
| `POST /alerts/:id/close` | Accountable Tier 1 owner or `OPS` | Closure `status`: `resolved` or `false_alarm` (`sos` only) + mandatory note; closing an SOS queues internal `sos_closed` downlink to clear watch `sosActive` and restore normal duty cycle (no pilgrim cancel). `403` for `ADM`, `HIS`, `MV`, `sos_awareness_readonly`-only, or unauthorized hotel/user |
| `GET /notifications` | `OPS` (all), `GS` (assigned groups), `HOS` (own hotel active stays matching enabled alert flags) | Returns in-app simulated SMS/push/voice `notification_logs` (**strictly zero medical data** in `message_en`/`message_ar`). `403` for `HIS`, `MV`, and `ADM` (`ADM` audits via `GET /audit-logs`) |

### Audit Logs, Reports, Settings, Simulation, Map & Live Stream
| Method & Path | Allowed Roles | Notes |
|---|---|---|
| `GET /audit-logs` | `ADM` | Filterable by action, role, outcome, `sensitive_data_accessed`, date |
| `GET /audit-logs/export` | `ADM` | Downloads **CSV**; **self-logs** `audit_log_exported` into `audit_logs` (`D-029`) |
| `GET /reports/daily` | `MV`, `OPS`, `ADM` | Aggregate operational metrics only — **zero PII** (`D-006`) |
| `GET /reports/daily/export` | `MV`, `OPS`, `ADM` | Downloads **CSV** (PDF optional if time permits); **zero PII** verified |
| `GET /settings`, `PATCH /settings` | `ADM` (write), `OPS` (read) | Admin-configurable thresholds seeded from `D-028` |
| `GET /simulation/clock` | Any authenticated | Read-only current simulation clock state for UI indicator (`D-039`) |
| `POST /simulation/clock` | **`OPS`, `ADM`** | Controls `1×`, `10×`, `60×`, `pause`, `advanceMs` (`D-034`, `D-039`); **`403` + audit-logged** for `GS`, `MV`, `HIS`, `HOS` |
| `POST /simulation/scenarios/run` | `OPS`, `ADM` | Launches deterministic scenario (including 50-pilgrim lossless preset) using `packages/watch-core` |
| `GET /map/status` | Any authenticated | Returns dataset installed/verified status, declared bounds, zoom range, and attribution string read dynamically from `data/map/manifest.json` (never hardcoded) |
| `GET /map/style.json`, `GET /map/makkah.pmtiles`, `GET /map/glyphs/:fontstack/:range.pbf`, `GET /map/sprites/*`, `GET /map/rtl-text.js` | Any authenticated | Served exclusively from runtime `MAP_DATA_DIR` (default `data/map/`, **outside** `frontend/public/`), HTTP-only session cookie (`credentials: 'same-origin'`), HTTP `Range` (`206 Partial Content`) on `makkah.pmtiles`, same-origin RTL worker/glyphs, **zero external URLs** (`D-013`, `D-034`) |
| `GET /stream` (SSE) | Any authenticated | Streams role-scoped real-time events (`telemetry`, `alert_updated`, `clock_tick`, `command_updated`, `watch_state_reset`); **never** includes medical fields or cross-hotel events |

---

## Standard Error Envelope
```json
{
  "error": {
    "code": "FORBIDDEN | CONFLICT_ALREADY_CLAIMED | CONFLICT_OPEN_ALERT | CONFLICT_STALE_EPOCH | VALIDATION_ERROR | NOT_FOUND",
    "message_en": "Human-readable English message",
    "message_ar": "رسالة واضحة باللغة العربية",
    "details": {}
  }
}
```
