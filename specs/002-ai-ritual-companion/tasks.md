---
description: "Implementation task breakdown for Feature 002: Offline-First AI Hajj & Umrah Companion (002-ai-ritual-companion)"
---

# Tasks: Offline-First AI Hajj & Umrah Companion (`002-ai-ritual-companion`)

**Input**: Approved design documents from `/specs/002-ai-ritual-companion/`, formally ratified [Constitution v2.0.0](../../.specify/memory/constitution.md) (`2026-12-23`), [DECISIONS.md](../../DECISIONS.md) (`D-001`–`D-051`), [glossary.md](../../docs/glossary.md), and [PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md).

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/rest-api.md](contracts/rest-api.md), [contracts/watch-core-protocol.md](contracts/watch-core-protocol.md), [quickstart.md](quickstart.md).

**Tests**: Mandatory automated unit, integration, RBAC/isolation, safety, regression, and offline E2E suites are included per Constitution Principle VI, `D-051`, and `SC-001`–`SC-012` (implementation precedes dependent tests; red-green TDD is not mandated).

**Organization**: Tasks are grouped by user story (`US1`–`US6`) following `spec.md` priorities (`P1` → `P2`) so every story is independently buildable and testable on top of the protected **Feature 001** baseline (`001-phase1-simulation-platform`).

## Format: `[ID] [P?] [Story?] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Maps to `spec.md` user stories (`US1`–`US6`); omitted in Setup, Foundational, and Polish phases
- Every task cites exact repository-relative file paths and references `data-model.md` using exact `Entity.field` names for constrained fields

## Path Conventions

- Reuses the existing 3-workspace npm monorepo (`Node.js 24 LTS`): `packages/watch-core/`, `backend/`, `frontend/` (additive files only; **Feature 001 specs, checklists, and protected tables remain untouched**)

---

## Phase 1: Setup & Feature 001 Regression Baseline

**Purpose**: Lock the passing Feature 001 baseline before making any additive changes and scaffold shared Feature 002 localization and error codes.

- [X] T001 Verify unmodified Feature 001 baseline (`npm run typecheck && npm run build && npm test`) passes before Feature 002 additions and record baseline counts (`SC-001`) in the implementation verification report (keep `specs/002-ai-ritual-companion/quickstart.md` unchanged as a planning/reference document)
- [X] T002 [P] Add bilingual Arabic (`ar`, RTL) and English (`en`, LTR) dictionary keys for Hajj/Umrah pathways, six quick contextual interactions, scholarly approval badges (`draft_synthetic`), dual-mode map notices, provisioning, mandatory handoff dispositions, and non-ASR disclaimers in `frontend/src/i18n/ar.json` and `frontend/src/i18n/en.json`
- [X] T003 [P] Add additive bilingual error helpers `CONFLICT_HANDOFF_REQUIRED` (`409`) and `CONFLICT_APPROVAL_GATE` (`409`) while preserving all existing Feature 001 error codes in `backend/src/http/errors.ts`

---

## Phase 2: Foundational (Blocking Prerequisites — Additive Schema, Contracts & Policy)

**Purpose**: Non-destructive SQLite extensions, pure watch-core types/wipe helpers, sixth independent hotel capability flag (`cap_journey_operations DEFAULT 0`), and `draft_synthetic` seed fixtures required before any user story begins.

**⚠️ CRITICAL**: No user story work may begin until this phase is complete.

