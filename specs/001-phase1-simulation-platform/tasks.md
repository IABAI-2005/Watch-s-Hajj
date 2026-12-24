---
description: "Task breakdown for Phase 1 Simulation Platform — Smart Pilgrim Watch"
---

# Tasks: Phase 1 Simulation Platform — Smart Pilgrim Watch

**Input**: Design documents from `/specs/001-phase1-simulation-platform/` and approved project records (`DECISIONS.md` `D-001`–`D-040`, `.specify/memory/constitution.md` `v1.0.0`, `docs/glossary.md`).

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/rest-api.md](contracts/rest-api.md), [contracts/watch-core-protocol.md](contracts/watch-core-protocol.md), [quickstart.md](quickstart.md), and [checklists/phase1-readiness.md](checklists/phase1-readiness.md).

**Tests**: Mandatory automated verification suites (Vitest unit, Fastify `inject` API/RBAC/isolation matrix, 50-pilgrim lossless simulation, and two-tier Playwright E2E) are included per Constitution Principle VI and `SC-001`–`SC-010`. Red-green test-first ordering is **not** mandated by the constitution.

**Organization**: Tasks are grouped by user story (`US1`–`US5`) following `spec.md` priorities (`P1` → `P2`) so each story is independently buildable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (`US1`–`US5`; omitted in Setup, Foundational, and Polish phases)
- Every task includes exact repository-relative file paths matching [plan.md](plan.md)
- Field constraints are cited explicitly to `data-model.md` using exact `Entity.field` names rather than duplicated verbatim prose

## Path Conventions

- **3-workspace npm monorepo** (`Node.js 24 LTS`, `npm 11+`): `packages/watch-core/`, `backend/`, `frontend/`, `scripts/`, `data/` (runtime gitignored)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Initialize the 3-workspace TypeScript monorepo, test runners, local fonts, and bilingual i18n scaffolding.

- [X] T001 Create 3-workspace monorepo root configuration (`packages/watch-core`, `backend`, `frontend`), scripts (`dev`, `build`, `start`, `test`, `test:e2e`, `test:e2e:map-gate`, `db:seed`, `map:verify`), and `.gitignore` (ignoring `data/`, `.env`, `node_modules/`, `dist/`) in `package.json` and `.gitignore`
- [X] T002 [P] Initialize TypeScript 5.x workspace configs and package manifests in `tsconfig.base.json`, `packages/watch-core/package.json`, `backend/package.json`, and `frontend/package.json`
- [X] T003 [P] Create local demo environment template (`JWT_SECRET`, `FIELD_ENC_KEY_BASE64`, `MAP_DATA_DIR=data/map`, `DB_PATH=data/spw.sqlite`, `PORT`) with zero committed secrets in `.env.example`
- [X] T004 [P] Configure Vite, React 19, Tailwind CSS v4 (CSS logical properties for RTL/LTR), and Playwright in `frontend/vite.config.ts`, `frontend/index.html`, `frontend/src/index.css`, and `frontend/playwright.config.ts`
- [X] T005 [P] Configure Vitest test runners across workspaces in `packages/watch-core/vitest.config.ts` and `backend/vitest.config.ts`
- [X] T006 [P] Bundle local Arabic (Noto Sans Arabic) and Latin fonts with zero CDN dependencies in `frontend/public/fonts/` and font-face declarations in `frontend/src/styles/fonts.css`
- [X] T007 [P] Scaffold bilingual `i18next` / `react-i18next` configuration and initial Arabic (`ar`, RTL) / English (`en`, LTR) dictionaries in `frontend/src/i18n/index.ts`, `frontend/src/i18n/ar.json`, and `frontend/src/i18n/en.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core database, shared watch-core types & `SimulationClock`, security, RBAC, audit, SSE, canonical clock API, auth, seed, and frontend router shell required before any user story begins.

**⚠️ CRITICAL**: No user story work may begin until this phase is complete.

- [X] T008 Implement runtime config loader validating environment variables (`JWT_SECRET`, `FIELD_ENC_KEY_BASE64`, `MAP_DATA_DIR`, `DB_PATH`, `PORT`) with zero hardcoded secrets in `backend/src/config.ts`
- [X] T009 Implement `node:sqlite` (`DatabaseSync`) WAL client (`PRAGMA journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`) and strictly synchronous `withImmediateTransaction()` helper (forbidding `await` inside `BEGIN IMMEDIATE` blocks) in `backend/src/db/client.ts`
- [X] T010 Author complete SQLite DDL schema, partial unique indexes (`hotel_stays`, open `alerts`, `UNIQUE(watch_id, client_event_id)`), and `BEFORE UPDATE`/`BEFORE DELETE` DB-level immutability triggers on `audit_logs` in `backend/src/db/schema.sql`, enforcing all canonical constraints from `data-model.md` for `hotels.id`, `hotels.name_en`, `hotels.name_ar`, `hotels.code`, `hotels.tier1_routing_mode`, `hotels.cap_device_health`, `hotels.cap_live_location`, `hotels.cap_route_compliance_off_route`, `hotels.cap_sos_awareness_readonly`, `hotels.cap_sos_response`, `users.id`, `users.username`, `users.display_name`, `users.password_hash`, `users.role`, `users.hotel_id`, `users.locale`, `users.is_active`, `user_group_assignments.user_id`, `user_group_assignments.group_id`, `pilgrim_groups.id`, `pilgrim_groups.default_route_id`, `pilgrim_groups.tier1_routing_mode`, `assembly_points.id`, `assembly_points.group_id`, `assembly_points.radius_m`, `waypoint_routes.id`, `waypoint_routes.group_id`, `waypoint_routes.version`, `waypoint_routes.published_at_sim_ms`, `waypoint_routes.is_approved`, `pilgrims.id`, `pilgrims.name_enc`, `pilgrims.passport_id_enc`, `pilgrims.external_ref_id_enc`, `pilgrims.group_id`, `pilgrims.anonymized_token`, `pilgrims.is_anonymized`, `pilgrims.created_at_sim_ms`, `hotel_stays.id`, `hotel_stays.pilgrim_id`, `hotel_stays.hotel_id`, `hotel_stays.status`, `hotel_stays.hotel_view_active`, `hotel_stays.started_at_sim_ms`, `hotel_stays.ended_at_sim_ms`, `pilgrim_medical_profiles.pilgrim_id`, `pilgrim_medical_profiles.blood_type_enc`, `pilgrim_medical_profiles.chronic_illnesses_enc`, `pilgrim_medical_profiles.consent_granted`, `watches.id`, `watches.pool_status`, `watches.current_hotel_id`, `watches.kept_by_pilgrim_id`, `watches.inventory_ownership_type`, `watches.battery_pct`, `watches.connection_status`, `watches.duty_cycle_mode`, `watches.active_route_id`, `watches.state_epoch`, `watches.device_has_pilgrim_data`, `watch_hotel_assignments.id`, `watch_hotel_assignments.watch_id`, `watch_hotel_assignments.hotel_id`, `watch_hotel_assignments.release_reason`, `watch_pilgrim_assignments.id`, `watch_pilgrim_assignments.watch_id`, `watch_pilgrim_assignments.hotel_id`, `watch_pilgrim_assignments.pilgrim_id`, `watch_pilgrim_assignments.end_reason`, `watch_pilgrim_assignments.active_in_hotel_view`, `watch_lifecycle_events.id`, `watch_lifecycle_events.watch_id`, `watch_lifecycle_events.hotel_id`, `watch_lifecycle_events.event_type`, `watch_lifecycle_events.actor_user_id`, `watch_commands.id`, `watch_commands.watch_id`, `watch_commands.command_type`, `watch_commands.status`, `watch_commands.result`, `watch_commands.issued_by_user_id`, `telemetry_events.id`, `telemetry_events.watch_id`, `telemetry_events.assignment_id`, `telemetry_events.pilgrim_id`, `telemetry_events.client_event_id`, `telemetry_events.command_id`, `telemetry_events.seq`, `telemetry_events.state_epoch`, `telemetry_events.event_type`, `telemetry_events.sim_timestamp_ms`, `telemetry_events.ingested_wall_at`, `alerts.id`, `alerts.type`, `alerts.status`, `alerts.watch_id`, `alerts.assignment_id`, `alerts.pilgrim_id`, `alerts.hotel_id`, `alerts.group_id`, `alerts.tier1_routing_mode`, `alerts.owner_user_id`, `alerts.closed_by_user_id`, `alert_events.id`, `alert_events.alert_id`, `alert_events.event_type`, `notification_logs.id`, `notification_logs.alert_id`, `notification_logs.channel`, `audit_logs.id`, `audit_logs.action`, `audit_logs.outcome`, `audit_logs.sensitive_data_accessed`, `system_settings.key`, `system_settings.value`, `simulation_clock_state.id`, `simulation_clock_state.speed_multiplier`, and `simulation_clock_state.is_paused`
- [X] T011 [P] Define zero-I/O shared watch-core types (`NavigationState`, `PrimaryDisplayStatus`, orthogonal `WatchState`, strictly PII-free `LoRaPayload` with `command_ack`/`commandId`/`stateEpoch`, `WatchCommand` with internal `sos_closed`, `UplinkResponse`, `WaypointRoute`, `GuidanceCue`, `WatchThresholds`) and deterministic shared `SimulationClock` (`1×`, `10×`, `60×`, pause, `advanceBy(ms)`) per `contracts/watch-core-protocol.md` in `packages/watch-core/src/types.ts` and `packages/watch-core/src/clock.ts`
- [X] T012 [P] Implement AES-256-GCM field encryption (`iv:authTag:ciphertext`) in `backend/src/crypto/field-crypto.ts` and `scrypt` password hashing with constant-time compare in `backend/src/crypto/password.ts`
- [X] T013 [P] Implement HMAC-SHA256 HTTP-only `SameSite=Lax` JWT session cookie helpers and JSON-header CSRF guard in `backend/src/auth/jwt.ts`
- [X] T014 Implement immutable append-only audit service (scrubbing plaintext PII/medical values from `metadata_json`) citing `data-model.md` (`audit_logs.id`, `audit_logs.action`, `audit_logs.outcome`, `audit_logs.sensitive_data_accessed`) in `backend/src/services/audit.service.ts`
- [X] T015 Implement centralized RBAC & isolation guard enforcing strictly 6 roles (`D-040`), 5 per-hotel capability flags (`D-027`), active `hotel_stays` tenant scoping, group scoping, unconditional medical/historical-track restrictions (`D-037`, `D-038`), and automatic denial audit logging citing `data-model.md` (`users.role`, `users.hotel_id`, `hotels.cap_device_health`, `hotels.cap_live_location`, `hotels.cap_route_compliance_off_route`, `hotels.cap_sos_awareness_readonly`, `hotels.cap_sos_response`, `hotel_stays.hotel_view_active`) in `backend/src/auth/policy.ts`
- [X] T016 [P] Implement bilingual standard error envelope (`FORBIDDEN`, `CONFLICT_ALREADY_CLAIMED`, `CONFLICT_OPEN_ALERT`, `CONFLICT_STALE_EPOCH`, `VALIDATION_ERROR`, `NOT_FOUND` with `message_en`/`message_ar`) in `backend/src/http/errors.ts`
- [X] T017 [P] Implement role/hotel/group-scoped SSE broadcaster (`telemetry`, `alert_updated`, `clock_tick`, `command_updated`, `watch_state_reset` — never emitting medical fields or cross-hotel events) in `backend/src/services/sse.ts`
- [X] T018 Implement canonical simulation-clock service & routes (`GET /api/v1/simulation/clock` any auth; `POST /api/v1/simulation/clock` strictly `OPS`/`ADM` per `D-039`, broadcasting `clock_tick` over SSE and supporting tick listeners) citing `data-model.md` (`simulation_clock_state.id`, `simulation_clock_state.speed_multiplier`, `simulation_clock_state.is_paused`) in `backend/src/services/clock.service.ts` and `backend/src/routes/clock.routes.ts`
- [X] T019 Implement authentication & session routes (`POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `PATCH /api/v1/auth/locale`) citing `data-model.md` (`users.username`, `users.password_hash`, `users.locale`, `users.is_active`) in `backend/src/routes/auth.routes.ts`
- [X] T020 Implement Fastify 5 modular-monolith app factory registering cookies, error handler, `/api/v1/stream` SSE, `auth.routes.ts` (`T019`), `clock.routes.ts` (`T018`), and static frontend SPA serving in `backend/src/server.ts`
- [X] T021 Implement synthetic demo seeder creating 3+ hotels with distinct capability profiles (`Inventory-only`, `Partially integrated / Monitoring-enabled`, `SOS-enabled`), 6 role demo logins, groups, assembly points, approved routes across Haram/Mina/Arafat/Muzdalifah, 50 synthetic pilgrims with optional consented medical profiles, watch pool using canonical `WatchState` from `T011` covering Return/Keep-the-Watch states, `D-028` default `system_settings` (`system_settings.key`, `system_settings.value`), and initial `simulation_clock_state` (`simulation_clock_state.id`, `simulation_clock_state.speed_multiplier`, `simulation_clock_state.is_paused`) citing `data-model.md` in `backend/src/db/seed.ts`
- [X] T022 [P] Implement frontend typed REST client (`credentials: 'same-origin'`), SSE hook, root RTL/LTR `LocaleSwitcher`, `SimClockBar` (interactive for `OPS`/`ADM`, read-only badge for other roles per `D-039`), `LoginPage`, and router shell `frontend/src/App.tsx` (wiring `/login` and auth guard) in `frontend/src/api/client.ts`, `frontend/src/api/useEventStream.ts`, `frontend/src/components/LocaleSwitcher.tsx`, `frontend/src/components/SimClockBar.tsx`, `frontend/src/pages/LoginPage.tsx`, `frontend/src/App.tsx`, and `frontend/src/main.tsx`

**Checkpoint**: Foundation ready — shared watch-core types/clock, canonical clock API, auth, SSE, DB schema, seed, and router shell are complete.

---

## Phase 3: User Story 1 — Pilgrim Standalone Waypoint Guidance & Long-Press SOS (Priority: P1) 🎯 MVP