- [X] T004 Author non-destructive additive SQLite schema (`backend/src/db/schema-v2.sql`) and idempotent startup migration runner in `backend/src/db/client.ts` (preserving Feature 001 `alerts` `CHECK` constraints and `audit_logs` immutability triggers untouched), enforcing all canonical constraints from `data-model.md` for `hotels.cap_journey_operations`, `ritual_content_packages.id`, `ritual_content_packages.package_key`, `ritual_content_packages.content_version`, `ritual_content_packages.approval_status`, `ritual_content_packages.reviewer_authority`, `ritual_content_packages.approved_at`, `ritual_content_packages.provenance_json`, `ritual_content_packages.rules_json`, `ritual_content_packages.assistant_intents_json`, `ritual_content_packages.audio_manifest_json`, `ritual_content_packages.created_by_user_id`, `ritual_content_packages.created_at`, `journey_templates.id`, `journey_templates.name_en`, `journey_templates.name_ar`, `journey_templates.pathway_type`, `journey_templates.ritual_package_id`, `journey_templates.default_route_id`, `journey_templates.default_assembly_point_id`, `journey_templates.is_active`, `journey_templates.created_by_user_id`, `journey_templates.created_at`, `journey_templates.updated_at`, `pilgrim_journeys.id`, `pilgrim_journeys.pilgrim_id`, `pilgrim_journeys.watch_id`, `pilgrim_journeys.hotel_id`, `pilgrim_journeys.hotel_stay_id`, `pilgrim_journeys.group_id`, `pilgrim_journeys.template_id`, `pilgrim_journeys.pathway_type`, `pilgrim_journeys.ritual_package_id`, `pilgrim_journeys.assigned_route_id`, `pilgrim_journeys.assigned_assembly_point_id`, `pilgrim_journeys.pref_locale`, `pilgrim_journeys.pref_volume_pct`, `pilgrim_journeys.pref_default_visual_mode`, `pilgrim_journeys.status`, `pilgrim_journeys.current_stage_summary`, `pilgrim_journeys.hotel_view_active`, `pilgrim_journeys.started_at_sim_ms`, `pilgrim_journeys.ended_at_sim_ms`, `pilgrim_journeys.created_at`, `pilgrim_journeys.updated_at`, `provisioning_jobs.id`, `provisioning_jobs.watch_id`, `provisioning_jobs.hotel_id`, `provisioning_jobs.journey_id`, `provisioning_jobs.template_id`, `provisioning_jobs.ritual_package_id`, `provisioning_jobs.channel_mode`, `provisioning_jobs.bundle_manifest_json`, `provisioning_jobs.status`, `provisioning_jobs.initiated_by_user_id`, `provisioning_jobs.initiated_by_role`, `provisioning_jobs.created_sim_ms`, `provisioning_jobs.completed_sim_ms`, `provisioning_jobs.failure_reason`, `field_iot_events.id`, `field_iot_events.watch_id`, `field_iot_events.journey_id`, `field_iot_events.pilgrim_id`, `field_iot_events.client_event_id`, `field_iot_events.state_epoch`, `field_iot_events.event_type`, `field_iot_events.compact_payload_json`, `field_iot_events.sim_timestamp_ms`, `field_iot_events.ingested_wall_at`, `journey_alerts.id`, `journey_alerts.type`, `journey_alerts.status`, `journey_alerts.watch_id`, `journey_alerts.journey_id`, `journey_alerts.pilgrim_id`, `journey_alerts.hotel_id`, `journey_alerts.hotel_view_active`, `journey_alerts.group_id`, `journey_alerts.compact_summary_en`, `journey_alerts.compact_summary_ar`, `journey_alerts.owner_user_id`, `journey_alerts.owner_role`, `journey_alerts.opened_sim_ms`, `journey_alerts.acknowledged_sim_ms`, `journey_alerts.escalated_sim_ms`, `journey_alerts.closed_sim_ms`, `journey_alert_events.id`, `journey_alert_events.alert_id`, `journey_alert_events.event_type`, `journey_alert_events.actor_user_id`, `journey_alert_events.actor_role`, `journey_alert_events.note`, `journey_alert_events.sim_timestamp_ms`, `journey_alert_events.wall_timestamp`, `journey_alert_dispositions.id`, `journey_alert_dispositions.alert_id`, `journey_alert_dispositions.disposition`, `journey_alert_dispositions.transferred_to_role`, `journey_alert_dispositions.actor_user_id`, `journey_alert_dispositions.actor_role`, `journey_alert_dispositions.note`, `journey_alert_dispositions.sim_timestamp_ms`, `journey_alert_dispositions.wall_timestamp`, `system_settings.key`, and `system_settings.value` (`ritual_correction_window_seconds=120`, `guide_referral_escalation_minutes=10`)
- [X] T005 [P] Define pure zero-I/O Feature 002 domain contracts (`PathwayType`, `ContentApprovalStatus`, `ConfirmationChoice`, `RitualContentPackage`, `RitualStageNode`, `ConfirmationHistoryEvent`, `LocalRitualState`, `AudioAssetCategory`, `AudioPlaybackContext`, `AudioAssetDescriptor`, `AudioCuePlan`, `FieldIoTPacket`, `DualModeMapState`) per `contracts/watch-core-protocol.md` in `packages/watch-core/src/ritual-types.ts` and export them from `packages/watch-core/src/index.ts`
- [X] T006 Extend `WatchState` additively (optional `journeyPlan`, `ritualState`, `assistantHistory`, `fieldIoTQueue`, `dualModeMapActive`) and implement `wipeWatchDataV2()` clearing all journey/ritual/assistant/personal data while leaving Feature 001 `wipeWatchData()` backwards-compatible (depends on `T005`; parallelizable with `T008` after `T005`) in `packages/watch-core/src/types.ts` and `packages/watch-core/src/state-machine.ts`
- [X] T007 [P] Extend centralized RBAC capability model with `cap_journey_operations: boolean` (default `false`, strictly 6 roles preserved per `D-040`, never granted to `HIS`, zero medical/track expansion) in `backend/src/auth/policy.ts`, `backend/src/context.ts`, and `frontend/src/api/client.ts`
- [X] T008 Author deterministic `draft_synthetic` ritual content fixtures covering **Umrah**, **Hajj Tamattu**, **Hajj Qiran**, and **Hajj Ifrad**, approved variations, modeled elderly/assisted exceptions (`autoApplyAllowed: false`), closed-domain assistant response templates, and 4-category audio manifests (`neutral_ui_tone`, `neutral_ui_prompt`, `synthetic_test_placeholder`, plus sample `scholarly_approved_religious` test entry marked unapproved for Gate 1 blocking tests) (depends on `T005`; parallelizable with `T006` after `T005`) in `packages/watch-core/src/draft-ritual-packages.ts`
- [X] T009 Implement idempotent Feature 002 demo seeder (`backend/src/db/seed-v2.ts`) wired into `backend/src/db/seed.ts` seeding `draft_synthetic` packages, default journey templates, and `system_settings` (`ritual_correction_window_seconds=120`, `guide_referral_escalation_minutes=10`) while keeping `hotels.cap_journey_operations = 0` on all existing Feature 001 hotels
- [X] T010 Run Phase 2 regression checkpoint (`npm run typecheck && npm test`) confirming zero regressions on Feature 001 (`SC-001`)