**Goal**: Complete the pure `packages/watch-core` navigation/SOS engine, interactive browser Virtual Watch UI (`/watch`), PII-free telemetry uplink with offline retry deduplication, and full command delivery / `command_ack` / `sos_closed` / `state_epoch` reconciliation loop.

**Independent Test**: Open `/watch` (signed in as `OPS`/`ADM`), disconnect toggle ON, walk a synthetic route, verify directional/symbol/vibration/sound cues + Arabic/English labels, confirm 30 m/5 s emits 0 alerts and 30 m/60 s emits 1 alert, test orthogonal low-battery/SOS states, hold SOS 3 s (no confirmation/cancel), reconnect to verify deduplicated delivery (`SC-001`), confirm `command_ack` correlation and internal `sos_closed` duty-cycle restoration, and verify `409 CONFLICT_STALE_EPOCH` wipe protection.

### Implementation for User Story 1

- [X] T023 [P] [US1] Implement Haversine distance, bearing, and local equirectangular point-to-polyline corridor projection around Makkah latitude (`~21.4° N`) in `packages/watch-core/src/geometry.ts`
- [X] T024 [US1] Implement pure watch state machine (`tickWatch`, `getPrimaryDisplayStatus`, `startSosPress`, `releaseOrEvaluateSosPress`, `applyCommand`, `applyServerSyncHints`, `wipeWatchData`) enforcing 30 m/60 s vs. 5 s deviation filtering, orthogonal SOS/low-battery/outdated-route flags, 3 s long-press SOS with zero confirmation/cancel, offline queue/retry, offline route-age vs. connected version-mismatch warnings, and `command_ack` emission in `packages/watch-core/src/state-machine.ts` and `packages/watch-core/src/index.ts`
- [X] T025 [P] [US1] Implement telemetry and watch-command repository layer enforcing `UNIQUE(watch_id, client_event_id)` idempotency and nullable unassigned/kept-watch telemetry columns citing `data-model.md` (`telemetry_events.id`, `telemetry_events.watch_id`, `telemetry_events.assignment_id`, `telemetry_events.pilgrim_id`, `telemetry_events.client_event_id`, `telemetry_events.command_id`, `telemetry_events.seq`, `telemetry_events.state_epoch`, `telemetry_events.event_type`, `telemetry_events.sim_timestamp_ms`, `telemetry_events.ingested_wall_at`, `watch_commands.id`, `watch_commands.watch_id`, `watch_commands.command_type`, `watch_commands.status`, `watch_commands.result`, `watch_commands.issued_by_user_id`) in `backend/src/repositories/telemetry.repository.ts` and `backend/src/repositories/command.repository.ts`
- [X] T026 [US1] Implement telemetry ingestion and command-delivery service processing PII-free `LoRaPayload`, enforcing `watches.state_epoch` (`409 CONFLICT_STALE_EPOCH`), resolving active assignment or `watches.kept_by_pilgrim_id` (`D-036`; refusing to re-link or create identity once cleared to `NULL`), correlating `command_ack` (`commandId`), returning `UplinkResponse` (`pendingCommands`, `serverSyncHints`), and transitioning `queued → delivered → acknowledged` citing `data-model.md` (`watches.state_epoch`, `watches.kept_by_pilgrim_id`, `watches.battery_pct`, `watches.connection_status`, `watches.duty_cycle_mode`) in `backend/src/services/command.service.ts`
- [X] T027 [US1] Implement `POST /api/v1/telemetry/uplink` (HTTP-only session cookie `OPS`/`ADM`; zero static frontend secrets) and `GET /api/v1/watches/:id/device-state` routes in `backend/src/routes/telemetry.routes.ts` and register `telemetry.routes.ts` in `backend/src/server.ts`
- [X] T028 [US1] Build interactive browser Virtual Watch UI (`/watch`) powered directly by `@spw/watch-core` with directional arrows, visual symbols, vibration/sound cue indicators, bilingual Arabic/English labels, 3 s long-press SOS (no confirmation/cancel), orthogonal SOS/deviation/low-battery/outdated-route badges, offline toggle, `localStorage` queue persistence with `stateEpoch` & SSE `watch_state_reset` reconciliation in `frontend/src/pages/VirtualWatchPage.tsx` and wire `/watch` route in `frontend/src/App.tsx`

### Tests for User Story 1

- [X] T029 [P] [US1] Write comprehensive Vitest unit tests covering `geometry`, `SimulationClock`, 30 m/60 s vs. 5 s off-route filter, orthogonal SOS/low-battery/deviation states, 3 s long-press SOS + no cancel, offline queue retry, age vs. version outdated-route warnings, `applyCommand` (`route_switch`, `duty_cycle`, `ping_status`, `route_sync`, internal `sos_closed`), and `wipeWatchData` in `packages/watch-core/tests/watch-core.test.ts`
- [X] T030 [P] [US1] Write Fastify `inject` integration tests covering `POST /api/v1/telemetry/uplink` auth, retry deduplication (`SC-001`), command `queued → delivered → acknowledged` loop, `serverSyncHints`, and `409 CONFLICT_STALE_EPOCH` wipe protection in `backend/tests/telemetry-commands.test.ts`

**Checkpoint**: User Story 1 (`MVP`) is fully functional, routed in `App.tsx`/`server.ts`, and independently testable.

---

## Phase 4: User Story 2 — Two-Tier SOS & Off-Route Escalation with Single-Owner Accountability (Priority: P1)

**Goal**: Implement configurable Tier 1 routing (`Supervisor-only`, `Hotel-only`, `Co-Tier 1`), per-alert-type eligibility (`D-035`), atomic `Co-Tier 1` ownership lock, 3-min/2-min SOS escalation, single 5-min off-route escalation, Tier 2 fallback & takeover, human-only closure (`False Alarm` + internal `sos_closed` downlink), auto-clear battery/connection alerts, and medical-free `notification_logs`.

**Independent Test**: Trigger SOS and off-route alerts across `Supervisor-only`, `Hotel-only`, `Co-Tier 1`, and partial `Co-Tier 1` (`D-035`) configs; confirm connected SOS `< 30 s` (`SC-002`), atomic first-to-ack lock (`409` loser logged), 3-min escalation + 2-min re-flag (`SC-003`), single 5-min off-route escalation & route-return persistence, missing-Tier-1 fallback (`D-031`), manual escalation, `OPS` takeover, `False Alarm` closure, auto-clear battery/connection, and zero medical data in `notification_logs`.

### Implementation for User Story 2