**Checkpoint**: Additive schema, pure watch-core contracts, `cap_journey_operations`, and `draft_synthetic` seed fixtures are ready; Feature 001 remains 100% green.

---

## Phase 3: User Story 1 — Deterministic Ritual Rules Engine & Scholarly Approval Gate (Priority: P1) 🎯 MVP

**Goal**: Deliver the deterministic, versioned `Ritual Rules Engine` as the sole authority for Umrah, Hajj Tamattu, Hajj Qiran, and Hajj Ifrad with conservative non-GPS completion (`D-045`), bounded last-step confirmation reversal (`Q1`, `120 s` configurable default), and the backend scholarly approval gate blocking `draft_synthetic` promotion (`D-044`, `FR-001`–`FR-008`, `FR-020`).

**Independent Test**: Walk all 4 pathways + elderly/assisted exception offline; prove GPS/dwell/sensor cues never auto-complete a ritual (`SC-003`), out-of-order movement triggers simple Arabic explanation + guide referral, `Q1` reversal allows only the most recent step within `120 s` with zero dependent transitions while preserving the original confirmation untouched, and `draft_synthetic` promotion fails with `409 CONFLICT_APPROVAL_GATE` (`SC-004`).

### Implementation for User Story 1

- [X] T011 [US1] Implement pure deterministic `Ritual Rules Engine` (`evaluateContextualSignals` read-only on completion, `getAllowedNextStages`, `confirmRitualStep`, `reverseLastConfirmation` enforcing `Q1` configurable window, zero dependent transitions, immutable original confirmation, and guide referral fallback; exceptions never auto-applied) (`FR-001`–`FR-006`) in `packages/watch-core/src/ritual-engine.ts`
- [X] T012 [P] [US1] Implement `ritual.repository.ts` and `ritual.service.ts` managing versioned `ritual_content_packages` and `journey_templates`, forcing new packages to `draft_synthetic`, rejecting promotion without complete scholarly metadata (`409 CONFLICT_APPROVAL_GATE`), and audit-logging every attempt (`FR-007`, `FR-008`, `FR-020`) citing `data-model.md` (`ritual_content_packages.approval_status`, `ritual_content_packages.reviewer_authority`, `ritual_content_packages.approved_at`, `journey_templates.pathway_type`) in `backend/src/repositories/ritual.repository.ts` and `backend/src/services/ritual.service.ts`
- [X] T013 [US1] Implement `GET/POST /api/v1/ritual-packages`, `POST /api/v1/ritual-packages/:id/approve`, `GET /api/v1/journey-templates` (`ADM`/`OPS`/`HIS` read), and `POST/PATCH /api/v1/journey-templates` (`ADM`/`OPS` only) in `backend/src/routes/ritual.routes.ts` and register them in `backend/src/server.ts`
- [X] T014 [US1] Build accessible `RitualGuidancePanel` displaying current stage, permitted next steps, `draft_synthetic` verification badge, explicit *Completed* / *Not Completed* / *Not Sure* buttons, bounded last-step reversal button (`Q1`), simple Arabic conflict warning, and guide-referral prompt in `frontend/src/components/RitualGuidancePanel.tsx`

### Tests for User Story 1

- [X] T015 [P] [US1] Write safety unit tests covering Umrah, Hajj Tamattu, Hajj Qiran, Hajj Ifrad, variations, and elderly/assisted exceptions (`SC-002`), proving **0** GPS/dwell/sensor auto-completions (`SC-003`), verifying exceptions never auto-apply, and testing `Q1` reversal window/dependency blocking/immutable original event preservation in `packages/watch-core/tests/ritual-engine.test.ts`
- [X] T016 [P] [US1] Write Fastify `inject` integration tests verifying `draft_synthetic` promotion rejection (`409 CONFLICT_APPROVAL_GATE`), required scholarly metadata enforcement, visible `draft_synthetic` labeling, `ADM`/`OPS`-only template writes, and immutable audit logging (`SC-004`) in `backend/tests/ritual-approval-gate.test.ts`

**Checkpoint**: User Story 1 (`MVP`) is complete and independently testable.

---

## Phase 4: User Story 2 — Offline Arabic Audio Guidance, Six Quick Controls & Bounded Assistant (Priority: P1)

**Goal**: Deliver the category-specific 4-tier offline Arabic audio contract, six quick contextual controls, fail-closed bounded closed-domain Arabic assistant (`Readonly<LocalRitualState>`), graceful deterministic fallback, reproducible `40 / 20 / 15` Arabic benchmark (`SC-005`), and explicitly disclaimed simulated voice-input testing (`FR-009`–`FR-014`).

**Independent Test**: Invoke `resolveOfflineAudioCue()` across all 4 asset categories verifying neutral UI tones/prompts play without scholarly approval, `synthetic_test_placeholder` is blocked in `pilgrimage_guidance`, and unapproved `scholarly_approved_religious` is blocked under Gate 1; run the `40 / 20 / 15` benchmark confirming `>= 90%` accuracy, `<= 5%` false referral, `100%` ruling/mutation refusal (`SC-005`); disable assistant confirming 100% deterministic fallback (`SC-006`).