- [X] T031 [P] [US2] Implement alert, alert-event, and non-medical notification-log repositories using `LEFT JOIN hotels` and `LEFT JOIN watch_pilgrim_assignments` citing `data-model.md` (`alerts.id`, `alerts.type`, `alerts.status`, `alerts.watch_id`, `alerts.assignment_id`, `alerts.pilgrim_id`, `alerts.hotel_id`, `alerts.group_id`, `alerts.tier1_routing_mode`, `alerts.owner_user_id`, `alerts.closed_by_user_id`, `alert_events.id`, `alert_events.alert_id`, `alert_events.event_type`, `notification_logs.id`, `notification_logs.alert_id`, `notification_logs.channel`) in `backend/src/repositories/alert.repository.ts` and `backend/src/repositories/notification.repository.ts`
- [X] T032 [US2] Implement `alert.service.ts` enforcing single source of truth for `alerts.hotel_id` (active assignment; `NULL` for kept watches), nullable `alerts.assignment_id`, per-alert-type Tier 1 eligibility (`D-035`: no partial `Co-Tier 1` spillover), immediate Tier 2 fallback when zero eligible Tier 1 recipients exist (`D-031`), atomic synchronous `BEGIN IMMEDIATE` `Co-Tier 1` ownership lock (`409 CONFLICT_ALREADY_CLAIMED` + both attempts logged), repeat-SOS & repeat-off-route deduplication via partial unique open-alert index, Tier 1 manual escalation, `OPS` intervention/takeover, human-only closure (`resolved` / `false_alarm`) enqueueing internal `sos_closed` downlink, persistent off-route alerts after route return, auto-clear `low_battery`/`lost_connection`, and strictly medical-free `notification_logs` dispatches in `backend/src/services/alert.service.ts`
- [X] T033 [US2] Implement `SimulationClock`-driven timer evaluator integrated with `clock.service.ts` (`T018`; never wall-clock `setTimeout`) handling 3-min SOS Tier 2 escalation, 2-min SOS re-flagging, single 5-min default off-route escalation without re-flagging, 15-min lost-connection detection, and 30-day outdated-route checks in `backend/src/services/timer.service.ts`
- [X] T034 [US2] Implement alert & notification routes (`GET /api/v1/alerts`, `POST /api/v1/alerts/:id/acknowledge`, `POST /api/v1/alerts/:id/escalate`, `POST /api/v1/alerts/:id/takeover`, `POST /api/v1/alerts/:id/close`, `GET /api/v1/notifications`) enforcing `cap_device_health`, `cap_route_compliance_off_route`, `cap_sos_awareness_readonly` (read-only `403` on mutations), `cap_sos_response`, `LEFT JOIN` for `OPS`/`GS`, and `403` on `/notifications` for `HIS`/`MV`/`ADM` in `backend/src/routes/alert.routes.ts`
- [X] T035 [P] [US2] Build shared bilingual `AlertQueue` component (SOS/off-route/battery/connection tabs, ownership lock badge, acknowledge/manual-escalate/takeover/close + `False Alarm` modals gated by role/flags) in `frontend/src/components/AlertQueue.tsx`
- [X] T036 [P] [US2] Build shared bilingual `NotificationLogPanel` component displaying simulated SMS, push, and voice dispatches in `frontend/src/components/NotificationLogPanel.tsx`
- [X] T037 [US2] Wire alert ingestion hooks into `command.service.ts`, attach `timer.service.ts` to `clock.service.ts` (`T018`), and register `alert.routes.ts` and SSE `alert_updated` broadcasts in `backend/src/services/command.service.ts` and `backend/src/server.ts`

### Tests for User Story 2

- [X] T038 [P] [US2] Write comprehensive Fastify `inject` tests covering connected SOS latency (`SC-002`), atomic `Co-Tier 1` concurrent race, partial `Co-Tier 1` per-alert-type eligibility (`D-035`), 3-min SOS escalation + 2-min re-flag (`SC-003`), single 5-min off-route escalation + route-return persistence + missing-Tier-1 fallback (`D-031`), manual escalation, `OPS` takeover, `False Alarm` closure + internal `sos_closed` downlink, repeat-SOS/off-route dedupe, auto-clear battery/connection, and zero medical data in `notification_logs` in `backend/tests/alerts-escalation.test.ts`

**Checkpoint**: User Stories 1 and 2 work independently and integrate cleanly.

---

## Phase 5: User Story 3 — Configurable Multi-Hotel Operations, Watch Inventory Lifecycle & Strict Isolation (Priority: P1)

**Goal**: Deliver the independently buildable Adaptive Modular Hotel Dashboard (`/hotel`), explicit `hotel_stays` visibility boundary (`GET /api/v1/pilgrims`), all 6 `D-019` watch-inventory distinctions, two-step Return-and-Wipe vs. same-pilgrim Keep-the-Watch continuity (`D-036`), maintenance lifecycle, `HIS` checkout/reset Route Sync, and Phase 5 hotel RBAC/lifecycle verification. *(Offline map tab integrates into `HotelDashboard.tsx` in Phase 6 `T055` once `OfflineMapView` exists.)*

**Independent Test**: Sign in as `HIS` and `HOS` across all 3 seeded hotels; confirm adaptive module visibility (without requiring map), `cap_device_health` field & alert gating, `HIS` pre-assignment `hotel_stays` guest visibility via `GET /api/v1/pilgrims`, cross-hotel `403` isolation, active-alert `409` block on Return/Keep-the-Watch, two-step Return wipe vs. Keep-the-Watch non-wipe & same-pilgrim continuity with zero previous-hotel visibility (`D-036`), `simulate-subsequent-transfer-wipe`, and maintenance transitions (`SC-007`).

### Implementation for User Story 3