### Implementation for User Story 2

- [X] T017 [P] [US2] Implement `audio-guidance.ts` enforcing the **category-specific** discriminated playback guard (`neutral_ui_tone` & `neutral_ui_prompt` allowed without scholarly approval and `isReligiousContent: false`; `synthetic_test_placeholder` allowed only in `simulation_test` and blocked in `pilgrimage_guidance` with `synthetic_placeholder_not_pilgrimage_guidance`; `scholarly_approved_religious` blocked with `unapproved_religious_audio_gate1` unless `approvalStatus === 'scholarly_approved'`), six quick contextual keys (`where_am_i`, `next_step`, `repeat_instructions`, `completed_step`, `not_sure`, `need_help`), and discrete validated number/distance fragments (`FR-012`, `FR-013`) in `packages/watch-core/src/audio-guidance.ts`
- [X] T018 [P] [US2] Implement `bounded-assistant.ts` accepting strictly `Readonly<LocalRitualState>` (structurally incapable of mutating ritual state) with Stage 1 Safety Firewall (100% refusal on religious-ruling & state-mutation prompts), Stage 2 closed-domain Arabic normalization & approved-template retrieval, and Stage 3 graceful deterministic fallback when disabled (`FR-009`–`FR-011`) in `packages/watch-core/src/bounded-assistant.ts`
- [X] T019 [US2] Author extensible initial deterministic `draft_synthetic` Arabic benchmark dataset (`N_supported = 40`, `N_ruling = 20`, `N_mutation = 15` with meaningful Arabic phrasing variations across all 4 pathways) and reproducible metric evaluator returning exact numerators/denominators plus explicit non-statistical/non-ASR/non-production disclaimers (`Q3` Option A, `SC-005`; depends on `T018`) in `packages/watch-core/src/assistant-benchmark.ts`
- [X] T020 [US2] Add `OPS`/`ADM`-only `POST /api/v1/simulation/assistant/evaluate` endpoint invoking `assistant-benchmark.ts` and returning reproducible `SC-005` results and disclaimers in `backend/src/routes/simulation.routes.ts`
- [X] T021 [US2] Integrate `RitualGuidancePanel`, the six large quick contextual buttons, local neutral UI audio chimes/prompts, distinct haptic indicators, assistant enable/disable fallback toggle, and explicitly disclaimed controlled voice-input simulation drawer (*"SIMULATED INPUT — NOT VALIDATED ARABIC ASR"*) into `frontend/src/pages/VirtualWatchPage.tsx` (`FR-009`–`FR-014`)

### Tests for User Story 2

- [X] T022 [P] [US2] Write explicit **4-category audio safety unit tests** covering: (1) `neutral_ui_tone` allowed without scholarly approval, (2) `neutral_ui_prompt` allowed without scholarly approval and never classified as religious content, (3) `synthetic_test_placeholder` allowed in `simulation_test` with fixture badge and **blocked** in `pilgrimage_guidance`, and (4) `scholarly_approved_religious` **blocked** whenever `approvalStatus !== 'scholarly_approved'` and allowed ONLY when explicitly `scholarly_approved` in `packages/watch-core/tests/audio-guidance.test.ts`
- [X] T023 [P] [US2] Write bounded assistant safety & benchmark unit tests verifying **0** ritual-state mutations, **100%** refusal on religious-ruling and state-mutation prompts, `>= 90%` supported intent accuracy, `<= 5%` false referral rate on `40 / 20 / 15` (`SC-005`), and full deterministic fallback when disabled (`SC-006`) in `packages/watch-core/tests/bounded-assistant.test.ts`
- [X] T024 [P] [US2] Write Fastify `inject` test for `POST /api/v1/simulation/assistant/evaluate` verifying `OPS`/`ADM` RBAC (`403` for other roles), exact numerator/denominator JSON shape, and mandatory non-ASR/non-production disclaimer in `backend/tests/assistant-benchmark-api.test.ts`

**Checkpoint**: User Stories 1 and 2 work independently with full ritual, assistant, and 4-category audio safety verification.

---

## Phase 5: User Story 3 — Dual-Mode Offline Watch Map (Priority: P1)

**Goal**: Add on-demand dual-mode offline watch mapping inside `/watch` keeping the simple primary pilgrim UI as default, deactivating simulated rendering/continuous positioning when closed or idle, reusing Feature 001's `/api/v1/map/*` Range-206 infrastructure, and clearly distinguishing web simulation from unvalidated physical watch hardware performance (`FR-015`–`FR-018`, `SC-007`).

**Independent Test**: Open `/watch` with external internet aborted; confirm simple primary UI loads with map inactive, toggle On-Demand Map ON verifying local offline display or Gate 2 unverified-dataset notice with 0 external requests, close/idle verifying renderer deactivation, and confirm explicit simulation-vs-hardware notice is rendered.

### Implementation for User Story 3