- [X] T039 [P] [US3] Implement hotel, `hotel_stays`, watch/lifecycle, and `pilgrim.repository.ts` repositories with `LEFT JOIN hotels` / `LEFT JOIN watch_pilgrim_assignments` for `OPS`/`GS` (`COALESCE(active_assignment.pilgrim_id, watches.kept_by_pilgrim_id)`) and strict `hotel_stays.hotel_view_active = 1` isolation for `HIS`/`HOS` citing `data-model.md` (`hotels.id`, `hotels.name_en`, `hotels.name_ar`, `hotels.code`, `hotels.tier1_routing_mode`, `hotels.cap_device_health`, `hotels.cap_live_location`, `hotels.cap_route_compliance_off_route`, `hotels.cap_sos_awareness_readonly`, `hotels.cap_sos_response`, `hotel_stays.id`, `hotel_stays.pilgrim_id`, `hotel_stays.hotel_id`, `hotel_stays.status`, `hotel_stays.hotel_view_active`, `hotel_stays.started_at_sim_ms`, `hotel_stays.ended_at_sim_ms`, `watches.id`, `watches.pool_status`, `watches.current_hotel_id`, `watches.kept_by_pilgrim_id`, `watches.inventory_ownership_type`, `watches.active_route_id`, `watches.device_has_pilgrim_data`, `watch_hotel_assignments.id`, `watch_hotel_assignments.watch_id`, `watch_hotel_assignments.hotel_id`, `watch_hotel_assignments.release_reason`, `watch_pilgrim_assignments.id`, `watch_pilgrim_assignments.watch_id`, `watch_pilgrim_assignments.hotel_id`, `watch_pilgrim_assignments.pilgrim_id`, `watch_pilgrim_assignments.end_reason`, `watch_pilgrim_assignments.active_in_hotel_view`, `watch_lifecycle_events.id`, `watch_lifecycle_events.watch_id`, `watch_lifecycle_events.hotel_id`, `watch_lifecycle_events.event_type`, `watch_lifecycle_events.actor_user_id`, `pilgrims.id`, `pilgrims.name_enc`, `pilgrims.passport_id_enc`, `pilgrims.external_ref_id_enc`, `pilgrims.group_id`, `pilgrims.anonymized_token`, `pilgrims.is_anonymized`, `pilgrims.created_at_sim_ms`) in `backend/src/repositories/hotel.repository.ts`, `backend/src/repositories/stay.repository.ts`, `backend/src/repositories/watch.repository.ts`, and `backend/src/repositories/pilgrim.repository.ts`
- [X] T040 [US3] Implement `lifecycle.service.ts` covering all 6 `D-019` distinctions, dual-ownership validation on `assign-pilgrim` (`watch.current_hotel_id === stay.hotel_id`), active-alert `409` guard on Return/Keep-the-Watch, two-step Return (`returned_pending_reset` + immediate `hotel_stays.hotel_view_active = 0` & `active_in_hotel_view = 0` + assignment-end auto-clear of `low_battery`/`lost_connection` → `complete-reset` wipe + `state_epoch` bump + SSE `watch_state_reset`), same-pilgrim Keep-the-Watch (`ownership_transferred_kept`, `current_hotel_id = NULL`, `kept_by_pilgrim_id = pilgrim_id`, no auto-wipe, `device_has_pilgrim_data = 1`), `simulate-subsequent-transfer-wipe` (`kept_by_pilgrim_id = NULL`, `device_has_pilgrim_data = 0`, `state_epoch` bump), maintenance (`available ↔ maintenance`), and non-PII `watch_lifecycle_events` in `backend/src/services/lifecycle.service.ts`
- [X] T041 [US3] Implement hotel routes (`GET /api/v1/hotels`, `POST /api/v1/hotels`, `GET /api/v1/hotels/:id`, `PATCH /api/v1/hotels/:id/capabilities` with Category B `hotel_only` capability alignment guard + audit log) and scoped guest listing `GET /api/v1/pilgrims` (minimal check-in fields for `HIS` via active `hotel_stays`, flag-filtered active stays for `HOS`, plus `OPS`/`ADM`/`GS` list — zero medical values) in `backend/src/routes/hotel.routes.ts` and `backend/src/routes/pilgrim.routes.ts`
- [X] T042 [US3] Implement watch inventory, lifecycle, maintenance, and command routes (`GET /api/v1/watches` with strict `cap_device_health`/`cap_live_location`/`cap_route_compliance_off_route` projection for `HOS` & zero GPS/SOS for `HIS`, `POST /watches/:id/assign-hotel`, `/assign-pilgrim`, `/return`, `/complete-reset`, `/keep-transfer`, `/simulate-subsequent-transfer-wipe`, `/maintenance`, `/return-to-pool`, `GET /watches/:id/lifecycle`, `GET /watches/:id/commands`, `POST /watches/:id/commands`, `POST /watches/:id/route-sync` restricted to checkout/reset `available`/`returned_pending_reset` for `HIS`) in `backend/src/routes/watch.routes.ts`
- [X] T043 [P] [US3] Build shared `LifecycleTable` component (pool inventory, active checked-in guest issuance, two-step Return & Wipe, Keep-the-Watch, maintenance toggle, non-PII lifecycle history) in `frontend/src/components/LifecycleTable.tsx`
- [X] T044 [P] [US3] Build shared `TelemetryPanel` component rendering device health (`cap_device_health`), last-known location (`cap_live_location`), and route status (`cap_route_compliance_off_route`) gated dynamically by capability flags in `frontend/src/components/TelemetryPanel.tsx`
- [X] T045 [US3] Build independently buildable Adaptive Modular `HotelDashboard` (`/hotel`) reusing shared `LifecycleTable`, `TelemetryPanel`, `AlertQueue`, and `NotificationLogPanel` so Inventory is always visible while Monitoring and SOS tabs appear strictly per enabled hotel flags and user role (`HIS` vs. `HOS`; map slot integrated in Phase 6 `T055`) in `frontend/src/pages/HotelDashboard.tsx`
- [X] T046 [US3] Register `hotel.routes.ts`, `watch.routes.ts`, and initial `pilgrim.routes.ts` (`GET /api/v1/pilgrims`) in `backend/src/server.ts` and wire `/hotel` route guard in `frontend/src/App.tsx`

### Tests for User Story 3

- [X] T047 [P] [US3] Write Phase 5 Fastify `inject` hotel RBAC & isolation test suite covering all 6 roles across Phase 2–5 endpoints (`/hotels`, `/watches`, `/pilgrims` guest view, `/alerts`, `/notifications`, `/simulation/clock`), `5 capability flags × 3+ synthetic hotels`, `cap_device_health` field & alert gating, `HIS` monitoring/SOS denial, cross-hotel `403` + audit log, and `D-040` six-role boundary in `backend/tests/hotel-rbac-isolation.test.ts`
- [X] T048 [P] [US3] Write Fastify `inject` lifecycle test suite covering `hotel_stays` pre-assignment guest visibility (`GET /api/v1/pilgrims`) & immediate post-Return/Keep-the-Watch PII removal, cross-hotel `assign-pilgrim` `403`, active-alert `409` block, two-step Return wipe vs. same-pilgrim Keep-the-Watch non-wipe & operational continuity (`D-036`) with zero previous-hotel visibility, assignment-end auto-clear of `low_battery`/`lost_connection`, `simulate-subsequent-transfer-wipe`, maintenance transitions, and `HIS` checkout/reset-only `route-sync` (`SC-007`) in `backend/tests/lifecycle.test.ts`

**Checkpoint**: All P1 user stories (`US1`, `US2`, `US3`) are independently buildable, routed, and verified without forward dependencies.

---

## Phase 6: User Story 4 — Central Ministry Oversight, Offline Makkah Map & Routine Operations (Priority: P2)

**Goal**: Deliver continuous `OPS` platform-wide oversight, `OPS`-only consent-gated medical create/read/update (`D-037`), `OPS`-only detailed historical tracks (`D-038`), `GS` assigned-group live operations, group/assembly-point/route CRUD, authenticated runtime offline map serving from `data/map/` (`MAP_DATA_DIR`, outside `frontend/public/`), `OfflineMapView` integration into both `/ministry` and `/hotel`, and `npm run map:verify` without assuming unverified map data/licensing.

**Independent Test**: Open `/ministry` as `OPS` and `GS`; confirm `GS` sees only assigned-group live locations/routes (`403` on unassigned groups, commands, medical, and historical tracks), `OPS` creates/reads/updates consented medical values (`403` for `ADM`/`GS`/`MV`/`HIS`/`HOS`) and reads historical tracks, `HotelDashboard` displays `OfflineMapView` strictly when location/route/SOS capabilities are enabled, and `/api/v1/map/*` serves authenticated HTTP `Range` (`206`) responses from `MAP_DATA_DIR` with zero external URLs.

### Implementation for User Story 4

- [X] T049 [P] [US4] Implement pilgrim-group, assembly-point, waypoint-route, and separate medical-profile repositories citing `data-model.md` (`pilgrim_groups.id`, `pilgrim_groups.default_route_id`, `pilgrim_groups.tier1_routing_mode`, `assembly_points.id`, `assembly_points.group_id`, `assembly_points.radius_m`, `waypoint_routes.id`, `waypoint_routes.group_id`, `waypoint_routes.version`, `waypoint_routes.published_at_sim_ms`, `waypoint_routes.is_approved`, `pilgrim_medical_profiles.pilgrim_id`, `pilgrim_medical_profiles.blood_type_enc`, `pilgrim_medical_profiles.chronic_illnesses_enc`, `pilgrim_medical_profiles.consent_granted`) in `backend/src/repositories/group.repository.ts`, `backend/src/repositories/route.repository.ts`, and `backend/src/repositories/medical.repository.ts`
- [X] T050 [US4] Implement group, assembly-point, and versioned waypoint-route routes (`GET/POST/PATCH /api/v1/groups`, `POST /api/v1/groups/:id/assembly-points`, `GET/POST/PATCH /api/v1/routes`) in `backend/src/routes/group-route.routes.ts`
- [X] T051 [US4] Extend `pilgrim.routes.ts` with `POST/PATCH /api/v1/pilgrims`, `OPS`-only `GET /api/v1/pilgrims/:id/tracks` (`D-038` with `LEFT JOIN` supporting `anonymized_token`), and `OPS`-only consent-gated `GET/PUT /api/v1/pilgrims/:id/medical` (`D-037`) enforcing AES-256-GCM encryption, `consent_granted = 1` (`409` if unconsented), `sensitive_data_accessed = 1` audit logs with zero plaintext medical metadata, and `403` for unauthorized roles in `backend/src/routes/pilgrim.routes.ts`
- [X] T052 [US4] Implement authenticated local offline map serving routes (`GET /api/v1/map/status` reading `data/map/manifest.json`, `GET /api/v1/map/style.json`, `GET /api/v1/map/makkah.pmtiles` with HTTP `Range` / `206 Partial Content` & `Accept-Ranges: bytes`, `GET /api/v1/map/glyphs/:fontstack/:range.pbf`, `GET /api/v1/map/sprites/*`, `GET /api/v1/map/rtl-text.js`) strictly from runtime `MAP_DATA_DIR` (`data/map/`, outside `frontend/public/`) with zero external URLs in `backend/src/routes/map.routes.ts`
- [X] T053 [P] [US4] Implement pre-demo offline map verification script (`npm run map:verify`) validating `data/map/manifest.json` integrity, required local files, zero `http://`/`https://` URLs in `style.json`, and declared coverage of Haram, Mina, Arafat, and Muzdalifah without assuming or inventing unverified coordinates/licenses in `scripts/verify-map.ts`
- [X] T054 [US4] Build shared `OfflineMapView` component using MapLibre GL JS + `pmtiles` protocol, local `setRTLTextPlugin('/api/v1/map/rtl-text.js')` with same-origin credentials, dynamic `maxBounds` & legal attribution from `/api/v1/map/status`, `"outside offline coverage"` indicator, missing-dataset gate banner when `makkah.pmtiles` is absent, and dynamic GeoJSON overlays for synthetic pilgrims, approved routes, assembly points, hotels, and alerts in `frontend/src/components/OfflineMapView.tsx`
- [X] T055 [US4] Build Ministry operational workspace (`/ministry`) for `OPS` and `GS` in `frontend/src/pages/MinistryDashboard.tsx` and integrate `OfflineMapView` (gated by `cap_live_location` / `cap_route_compliance_off_route` / `cap_sos_*`) into `frontend/src/pages/HotelDashboard.tsx`
- [X] T056 [US4] Register `group-route.routes.ts` and `map.routes.ts` in `backend/src/server.ts` and wire `/ministry` route guard in `frontend/src/App.tsx`

### Tests for User Story 4

- [X] T057 [P] [US4] Write Fastify `inject` tests covering `OPS`-only `GET`/`PUT /api/v1/pilgrims/:id/medical` (`consent_granted` enforcement, zero plaintext audit metadata, `403` for `ADM`/`GS`/`MV`/`HIS`/`HOS`), `OPS`-only `GET /api/v1/pilgrims/:id/tracks` (`403` for `GS`/`ADM`/`MV`/`HIS`/`HOS` including pseudonymized tracks `D-038`), `GS` live operational location/route access preservation (including kept watches via `LEFT JOIN`), and `OPS`/`ADM`/`HIS` watch-command & Route Sync RBAC (`D-029`) in `backend/tests/ministry-medical-tracks.test.ts`
- [X] T058 [P] [US4] Write Fastify `inject` tests for `/api/v1/map/*` verifying session authentication (`401` unauthenticated), `GET /api/v1/map/status` dynamic manifest loading, HTTP `Range` (`206 Partial Content`) byte serving on a test `.pmtiles` fixture, and zero external URL leakage in `backend/tests/map-serving.test.ts`

**Checkpoint**: User Story 4 is complete and `OfflineMapView` is integrated into both `/ministry` and `/hotel`.

---

## Phase 7: User Story 5 — Saudi PDPL Privacy Workflows, Audit Log, Daily Reports & 50-Pilgrim Scenario Simulation (Priority: P2)

**Goal**: Deliver `ADM`-only consent-flag toggle/revocation (`{ pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }`), dynamic simulation-clock retention candidates, `D-033` + Option A kept-watch anonymisation, DB-immutable audit log + self-logged CSV export, PII-free `MV` daily reports + CSV export, Scenario Simulator (`/simulator`) coordinated with `clock.service.ts` (`T018`), and the full cross-platform `6 roles × 5 capability flags × 3+ hotels` RBAC matrix (`SC-006`).

**Independent Test**: Run consent revocation, dynamic 90-day retention check, active-assignment/open-alert `409` anonymisation block, and Option A kept-watch anonymisation (`kept_by_pilgrim_id = NULL`, future uplinks unlinked); verify `audit_logs` DB triggers reject `UPDATE`/`DELETE`; verify `ADM` CSV export self-logs; verify `MV` daily report CSV contains 0 PII; verify full cross-platform RBAC matrix (`SC-006`); verify `POST /simulation/clock` returns `403` for non-`OPS`/`ADM`; run the 50-pilgrim scenario with 0 lost records (`SC-005`, `SC-010`).

### Implementation for User Story 5