- [X] T025 [US3] Implement `DualModeMapState` transitions (`'primary'` ↔ `'on_demand_map'`, idle auto-deactivation pausing simulated continuous GNSS/map rendering; runtime map operating mode is explicitly distinct from the pilgrim visual accessibility preference `pilgrim_journeys.pref_default_visual_mode` (`'simple_primary' | 'high_contrast'` in `data-model.md`)) in `packages/watch-core/src/ritual-types.ts` and `packages/watch-core/src/state-machine.ts` (`FR-015`, `FR-017`)
- [X] T026 [US3] Add On-Demand Map toggle button mounting Feature 001's `OfflineMapView` only while active, unmounting immediately on close/idle, showing Gate 2 missing-dataset banner when `makkah.pmtiles` is absent, and displaying the explicit software-simulation vs. physical-hardware disclaimer in `frontend/src/pages/VirtualWatchPage.tsx` (`FR-015`–`FR-018`)

### Tests for User Story 3

- [X] T027 [P] [US3] Write unit tests covering `DualModeMapState` default simple-primary mode, on-demand activation, and idle auto-deactivation in `packages/watch-core/tests/dual-mode-map.test.ts`
- [X] T028 [P] [US3] Write Playwright offline watch test confirming **0** external network requests, simple primary default, on-demand map toggle/unmount, six quick controls, and explicit non-ASR / simulation-only banners (`SC-007`) in `frontend/e2e/feature002-watch.spec.ts`

**Checkpoint**: User Stories 1–3 complete the independent offline watch experience.

---

## Phase 6: User Story 4 — Hotel Journey Provisioning, `cap_journey_operations` & Exclusive `HOS` Allowlist (Priority: P1)

**Goal**: Implement `Hotel Provisioning Channel` checkout template selection (`HIS`), sixth independent per-hotel capability flag `cap_journey_operations` (`DEFAULT 0`, never granted to `HIS`), exclusive 4-item `HOS` active-journey allowlist, strict `HOS` denylist, and exhaustive `6 roles × 6 flags` RBAC verification (`FR-019`–`FR-025`, `SC-009`).

**Independent Test**: Verify existing hotels have `cap_journey_operations = 0`; confirm `HIS` provisions an approved template + non-religious preferences while blocked from religious editing and all ritual/monitoring/SOS views; confirm `HOS` with `cap_journey_operations = 1` passes all 4 allowlist actions and is denied on 100% of denylist actions (including cross-hotel, `Keep-the-Watch`, ritual type, rules, completion state, detailed history, tracks, and medical data).

### Implementation for User Story 4