- [X] T059 [P] [US5] Implement deterministic multi-pilgrim scenario definitions (including the 50-pilgrim lossless scenario with offline bursts, retries, 5 s vs. 60 s off-route, and SOS alerts, plus `Co-Tier 1` race preset) using the shared watch core in `packages/watch-core/src/scenario.ts`
- [X] T060 [US5] Implement `pdpl.service.ts` providing `ADM`-only consent-flag toggle & revocation scrubbing (`PUT /api/v1/pilgrims/:id/medical/consent` returning strictly `{ pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }` with zero medical values), dynamic simulation-clock retention-candidate evaluation (`COALESCE(last_ended_stay_or_assignment_sim_ms, created_at_sim_ms) + pdpl_retention_days * 86400000 <= sim_now_ms`), and `POST /api/v1/pdpl/pilgrims/:id/anonymize` enforcing `D-033` (blocking ONLY active temporary `watch_pilgrim_assignments` or open `sos`/`off_route` alerts) and Option A kept-watch unlinking (`watches.kept_by_pilgrim_id = NULL`, irreversible PII/medical/`external_ref_id` scrub, non-reversible `anonymized_token`) in `backend/src/services/pdpl.service.ts`
- [X] T061 [P] [US5] Implement PII-free daily operational aggregate report generator and RFC-4180 CSV exporter (active pilgrims, SOS count, avg response time, escalations, off-route, false alarms, low-battery/offline counts — 0 PII) in `backend/src/services/report.service.ts`
- [X] T062 [US5] Implement `simulation.service.ts` executing in-process 50-pilgrim `@spw/watch-core` scenarios coordinated with `clock.service.ts` (`T018`) and `timer.service.ts` (`T033`) in `backend/src/services/simulation.service.ts`
- [X] T063 [US5] Implement admin, PDPL, report, audit-log, and scenario-run routes (`GET/POST/PATCH /api/v1/users`, `GET/PATCH /api/v1/settings`, `PUT /api/v1/pilgrims/:id/medical/consent`, `POST /api/v1/pdpl/pilgrims/:id/anonymize`, `GET /api/v1/pdpl/retention-candidates`, `GET /api/v1/audit-logs`, `GET /api/v1/audit-logs/export` self-logged CSV `D-029`, `GET /api/v1/reports/daily`, `GET /api/v1/reports/daily/export`, `POST /api/v1/simulation/scenarios/run` strictly `OPS`/`ADM`) citing `data-model.md` (`users.role`, `users.hotel_id`, `system_settings.key`, `system_settings.value`) in `backend/src/routes/admin.routes.ts` and `backend/src/routes/simulation.routes.ts`
- [X] T064 [P] [US5] Build Scenario Simulator UI (`/simulator`) for `OPS`/`ADM` launching deterministic presets (including 50-pilgrim lossless run) with synchronized `SimClockBar` and live ingestion counters in `frontend/src/pages/SimulatorPage.tsx`
- [X] T065 [US5] Extend `MinistryDashboard.tsx` with `MV` and `ADM` views (`frontend/src/pages/MinistryDashboard.tsx`), register `admin.routes.ts` & `simulation.routes.ts` in `backend/src/server.ts`, and wire `/simulator` route guard in `frontend/src/App.tsx`

### Tests for User Story 5

- [X] T066 [P] [US5] Write Fastify `inject` tests for PDPL, audit immutability, reports, and clock RBAC covering DB-level `audit_logs` `UPDATE`/`DELETE` trigger rejection, self-logged `ADM` audit CSV export, `ADM` consent response shape `{ pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }`, `D-033` `409` active-assignment/open-alert guard, Option A kept-watch anonymisation + `kept_by_pilgrim_id = NULL` + future uplink non-association, dynamic `pdpl_retention_days` under accelerated clock, `MV` daily report CSV 0-PII check, and `POST /simulation/clock` `403` for `GS`/`MV`/`HIS`/`HOS` (`SC-010`) in `backend/tests/pdpl-audit-reports.test.ts`
- [X] T067 [P] [US5] Write exhaustive cross-platform `6 roles × 5 capability flags × 3+ synthetic hotels` RBAC & medical-isolation security matrix spanning ALL platform endpoints (hotels, watches, pilgrims, medical read/write/consent, historical tracks, alerts, notifications, reports, audit logs, settings, PDPL, simulation clock/scenarios) verifying zero medical-data leaks even during active SOS (`SC-006`, `D-040`) in `backend/tests/rbac-full-matrix.test.ts`
- [X] T068 [P] [US5] Write automated 50-pilgrim Scenario Simulator test validating 0 lost telemetry/SOS records, 0 duplicate SOS incidents, `< 50 ms/tick` ingestion budget, and complete audit trail (`SC-005`, `SC-010`) in `backend/tests/scenario-50.test.ts`

**Checkpoint**: All five user stories (`US1`–`US5`) and the full cross-platform RBAC matrix are complete and independently verified.

---

## Phase 8: Polish, E2E Verification & Pre-Demo Gates

**Purpose**: Cross-cutting security/performance hardening, two-tier Playwright E2E verification, single-process build check, and explicit tracking of unresolved external gates.

- [ ] T069 [P] Create minimal isolated local test-fixture PMTiles/manifest bundle strictly for non-`SC-008` standard E2E plumbing tests (explicitly marked as test fixture, never used for `SC-008` sign-off) in `frontend/e2e/fixtures/map/`
- [ ] T070 [P] Write standard Playwright E2E test suite (`npm run test:e2e`) covering Arabic (RTL) ↔ English switching (`SC-009`), Virtual Watch non-text cues & 3 s long-press SOS + server closure restoring normal duty cycle, adaptive 3-hotel dashboard visibility, `60×` accelerated SOS escalation, command delivery/ack loop, and zero outbound network requests against the isolated test map fixture in `frontend/e2e/phase1.spec.ts`
- [ ] T071 [P] Write dedicated Playwright real-map acceptance gate (`npm run test:e2e:map-gate`) validating `SC-008` against a legally verified `data/map/makkah.pmtiles` + `manifest.json` in browser offline mode (authenticated HTTP `Range` `206`, real streets & building footprints across Haram/Mina/Arafat/Muzdalifah, Arabic RTL vector labels, visible attribution, constrained bounds / outside-coverage banner, `0` external requests, `0` broken tiles) in `frontend/e2e/map-gate.spec.ts`
- [X] T072 Write security & performance verification suite checking zero inline secrets, `SameSite` + JSON-header CSRF enforcement, zero PII/medical leakage in logs/SSE/CSV, `< 150 ms p95` REST latency, and `< 30 s` connected SOS ceiling (`SC-002`) in `backend/tests/performance-security.test.ts`
- [X] T073 Verify single-process local production build (`npm run build && npm start`) serving compiled SPA, `/api/v1/*`, SSE, and `/api/v1/map/*` with zero external services (`D-016`) in `package.json` and `backend/src/server.ts`
- [ ] T074 Execute full `quickstart.md` End-to-End Validation Scenarios 1–9 (`npm test && npm run test:e2e`) and record evidence against `specs/001-phase1-simulation-platform/checklists/phase1-readiness.md` (leaving reviewer-owned `[x]` checkboxes untouched)
- [X] T075 Create Pre-Demo External Gates & Open Risks handover tracker documenting offline Makkah map sourcing/coverage/licensing/attribution (UNVERIFIED), Saudi PDPL formal legal review & data-controller split pre-real-data, `D-019` commercial policies (ownership/pricing/deposits/warranty/connectivity subscriptions), and `CHK012` bilingual notification template finalization in `data/PRE-DEMO-GATES.md`

---

## Checklist Coverage Matrix (`CHK001`–`CHK036` → Task IDs)

| Checklist ID | Covered By Task IDs | Checklist ID | Covered By Task IDs |
|---|---|---|---|
| `CHK001` | `T011`, `T023`, `T024`, `T028`, `T029` | `CHK019` | `T040`, `T042`, `T043`, `T048` |
| `CHK002` | `T011`, `T024`, `T028`, `T029` | `CHK020` | `T010`, `T031`, `T039`, `T040`, `T042`, `T048` |
| `CHK003` | `T011`, `T024`, `T025`, `T026`, `T027`, `T030`, `T032` | `CHK021` | `T011`, `T024`, `T026`, `T028`, `T030`, `T040` |
| `CHK004` | `T024`, `T026`, `T029`, `T030` | `CHK022` | `T039`, `T051`, `T057` |
| `CHK005` | `T011`, `T018`, `T022`, `T062`, `T064`, `T066` | `CHK023` | `T015`, `T049`, `T051`, `T057`, `T060`, `T063`, `T067` |
| `CHK006` | `T016`, `T020`, `T030`, `T047`, `T067` | `CHK024` | `T011`, `T012`, `T014`, `T017`, `T032`, `T038`, `T072` |
| `CHK007` | `T024`, `T028`, `T029`, `T032`, `T038` | `CHK025` | `T026`, `T060`, `T063`, `T066` |
| `CHK008` | `T021`, `T024`, `T029`, `T033`, `T038` | `CHK026` | `T060`, `T063`, `T066`, `T075` |
| `CHK009` | `T032`, `T034`, `T038` | `CHK027` | `T010`, `T014`, `T063`, `T066` |
| `CHK010` | `T032`, `T034`, `T035`, `T038` | `CHK028` | `T010`, `T025`, `T030`, `T059`, `T068` |
| `CHK011` | `T032`, `T033`, `T038`, `T040`, `T048` | `CHK029` | `T009`, `T032`, `T038` |
| `CHK012` | `T031`, `T032`, `T036`, `T075` | `CHK030` | `T003`, `T008`, `T012`, `T013`, `T027`, `T072`, `T073` |
| `CHK013` | `T010`, `T015`, `T021`, `T047`, `T065`, `T067` | `CHK031` | `T004`, `T006`, `T007`, `T022`, `T028`, `T070` |
| `CHK014` | `T015`, `T034`, `T042`, `T044`, `T045`, `T047`, `T067` | `CHK032` | `T068`, `T072` |
| `CHK015` | `T015`, `T039`, `T051`, `T055`, `T057` | `CHK033` | `T052`, `T053`, `T054`, `T058`, `T071` |
| `CHK016` | `T015`, `T039`, `T040`, `T042`, `T047`, `T048` | `CHK034` | `T053`, `T058`, `T069`, `T070`, `T071`, `T075` |
| `CHK017` | `T061`, `T063`, `T065`, `T066`, `T067` | `CHK035` | `T001`, `T021`, `T073`, `T074` |
| `CHK018` | `T010`, `T039`, `T040`, `T048` | `CHK036` | `T010`, `T021`, `T075` |

---

## Dependencies & Execution Order

### Phase Dependencies
- **Phase 1 (Setup, `T001`–`T007`):** No dependencies — start immediately.
- **Phase 2 (Foundational, `T008`–`T022`):** Depends on Phase 1 — **blocks all user stories (`US1`–`US5`)**. Provides DB schema, watch-core types & `SimulationClock`, canonical clock API (`T018`), auth (`T019`), `server.ts` (`T020`), seed (`T021`), and `App.tsx` router shell (`T022`).
- **Phase 3 (`US1`, P1 — MVP, `T023`–`T030`):** Depends on Phase 2.
- **Phase 4 (`US2`, P1, `T031`–`T038`):** Depends on Phase 2 (integrates with `US1` `command.service.ts` and Phase 2 `clock.service.ts` via `T037`).
- **Phase 5 (`US3`, P1, `T039`–`T048`):** Depends on Phase 2 and `US2` (`AlertQueue`, `NotificationLogPanel`); **zero dependency on Phase 6 map components**.
- **Phase 6 (`US4`, P2, `T049`–`T058`):** Depends on Phase 2 + `US3` (`pilgrim.repository.ts`, initial `pilgrim.routes.ts`, `HotelDashboard.tsx` for `OfflineMapView` integration in `T055`).
- **Phase 7 (`US5`, P2, `T059`–`T068`):** Depends on Phases 2–6 (runs full cross-platform RBAC matrix `T067` after every endpoint exists).
- **Phase 8 (Polish & Pre-Demo Gates, `T069`–`T075`):** Depends on all user stories (`US1`–`US5`).

### Within Each User Story
- Repositories & pure modules before services
- Services before routes
- Route registration in `backend/src/server.ts` & UI routing in `frontend/src/App.tsx` before tests
- Automated tests verify every story invariant before checkpoint sign-off

### Parallel Opportunities
- **Phase 1:** `T002`–`T007` run in parallel after `T001`.
- **Phase 2:** `T011`, `T012`, `T013`, `T016`, `T017`, `T022` run in parallel alongside DB/policy setup.
- **User Stories:** `T023`, `T025`, `T029`, `T030` (`US1`); `T031`, `T035`, `T036`, `T038` (`US2`); `T039`, `T043`, `T044`, `T047`, `T048` (`US3`); `T049`, `T053`, `T057`, `T058` (`US4`); `T059`, `T061`, `T064`, `T066`–`T068` (`US5`); `T069`–`T071` (`Polish`).

---

## Parallel Example: User Story 1

```text
# Parallel modules after Phase 2:
T023 [P] [US1] packages/watch-core/src/geometry.ts
T025 [P] [US1] backend/src/repositories/telemetry.repository.ts + command.repository.ts

# Sequential integration:
T024 [US1] packages/watch-core/src/state-machine.ts + index.ts
T026 [US1] backend/src/services/command.service.ts
T027 [US1] backend/src/routes/telemetry.routes.ts (registered in backend/src/server.ts)
T028 [US1] frontend/src/pages/VirtualWatchPage.tsx (wired in frontend/src/App.tsx)

# Parallel automated tests:
T029 [P] [US1] packages/watch-core/tests/watch-core.test.ts
T030 [P] [US1] backend/tests/telemetry-commands.test.ts
```

---

## Implementation Strategy

### MVP First (Recommended First Milestone)
1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)**
2. Complete **Phase 3 (`US1` — Standalone Watch Core + Virtual Watch UI + Command Loop)**
3. **Validate independently** (`T029` + `T030` green) before expanding

### Incremental Delivery
1. Foundation → `US1` (MVP) → `US2` (SOS/Off-Route Escalation) → `US3` (Multi-Hotel & Watch Lifecycle, independently buildable) → `US4` (Ministry Oversight, Offline Map & Map Integration) → `US5` (PDPL, Audit, Reports, 50-Pilgrim Simulator & Full RBAC Matrix) → Phase 8 (E2E & Pre-Demo Gates)

---

## Open External Dependencies & Unresolved Gates (Preserved Explicitly — NOT Resolved Here)

- **Offline Makkah Map Dataset, Coverage, Licensing & Attribution (`CHK034`):** UNVERIFIED external dependency. `npm run map:verify` and `npm run test:e2e:map-gate` (`T053`, `T071`) gate `SC-008` without assuming OSM ODbL 1.0 or Ministry GIS clearance.
- **Saudi PDPL Formal Legal Review & Data-Controller Split (`CHK026`, `CHK036`):** Required before any real pilgrim data enters the platform (`D-008`).
- **Commercial Policies (`D-019`, `CHK036`):** Legal watch ownership (`'unspecified'`), pricing, rentals, deposits, Keep-the-Watch eligibility, warranty, firmware-update responsibility, and commercial connectivity subscriptions remain **Open**.
- **Bilingual Simulated Notification Message Templates (`CHK012`):** Final Arabic/English template copy remains an open non-blocking detail tracked in `DECISIONS.md` and `T075`.