- [X] T029 [P] [US4] Implement `provisioning.repository.ts` and `journey.repository.ts` enforcing `hotel_stays.hotel_view_active = 1` hotel scoping and `LEFT JOIN` for `OPS`/`GS` citing `data-model.md` (`provisioning_jobs.channel_mode`, `provisioning_jobs.status`, `pilgrim_journeys.pathway_type`, `pilgrim_journeys.hotel_view_active`) in `backend/src/repositories/provisioning.repository.ts` and `backend/src/repositories/journey.repository.ts`
- [X] T030 [US4] Implement `provisioning.service.ts` handling `HIS` own-hotel checkout template selection, permitted non-religious preferences (`pref_locale`, `pref_volume_pct`, and `pref_default_visual_mode` — `'simple_primary' | 'high_contrast'` visual accessibility preference, which does not override runtime `DualModeMapState` `'primary' | 'on_demand_map'`), separate `provisioning_jobs` tracking (`queued → transferring → verified → applied`), and audit logging (rejecting custom religious rules/sequences) in `backend/src/services/provisioning.service.ts`
- [X] T031 [US4] Implement `journey.service.ts` enforcing `cap_journey_operations = 1` + active `hotel_stays` for `HOS`, the **exclusive 4-item allowlist** (`assigned_route_id`, `assigned_assembly_point_id` within pilgrim's group, non-religious preferences including `pref_default_visual_mode` `'simple_primary' | 'high_contrast'` visual accessibility preference distinct from runtime `DualModeMapState` `'primary' | 'on_demand_map'`, and `operational_sync`), and the **strict denylist** (rejecting `pathway_type`, `ritual_package_id`, rules, completion state, `Keep-the-Watch` devices with `403` + audit log) in `backend/src/services/journey.service.ts`
- [X] T032 [US4] Implement `provisioning.routes.ts` (`POST /watches/:id/provision-journey`, `GET /watches/:id/provisioning-jobs`), `journey.routes.ts` (`GET /journeys`, `PATCH /journeys/:id/operational`), extend `PATCH /api/v1/hotels/:id/capabilities` with optional `cap_journey_operations` in `backend/src/routes/hotel.routes.ts`, and register new routes in `backend/src/server.ts`
- [X] T033 [P] [US4] Build `JourneyProvisioningPanel` for `HIS` (approved template picker showing `draft_synthetic` badge, non-religious preferences, provisioning job manifest status — zero ritual progress/monitoring/SOS) in `frontend/src/components/JourneyProvisioningPanel.tsx`
- [X] T034 [US4] Integrate `JourneyProvisioningPanel` (`HIS`) and flag-gated `HOS` active-journey allowlist controls into `frontend/src/pages/HotelDashboard.tsx`, plus `ADM`/`OPS` ritual package & journey template catalog tab and the Assistant Benchmark evaluation action (triggering `POST /api/v1/simulation/assistant/evaluate` and displaying reproducible `40 / 20 / 15` metric numerators/denominators per `SC-005` with mandatory non-statistical, non-ASR, and non-production disclaimers) into `frontend/src/pages/MinistryDashboard.tsx` (depends on `T020`, `T032`, `T033`)

### Tests for User Story 4

- [X] T035 [P] [US4] Write exhaustive **`6 roles × 6 capability flags`** RBAC & isolation test suite verifying `cap_journey_operations = 0` default on existing hotels, `HIS` denied religious edits and ritual/monitoring/SOS access, `HOS` allowlist pass & 100% denylist `403`, cross-hotel isolation, medical/track isolation (`D-037`, `D-038`), and zero 7th role (`D-040`, `SC-009`) in `backend/tests/feature002-rbac-journey.test.ts`

**Checkpoint**: All four P1 user stories (`US1`–`US4`) are complete and independently verified.

---

## Phase 7: User Story 5 — Dual-Channel Connectivity, Local-First Privacy & Mandatory Handoff Lifecycle (Priority: P2)

**Goal**: Implement the transport-agnostic `Field IoT Channel`, `journey_alerts` (`guide_referral` single `10 min` escalation per `Q2` Option C; `ritual_sequence_conflict` manual-only), `journey_alert_dispositions`, Mandatory Handoff / Soft-Gate (`409 CONFLICT_HANDOFF_REQUIRED`) on Watch Return while preserving strict `SOS`/`off-route` hard blocks, extended Return & Subsequent Transfer full wipe, and `Keep-the-Watch` immediate hotel hide with intact `GS`/`OPS` alert access (`FR-026`–`FR-034`, `SC-008`, `SC-010`).

**Independent Test**: Simulate dual-channel blackout + queued Field IoT retry dedupe with 0 raw voice/direct PII on wire (`SC-008`); confirm `guide_referral` escalates once at `10 min` and `ritual_sequence_conflict` never auto-escalates; block Watch Return without disposition (`409 CONFLICT_HANDOFF_REQUIRED`); record disposition and execute full Return Wipe; verify `SOS`/`off-route` stay hard-blocked (`409 CONFLICT_OPEN_ALERT`); verify `Keep-the-Watch` hides unresolved alerts from hotels immediately while `GS`/`OPS` keep access (`SC-010`).

### Implementation for User Story 5

- [X] T036 [P] [US5] Implement `field-iot.repository.ts` (`UNIQUE(watch_id, client_event_id)`) and `journey-alert.repository.ts` (separate `journey_alerts`, `journey_alert_events`, `journey_alert_dispositions` leaving Feature 001 `alerts` untouched) citing `data-model.md` (`field_iot_events.client_event_id`, `field_iot_events.event_type`, `journey_alerts.hotel_view_active`, `journey_alert_dispositions.disposition`) in `backend/src/repositories/field-iot.repository.ts` and `backend/src/repositories/journey-alert.repository.ts`
- [X] T037 [US5] Implement `field-iot.service.ts` enforcing `state_epoch` wipe protection, retry deduplication, strict rejection of direct PII or raw voice payloads (`400 VALIDATION_ERROR`), pseudonymous-on-wire labeling, and creating `journey_alerts` for `guide_referral` / `ritual_sequence_conflict` (`FR-026`–`FR-029`) in `backend/src/services/field-iot.service.ts`
- [X] T038 [US5] Implement `journey-alert.service.ts` and extend `backend/src/services/timer.service.ts` with `Q2` Option C escalation (`guide_referral` single auto-escalation to `OPS` after `guide_referral_escalation_minutes` default `10 min`, zero 2-min repeat re-flagging; `ritual_sequence_conflict` manual/handoff only) plus explicit audited disposition recording (`FR-030`, `FR-032`) in `backend/src/services/journey-alert.service.ts`
- [X] T039 [US5] Extend `backend/src/services/lifecycle.service.ts` and `backend/src/services/pdpl.service.ts` to enforce `409 CONFLICT_HANDOFF_REQUIRED` on Watch Return when open `journey_alerts` lack a disposition (preserving unchanged `409 CONFLICT_OPEN_ALERT` hard-block for open `sos`/`off_route`), execute full journey/ritual/assistant/personal data wipe via `wipeWatchDataV2` on `complete-reset` & `simulate-subsequent-transfer-wipe`, immediately set `hotel_view_active = 0` on `pilgrim_journeys` and `journey_alerts` on Return & `Keep-the-Watch` (keeping unresolved alerts intact for `GS`/`OPS`), and anonymize `pilgrim_journeys` under `D-033` + `D-050` (`FR-031`–`FR-034`)
- [X] T040 [US5] Implement `field-iot.routes.ts` (`POST /api/v1/field-iot/uplink` via HTTP-only session cookie, zero frontend secrets) and `journey-alert.routes.ts` (`GET /api/v1/journey-alerts`, `POST /api/v1/journey-alerts/:id/acknowledge`, `/escalate`, `/disposition`) and register them in `backend/src/server.ts`
- [X] T041 [P] [US5] Build `JourneyAlertQueue` and `HandoffDispositionModal` (requiring explicit *Resolved with assistance* / *Handed over* / *Unresolved and formally escalated* + note before Watch Return) and wire them into `frontend/src/pages/HotelDashboard.tsx` (`cap_journey_operations = 1`) and `frontend/src/pages/MinistryDashboard.tsx` (`GS`/`OPS`), and wire `Field IoT` queue & uplink delivery (`POST /api/v1/field-iot/uplink` via HTTP-only session cookie, zero raw voice/direct PII), connectivity-loss and recovery simulation toggle for queued packet delivery/deduplication, and `409 CONFLICT_STALE_EPOCH` wipe-reconciliation handling into `frontend/src/pages/VirtualWatchPage.tsx` (depends on `T040`)

### Tests for User Story 5

- [X] T042 [P] [US5] Write integration safety tests covering `Hotel Provisioning` vs. `Field IoT` separation, retry dedupe, zero raw voice/direct PII on wire (`SC-008`), `Q2` single `10 min` `guide_referral` escalation vs. manual-only `ritual_sequence_conflict`, `409 CONFLICT_HANDOFF_REQUIRED` soft-gate vs. unchanged `409 CONFLICT_OPEN_ALERT` hard-block, full Return & Subsequent Transfer wipe of journey/ritual/assistant data, and `Keep-the-Watch` immediate hotel hide with intact `GS`/`OPS` alert access (`SC-010`) (depends on `T040`) in `backend/tests/feature002-dual-channel-handoff.test.ts`

**Checkpoint**: User Story 5 dual-channel privacy and mandatory handoff lifecycle are complete and verified.

---

## Phase 8: User Story 6 — Hardware Feasibility Verification & External Readiness Honesty (Priority: P2)

**Goal**: Automatically verify completeness of the hardware-neutral feasibility deliverable (`research.md` §`R-16`) and ensure UI/reporting explicitly separate **Technical Completion (Software Simulation)** from the 5 open External Readiness Gates (`FR-035`, `FR-036`, `SC-011`, `SC-012`).

**Independent Test**: Run `feature002-readiness-honesty.test.ts` verifying both candidate wearable architectures and all 11 engineering budgets are documented with hardware/radio left open and all 5 external gates marked `OPEN / UNVERIFIED`; verify `ExternalGatesBanner` displays in `/ministry`.

### Implementation & Verification for User Story 6

- [X] T043 [P] [US6] Write automated documentation-integrity test verifying `specs/002-ai-ritual-companion/research.md` (§`R-16`) compares dual-processor and single-processor wearable architectures across all 11 engineering budget dimensions keeping hardware/radio open, and verifying all 5 gates in `data/PRE-DEMO-GATES.md` remain explicitly `OPEN / UNVERIFIED` (`SC-011`, `SC-012`) in `backend/tests/feature002-readiness-honesty.test.ts`
- [X] T044 [US6] Build read-only `ExternalGatesBanner` summarizing Gates 1–5 (`OPEN / UNVERIFIED`) and distinguishing **Technical Completion (Software Simulation)** from production, scholarly, legal, hardware, and CST readiness in `frontend/src/components/ExternalGatesBanner.tsx` and display it in `frontend/src/pages/MinistryDashboard.tsx` (`FR-018`, `FR-036`, `SC-012`)

**Checkpoint**: All six user stories (`US1`–`US6`) are implemented and independently verified.

---

## Phase 9: Polish, Full Regression & Cross-Cutting Verification

**Purpose**: End-to-end browser verification, full Feature 001 + Feature 002 regression suite, single-process local startup probe, and honest readiness sign-off recording.

- [X] T045 Write offline Playwright E2E test suite covering Arabic RTL switching, `HIS` checkout template provisioning, `HOS` `cap_journey_operations` allowlist/denylist UI, Mandatory Handoff disposition modal, dual-mode offline watch map toggle/unmount, six quick controls, and **0** external network requests (`SC-007`, `SC-009`, `SC-010`) in `frontend/e2e/feature002-e2e.spec.ts`, and add a dedicated Feature 002 E2E script (`test:e2e:002`: `playwright test e2e/feature002-watch.spec.ts e2e/feature002-e2e.spec.ts`) in `frontend/package.json` and root `package.json` (preserving Feature 001's `test:e2e` for `e2e/phase1.spec.ts` and keeping `test:e2e:map-gate` for `e2e/map-gate.spec.ts` separate under Gate 2)
- [X] T046 Run full typecheck, production build, and complete Feature 001 + Feature 002 test suites (`npm run typecheck && npm run build && npm test`) plus explicit managed-server Playwright E2E runs for both Feature 001 (`npm run test:e2e`) and Feature 002 (`npm run test:e2e:002`) so Feature 002 E2E tests are never silently skipped (keep `test:e2e:map-gate` separate under Gate 2; `SC-001`–`SC-012`)
- [X] T047 Verify single-process local production server (`node backend/dist/index.js`) serves Feature 001 + Feature 002 SPA, APIs, SSE, and `/api/v1/map/*` with zero external services (`D-016`, `D-041`)
- [X] T048 Record Feature 002 **Technical Completion (Software Simulation)** evidence in the implementation verification report against the criteria in `specs/002-ai-ritual-companion/quickstart.md` (keeping `quickstart.md` unchanged as a planning/reference document) while explicitly keeping External Production Approval Gates 1–5 **OPEN / UNVERIFIED** (`D-051`, `SC-012`)

---

## Requirement & Success Criteria Coverage Matrix (`FR-001`–`FR-036` & `SC-001`–`SC-012`)

| Spec Range | Covered By Task IDs | Spec Range | Covered By Task IDs |
|---|---|---|---|
| `FR-001`–`FR-004` | `T005`, `T008`, `T011`, `T014`, `T015` | `FR-025` | `T012`, `T030`, `T031`, `T035`, `T038` |
| `FR-005` (`Q1`) | `T004`, `T009`, `T011`, `T014`, `T015` | `FR-026`–`FR-027` | `T004`, `T029`, `T030`, `T036`, `T037`, `T041`, `T042` |
| `FR-006`–`FR-008` | `T004`, `T011`, `T012`, `T013`, `T015`, `T016` | `FR-028`–`FR-029` | `T036`, `T037`, `T040`, `T041`, `T042` |
| `FR-009`–`FR-011` | `T018`, `T020`, `T021`, `T023`, `T034` | `FR-030` (`Q2`) | `T004`, `T009`, `T038`, `T042` |
| `FR-012`–`FR-014` | `T017`, `T021`, `T022` | `FR-031`–`FR-034` | `T006`, `T038`, `T039`, `T040`, `T041`, `T042`, `T045` |
| `FR-015`–`FR-018` | `T025`, `T026`, `T027`, `T028`, `T044` | `FR-035`–`FR-036` | `T043`, `T044`, `T048` |
| `FR-019`–`FR-024` | `T004`, `T007`, `T029`–`T035`, `T045` | `SC-001`–`SC-012` | `T001`, `T010`, `T015`, `T016`, `T022`–`T024`, `T028`, `T035`, `T042`, `T043`, `T045`–`T048` |

---

## External Production Approval Gates (Explicitly Separate from Software Tasks)

Passing `T001`–`T048` achieves **Technical Completion (Software Simulation)** only. None of the software tasks above close the five external gates in [data/PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md):
1. **Gate 1 — Qualified Scholarly Approval** (religious rules, exceptions, assistant response templates, and Arabic audio scripts/recordings)
2. **Gate 2 — Verified Offline Makkah & Holy Sites Map** (source, licensing, coverage, `T071` in Feature 001, and physical watch rendering)
3. **Gate 3 — Formal Saudi PDPL Legal Review** (data-controller split, ritual/journey classification, consent, and retention triggers)
4. **Gate 4 — Hardware Laboratory & Field Validation** (dual- vs. single-processor measurements, thermal, battery, crowd audio, GNSS/indoor, experimental ASR)
5. **Gate 5 — Saudi Communications & Regulatory Approvals** (including **CST** for selected `Field IoT Channel` radio technology)

---

## Dependencies & Execution Order

- **Phase 1 (`T001`–`T003`):** Starts immediately; locks Feature 001 baseline.
- **Phase 2 (`T004`–`T010`):** Depends on Phase 1 — **blocks all user stories (`US1`–`US6`)**.
- **Phase 3 (`US1`, P1 🎯 MVP, `T011`–`T016`):** Depends on Phase 2.
- **Phase 4 (`US2`, P1, `T017`–`T024`):** Depends on Phase 2 (integrates `RitualGuidancePanel` from `US1` into `VirtualWatchPage.tsx` in `T021`).
- **Phase 5 (`US3`, P1, `T025`–`T028`):** Depends on Phase 2 (and `T021` for `VirtualWatchPage.tsx` integration).
- **Phase 6 (`US4`, P1, `T029`–`T035`):** Depends on Phase 2 and `US1` (`ritual.repository.ts` / `journey_templates`).
- **Phase 7 (`US5`, P2, `T036`–`T042`):** Depends on Phase 2 and `US4` (`pilgrim_journeys` / `provisioning_jobs` separation).
- **Phase 8 (`US6`, P2, `T043`–`T044`):** Depends on Phase 2.
- **Phase 9 (`T045`–`T048`):** Depends on all user stories (`US1`–`US6`).

### Parallel Opportunities
- Setup: `T002` and `T003` can run in parallel.
- Foundational: `T005` and `T007` can run in parallel after `T004`; then `T006` and `T008` can run in parallel after `T005`.
- Within `US1`: `T015` and `T016` in parallel; `T012` parallel with `T011`.
- Within `US2`: `T017` and `T018` in parallel, then `T019` strictly after `T018`; `T022`, `T023`, and `T024` in parallel.
- Within `US4`: `T033` can run in parallel with backend `T029`–`T032`; `T035` can run in parallel with `T034` after `T032` and `T033` (and `T020` for `T034`).
- Within `US5`: `T036` repos together; `T041` and `T042` in parallel after `T040`.

### Implementation Strategy (MVP First)
1. Complete **Phase 1 + Phase 2** (locks Feature 001 green baseline + additive schema/contracts).
2. Complete **Phase 3 (`US1`)** as the minimal viable deterministic Hajj/Umrah companion slice.
3. Layer **`US2` → `US3` → `US4` → `US5` → `US6`**, running `npm test` at every phase checkpoint to guarantee zero Feature 001 regressions.
4. Close with **Phase 9** full verification while preserving External Gates 1–5 open.
