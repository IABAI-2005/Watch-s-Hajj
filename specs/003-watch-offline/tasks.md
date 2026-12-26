# Tasks: 003-watch-offline

**Branch**: `003-watch-offline`
**Synchronized**: 2026-12-26 (Aligned with ratified `D-053`–`D-056`, Constitution `v2.1.0`, clarified `spec.md`, `data-model.md`, `contracts/`)
**Status**: All three phases (`T1.1`–`T1.8`, `T2.1`–`T2.9`, `T3.1`–`T3.9`) implemented and verified against isolated SQLite databases (`141/141` unit/API + `12/12` E2E = **`153/153` passed**); Git Gates approved by the user (2026-12-26) for commit/push on `003-watch-offline` and merge to `main`.

---

## Phase 0 — Governance, Baseline Verification & Remaining Blockers

- [x] Read `.specify/memory/constitution.md`, `DECISIONS.md` (`D-001`–`D-052`), `specs/001*`, `specs/002*`, `data/PRE-DEMO-GATES.md`, `PilgrimPage.tsx`, `VirtualWatchPage.tsx`, and `packages/watch-core`.
- [x] Verify all 4 known gaps in the actual codebase (`queueRef` in memory; server overwrites `simTimestampMs`; no voice/route guidance on `/p/<code>`; `waypoint_routes` lacks `hotel_id` and is `system_admin`-only).
- [x] Run baseline `npm ci` (exit `0`), `npm run build` (exit `0`), `npm run typecheck` (exit `0`), `npm test` (exit `0`: `34/34` watch-core + `45/45` backend = `79/79` passing).
- [x] Perform read-only audit of the 4 Antigravity-created draft files (`registerServiceWorker.ts`, `watch-indexeddb.ts`, `timestamp.ts`, `decision-engine.ts`).
- [x] Execute `/speckit-specify` (34 FRs, 14 SCs, `16/16` checklist) and `/speckit-clarify` (`2026-12-26` session: 5 clarifications integrated).
- [x] **Governance Ratified (2026-12-26)**: `D-053`–`D-056` appended to `DECISIONS.md`, Constitution upgraded to `v2.1.0`, approved non-destructive `field_iot_events` rebuild recorded, `docs/glossary.md` & `data/PRE-DEMO-GATES.md` updated (all 5 gates remain **OPEN**).
- [x] Execute `/speckit-plan` (`research.md`, `data-model.md`, `contracts/rest-api.md`, `contracts/watch-offline-protocol.md`, `plan.md`, `quickstart.md`) and close `/speckit-analyze` findings `H1`–`H6`, `M1`–`M2`.
- [x] **Antigravity Draft File Replacement (C1/C2)**: Replace in place the 4 Antigravity-created TypeScript drafts (`registerServiceWorker.ts`, `watch-indexeddb.ts`, `timestamp.ts`, `decision-engine.ts`) during `T1.1`–`T1.3` and `T2.1`, and replace/remove the broken draft `frontend/e2e/phase1-watch-offline.spec.ts` before running Playwright E2E suites.
- [x] **Isolated DB Verification**: Keep `data/demo/spw-demo.sqlite` completely untouched (do NOT run `npm run db:reset:demo` without explicit PO approval); run Feature 003 tests against isolated temporary SQLite databases.

---

## Phase 1 — Works Offline, Keeps the Truth

### T1.1 — [DONE] Replace Service Worker & Registration (`FR-001`)
- **Files:** `frontend/public/sw.js` (new), `frontend/src/registerServiceWorker.ts` (replace in place), `frontend/src/main.tsx` (register).
- **Action:** Cache app shell and watch package; keep `/api/*` strictly **network-only**; `skipWaiting()` in `install`, `clients.claim()` in `activate`; support `CACHE_PACKAGE` and `CLEAR_CACHES`.
- **Done when:** Reloading `/p/<code>` offline boots the watch face with zero network error.

### T1.2 — [DONE] Replace IndexedDB Store & Pure Outbox Engine (`FR-002`, `FR-003`)
- **Files:** `frontend/src/lib/watch-indexeddb.ts` (replace in place), `packages/watch-core/src/outbox-engine.ts` (new), `packages/watch-core/src/index.ts`, `packages/watch-core/tests/outbox-engine.test.ts` (planned).
- **Action:** Strongly typed `watch-offline-v1` with `package`, `progress`, `track`, `outbox` (`keyPath: 'clientEventId'`), and `meta`. Fix all TS/IDB bugs (no import-time side effect). Enforce `2026-12-26` retention policy: **never** evict discrete safety/operational outbox events before ack or `D-050` handover; retain `≥ 24 h` routine track points and prune oldest routine points first under storage pressure with honest warning. Implement verified `wipeWatchDatabase()`. Extract pure outbox/FIFO/dedup/backoff/wipe-state logic into `packages/watch-core/src/outbox-engine.ts` for deterministic unit testing with an in-memory `StorageAdapter` stub.
- **Done when:** Planned `npm --workspace=packages/watch-core run test` (`outbox-engine.test.ts`) passes FIFO order, dedup, retention, and honest wipe checks, and real-browser `IndexedDB` persistence/wipe passes in planned `npm run test:e2e:003`.

### T1.3 — [DONE] Replace Timestamp Helpers, Add DB Timestamp Columns & Rebuild `field_iot_events` (`FR-004`, `FR-005`, `D-055`)
- **Files:** `frontend/src/lib/timestamp.ts` (replace in place), `frontend/tests/timestamp.test.ts` (planned, outside `frontend/src`), `backend/src/db/schema-v3.sql` (new), `backend/src/db/client.ts` (`applySchemaV3`), `backend/package.json` (copy `schema-v3.sql` in `build` script), `packages/watch-core/src/types.ts`.
- **Action:** Capture `recordedAtMs` and optional `gpsTimestampMs` (`pos.timestamp`). Per `data-model.md`, add idempotent columns on `telemetry_events.(recorded_at_ms INTEGER, gps_timestamp_ms INTEGER)` and `alerts.(device_pressed_at_ms INTEGER, is_late_sos INTEGER NOT NULL DEFAULT 0 CHECK (is_late_sos IN (0, 1)))`. Execute the PO-approved idempotent, non-destructive transactional rebuild (`BEGIN IMMEDIATE`, guarded by `sqlite_master` check) of `field_iot_events.(id, watch_id, journey_id, pilgrim_id, client_event_id, state_epoch, event_type CHECK 9 values, compact_payload_json, sim_timestamp_ms, ingested_wall_at, recorded_at_ms, gps_timestamp_ms, UNIQUE (watch_id, client_event_id))` so `T1.4` can immediately persist `recorded_at_ms` and `gps_timestamp_ms` with zero data loss.
- **Done when:** Existing Feature 001/002 databases upgrade idempotently with zero data loss, `dist/db/schema-v3.sql` is copied on build, and planned `frontend/tests/timestamp.test.ts` passes.

### T1.4 — [DONE] Preserve Device Timestamps, Late-SOS Flagging & Ack Metadata (`FR-004`, `FR-005`, `FR-007`)
- **Files:** `backend/src/routes/telemetry.routes.ts`, `backend/src/repositories/telemetry.repository.ts`, `backend/src/services/command.service.ts`, `backend/src/services/alert.service.ts`, `backend/src/routes/field-iot.routes.ts`, `backend/src/repositories/field-iot.repository.ts`, `backend/src/services/field-iot.service.ts`.
- **Action:** Never overwrite device `recordedAtMs` / `gpsTimestampMs`. Flag any SOS with `queuedOffline === true || (Date.now() - recordedAtMs) > 60_000` (using **server wall clock `Date.now()`** vs. device wall clock `recordedAtMs`, never simulated clock) as `alerts.is_late_sos = 1`, `alerts.device_pressed_at_ms = recordedAtMs`. Keep alert escalation timers strictly separate on server simulation clock receipt (`opened_sim_ms`). Return `receivedAtMs` & `ackId` in `UplinkResponse`.
- **Done when:** API tests prove zero overwrite, `> 60 s` wall-clock / offline late-SOS flagging, and simulation-clock receipt-based escalation.

### T1.5 — [DONE] Outbox Replay, Duty-Cycle Sync & Ack-Before-Delivered (`FR-003`, `FR-006`, `FR-007`)
- **Files:** `frontend/src/watch/outbox-sync.ts` (new), `frontend/tests/outbox-sync.test.ts` (planned, outside `frontend/src`), `frontend/vitest.config.ts` (new), `frontend/package.json` (add planned `"test": "vitest run --config vitest.config.ts"` reusing hoisted `vitest ^3.1.0`), `package.json` (wire frontend test into root `npm test`), `frontend/src/pages/PilgrimPage.tsx`.
- **Action:** Record GPS locally every `10 s` (never upload every 10 s fix). Uplink strictly at duty cycle (`5 min` normal, `30 s` SOS, `60 min` standby) and immediately on discrete events. FIFO replay with `5 s → 60 s` backoff while page is open, idempotent by `clientEventId`. Mark `"تم التسليم"` only after HTTP 200 ack.
- **Done when:** Planned `npm --workspace=frontend run test` (`frontend/tests/outbox-sync.test.ts`) and `packages/watch-core` `outbox-engine.test.ts` prove duty-cycle throttling, FIFO backoff, dedup, and ack-before-delivered without polluting `frontend` `tsc --noEmit`.

### T1.6 — [DONE] Stay-Duration Revocable Watch Session & Offline Survival (`FR-009` / `D-054`)
- **Files:** `backend/src/auth/jwt.ts`, `backend/src/services/watch-access.service.ts`, `backend/src/routes/pilgrim-access.routes.ts`, `frontend/src/pages/PilgrimPage.tsx`.
- **Action:** Sliding `24 h` cookie refresh on `GET /api/v1/pilgrim/me` while `hotel_stays.status = 'active'` (`12 h` renewable for `kept`). Add `POST /api/v1/watches/:id/access-code/revoke`. Remove `queueRef.current = []` on `401`/`403` so unsent events are never silently discarded.
- **Done when:** Revocation works immediately on stay end/explicit revoke/regeneration while offline outbox items stay preserved.

### T1.7 — [DONE] Hardened SOS UX (`FR-008`)
- **Files:** `frontend/src/pages/PilgrimPage.tsx`, `frontend/src/i18n/{ar,en}.json` *(no dependency on `WatchFace.tsx`, which is created in Phase 2 `T2.4`)*.
- **Action:** 3 s hold, no confirmation, no pilgrim cancel, visible alarm + tone + vibration, `"محفوظة ولم تصل بعد"` + instruction to seek nearby staff until ack, repeat presses join open incident (`D-030`).
- **Done when:** Offline SOS shows unacknowledged warning until server ack, then delivered with original `recordedAtMs`.

### T1.8 — [DONE] Phase 1 Tests (Unit + API + Playwright)
- **Files:** `packages/watch-core/tests/outbox-engine.test.ts`, `frontend/tests/timestamp.test.ts`, `frontend/tests/outbox-sync.test.ts`, `backend/tests/watch-timestamps-sos.test.ts`, `backend/tests/watch-session-stay.test.ts`, `frontend/e2e/phase1-watch-offline.spec.ts` (Phase 1 cases), wired to `npm test` and `npm run test:e2e:003`.
- **Done when:** Phase 1 unit, API, and Playwright tests + Feature 001/002 regression tests pass.

- [x] **Phase 1 Git Gate:** Approved by the user (2026-12-26); committed/pushed on `003-watch-offline` (no force-push, no history rewrite). Do not start Phase 2 until Phase 1 tests pass. (Phase 1 passed.)

---

## Phase 2 — Watch Face, Voice, Guidance & Decision Engine

### T2.1 — [DONE] Replace Pure Decision Engine & Precompute Turn Points (`FR-016`–`FR-018`)
- **Files:** `packages/watch-core/src/decision-engine.ts` (replace in place), `packages/watch-core/src/index.ts`, `packages/watch-core/tests/decision-engine.test.ts` (new).
- **Action:** Pure TS composing `geometry.ts` and read-only `ritual-engine.ts` (never mutates state). Implement `(distance − accuracy) > 30 m` for `60 s`, poor accuracy → `"الموقع غير دقيق الآن"` **only** when accuracy is genuinely poor (`accuracyMeters === null || accuracyMeters > 30`, or `distance > 30 && (distance - accuracy) <= 30`; never on a good-accuracy fix on or near the route), `30 s` stale-fix flag, `> 150 m` / no-route straight-line direction mode (`2026-12-26`), `precomputeRouteTurnPoints(route)`, countdown only for staff-entered times, missing day script announcement, low-battery `≤ 20%` single warning + `60 s` sampling recommendation.
- **Done when:** Planned `npm --workspace=packages/watch-core run test` (`decision-engine.test.ts`) passes all scenarios and boundary cases (including `distance = 2 m, accuracy = ±3 m` → `warningKind: 'none'`).

### T2.2 — [DONE] Five Hardware-Neutral Adapters (`FR-023`)
- **Files:** `frontend/src/watch/adapters/{gps,audio,storage,transport,battery}.adapter.ts` (new).
- **Action:** Isolate browser APIs behind clean typed adapters per `contracts/watch-offline-protocol.md`. Simulated Makkah tracks stay clearly labelled as simulation; unknown battery stays `null` (`"غير معروف"`).
- **Done when:** `PilgrimPage.tsx` uses adapters exclusively for all five capabilities.

### T2.3 — [DONE] D-055 Preset Help Alerts, `journey_alerts` Columns & Tier 1 Routing (`FR-014`)
- **Files:** `backend/src/db/schema-v3.sql`, `backend/src/db/client.ts`, `packages/watch-core/src/ritual-types.ts`, `backend/src/repositories/journey-alert.repository.ts`, `backend/src/services/field-iot.service.ts`, `backend/src/services/journey-alert.service.ts`, `backend/src/services/alert.service.ts`, `backend/src/services/timer.service.ts`, `backend/tests/preset-help-alerts.test.ts` (new).
- **Action:** *(Rebuilds `field_iot_events` earlier in Phase 1 `T1.3`.)* Per `data-model.md`, add idempotent columns `journey_alerts.(preset_help_type TEXT CHECK (preset_help_type IS NULL OR preset_help_type IN ('pilgrim_lost', 'pilgrim_exhausted', 'pilgrim_need_help')), recorded_at_ms INTEGER, escalation_timeout_minutes INTEGER, tier1_routing_mode TEXT)` and update `journey-alert.repository.ts`. Reuse the existing Tier 1 routing eligibility logic (`D-031`/`D-035`) shared with `alert.service.ts` (and simulated dispatch logging where applicable) so `pilgrim_lost`, `pilgrim_exhausted`, and `pilgrim_need_help` route strictly to eligible hotel Tier 1 recipients with a single `5 min` escalation to `OPS` (measured from `opened_sim_ms`). `pilgrim_finished` logs only (zero alert, zero ritual completion). Keep non-preset `guide_referral` at 10-min default.
- **Done when:** `preset-help-alerts.test.ts` and Feature 002 tests pass.

### T2.4 — [DONE] Watch-Shaped Square-in-Circle RTL Face (`FR-010`, `FR-011`, `FR-013`, `FR-015`)
- **Files:** `frontend/src/components/watch/WatchFace.tsx` (new), `frontend/src/pages/PilgrimPage.tsx`.
- **Action:** Square-in-circle RTL Arabic watch face scaled to phone (English kept, simple MSA). Integrate Phase 1 SOS hold UI cleanly into `WatchFace.tsx` and **preserve `PilgrimPage.tsx`'s existing `STATIC_DEMO_MODE` fallback (`phase === 'static-demo'`)** for static GitHub Pages builds. Show time, stage, next action, countdown (only if staff entered time), battery/`"غير معروف"`, SOS, `"متصل بالبوابة"` / `"لا توجد بوابة — الرسائل محفوظة"`, `"آخر تحديث للموقع قبل N ثانية"` (`30 s` stale threshold). Tap face invokes `"أين أنا؟"` and `"ما الخطوة التالية؟"`.
- **Done when:** Layout and states pass mobile-viewport Playwright assertions, and `STATIC_DEMO_MODE` remains intact.

### T2.5 — [DONE] Day View & Explicit Confirmation (`FR-012`)
- **Files:** `frontend/src/components/watch/WatchDayView.tsx` (new).
- **Action:** Ordered day stages, current highlighted, finished kept visible, `تم` / `لم يتم` / `لست متأكداً` + `تكرار`. Never auto-complete (`D-045`).
- **Done when:** Manual confirmation persists via `ritual-engine.ts` in IndexedDB `progress`.

### T2.6 — [DONE] `"مساعدة"` Sheet with Four Spoken Icon Buttons (`FR-014`)
- **Files:** `frontend/src/components/watch/WatchHelpSheet.tsx` (new).
- **Action:** `أنا تائه` / `تعبت` / `أحتاج مساعدة` / `انتهيت` spoken via `AudioAdapter`, queued offline, ack-before-delivered.
- **Done when:** First 3 trigger Tier 1 alerts; `انتهيت` logs only.

### T2.7 — [DONE] Audio Guidance, Unlock, Wake Lock & Hidden-Page Gap (`FR-019`, `FR-020`)
- **Files:** `frontend/src/components/watch/WatchAudioPanel.tsx` (new), `frontend/src/watch/adapters/audio.adapter.ts`, `frontend/src/pages/PilgrimPage.tsx`.
- **Action:** Pre-recorded files under `frontend/public/audio/` (labelled unapproved per `D-047`), Web Speech numbers-only with Arabic voice, missing-script listing + text fallback, speak on stage change & off-route, tap unlock at handover, Wake Lock where supported, hidden-page gap disclosure.
- **Done when:** Missing scripts are honestly listed; Wake Lock & visibility gap work properly.

### T2.8 — [DONE] On-Demand Offline Map & Low Battery 20% Policy (`FR-021`, `FR-022`)
- **Files:** `frontend/src/components/watch/WatchOnDemandMap.tsx` (new), `frontend/src/watch/adapters/battery.adapter.ts`, `frontend/src/watch/outbox-sync.ts`.
- **Action:** On-demand map using `data/map/makkah.pmtiles` with visible attribution (`D-042`). At `≤ 20%` battery: warn once, slow local sampling `10 s → 60 s` (revert immediately if SOS activates or battery recovers `> 20%`), keep SOS active.
- **Done when:** Map stays unloaded until requested and shows attribution; low battery reduces sampling and warns once.

### T2.9 — [DONE] Phase 2 Tests
- **Files:** `backend/tests/preset-help-alerts.test.ts`, `frontend/tests/adapters.test.ts`, `frontend/e2e/phase2-watch-guidance.spec.ts` (wired into `npm run test:e2e:003`).
- **Done when:** Off-route `±3 m` vs `±40 m`, good-accuracy on-route fix (no poor-accuracy warning), `> 150 m` direction mode, missing audio scripts, no-time no-countdown, day view confirmation, 4 help buttons, low battery `60 s` sampling all pass.

- [x] **Phase 2 Git Gate:** Approved by the user (2026-12-26); committed/pushed on `003-watch-offline` (no force-push, no history rewrite). Do not start Phase 3 until Phase 2 tests pass. (Phase 2 passed.)

---

## Phase 3 — Hotel Routes, Package, Handover, Wipe, Isolation & Docs

### T3.1 — [DONE] Hotel Routes Schema, HOS Authoring & OPS Approval (`FR-024` / `D-053`)
- **Files:** `backend/src/db/schema-v3.sql`, `backend/src/repositories/route.repository.ts`, `backend/src/routes/group-route.routes.ts`.
- **Action:** Add `waypoint_routes.(hotel_id, activity_times_json, turn_points_json, approved_by_user_id, approved_at)`. Scope `GET /api/v1/routes` strictly for `HIS`/`HOS`. Allow `HOS` (`cap_journey_operations = 1`) own-hotel drafts (`is_approved = 0`). Add `POST /api/v1/routes/:id/approve` (`OPS`/`ADM` only) computing `turn_points_json`.
- **Done when:** Draft HOS routes stay invisible to watches and unprovisionable by `HIS` until `OPS`/`ADM` approves.

### T3.2 — [DONE] Hotel Package Builder & Compact Per-Pilgrim File (`FR-025`)
- **Files:** `backend/src/services/hotel-package.service.ts` (new), `backend/src/routes/hotel-package.routes.ts` (new), `backend/src/services/watch-access.service.ts`, `backend/src/server.ts`.
- **Action:** Per `data-model.md`, implement versioned SHA-256 `hotel_packages.(id PK, hotel_id NOT NULL REFERENCES hotels(id), version NOT NULL, checksum_sha256 NOT NULL, manifest_json NOT NULL, map_version, audio_pack_version, created_by_user_id NOT NULL REFERENCES users(id), created_at NOT NULL, is_active NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)), UNIQUE (hotel_id, version))` (approved routes + turn points, map metadata, audio manifest); expand `GET /api/v1/pilgrim/me` with `pilgrimPlan`; add `GET /api/v1/pilgrim/package`.
- **Done when:** Checksum matches payload and watches receive only approved own-hotel packages.

### T3.3 — [DONE] Hotel & Ministry Dashboard UIs (`FR-024`, `FR-025`, `FR-005`)
- **Files:** `frontend/src/pages/HotelDashboard.tsx`, `frontend/src/pages/MinistryDashboard.tsx`.
- **Action:** `HotelDashboard`: `HOS` route drawing & activity-time entry UI, package version/checksum view, preset help alerts, handover entry. `MinistryDashboard`: `OPS` route approval queue, late-SOS pressed-at vs received-at display, preset help alerts.
- **Done when:** Full HOS draft → OPS approve → HIS provision → watch receive workflow works in UI.

### T3.4 — [DONE] Staff Handover Screen & `"جاهزة"` Checklist (`FR-026`)
- **Files:** `frontend/src/pages/HandoverScreen.tsx` (new), `frontend/src/App.tsx`, `backend/src/routes/watch.routes.ts`, `backend/src/services/lifecycle.service.ts`.
- **Action:** Accessible to `HIS`, `HOS` (own hotel), `OPS`, `ADM` (readiness indicators only — zero location/SOS/ritual history exposed to `HIS`). Verify package complete, GPS permission, sound test (audio unlock), airplane-mode reload → `"جاهزة"` persisted per `data-model.md` in `watch_handovers.(id PK, watch_id NOT NULL REFERENCES watches(id), hotel_id REFERENCES hotels(id), package_id REFERENCES hotel_packages(id), package_complete NOT NULL CHECK (package_complete IN (0, 1)), gps_permission_ok NOT NULL CHECK (gps_permission_ok IN (0, 1)), sound_test_ok NOT NULL CHECK (sound_test_ok IN (0, 1)), airplane_reload_ok NOT NULL CHECK (airplane_reload_ok IN (0, 1)), status NOT NULL CHECK (status IN ('pending', 'ready')), verified_by_user_id NOT NULL REFERENCES users(id), sim_timestamp_ms NOT NULL, wall_timestamp NOT NULL)`.
- **Done when:** `"جاهزة"` requires all 4 checks and `HIS` sees readiness only.

### T3.5 — [DONE] Return Flow, Honest Wipe & Role-Scoped On-Device Track Replay (`FR-027`, `FR-029`)
- **Files:** `frontend/src/pages/HandoverScreen.tsx`, `frontend/src/components/watch/WatchStaffTrackReplay.tsx` (new), `backend/src/services/lifecycle.service.ts`, `backend/src/routes/watch.routes.ts`.
- **Action:** Flush or formally hand over unsent outbox events (`D-050`), run real IndexedDB + CacheStorage wipe, persist per `data-model.md` in `watch_device_wipes.(id PK, watch_id NOT NULL REFERENCES watches(id), hotel_id REFERENCES hotels(id), unsent_events_action NOT NULL CHECK (unsent_events_action IN ('none', 'flushed', 'handed_over')), unsent_events_count NOT NULL DEFAULT 0, indexeddb_wiped NOT NULL CHECK (indexeddb_wiped IN (0, 1)), cache_wiped NOT NULL CHECK (cache_wiped IN (0, 1)), wipe_confirmed NOT NULL CHECK (wipe_confirmed IN (0, 1)), failure_note, actor_user_id NOT NULL REFERENCES users(id), sim_timestamp_ms NOT NULL, wall_timestamp NOT NULL)`, report `"تم المسح"` **only** when deletion actually ran and succeeded. Restrict on-device track replay strictly to `OPS`, `GS` (active group), and `HOS` (own hotel, active stay, `cap_live_location = 1`), explicitly denying `HIS`; server history stays `OPS`-only (`D-038`).
- **Done when:** Honest wipe and replay RBAC pass API and Playwright tests.

### T3.6 — [DONE] Cross-Hotel Isolation Tests (`FR-028`)
- **Files:** `backend/tests/hotel-routes-isolation.test.ts`, `frontend/e2e/phase3-hotel-handover-wipe.spec.ts`.
- **Done when:** All Hotel A vs Hotel B route/package/pilgrim/alert tests return `403` and audit denials.

### T3.7 — [DONE] Runtime Zero-Public-Host Audit (`FR-031`, `FR-032`)
- **Files:** `frontend/e2e/watch-offline-network-audit.spec.ts` (new).
- **Done when:** Zero requests from `/p/<code>` leave the same-origin gateway; simulated Makkah tracks labelled clearly.

### T3.8 — [DONE] Required Documentation (`FR-034`)
- **Files:** `WATCH-MODE.md` (new), `ARCHITECTURE.md` (new), `PROGRESS.md` (update).
- **Done when:** Action matrix, "How a message leaves the device" (with range and cost for LoRa/BLE mesh **only** where a reliable, citable source exists — never invent figures or citations), explicit web limitation (no LoRa/BLE mesh in browser), gateway/store-and-forward architecture, and one-line-per-item `PROGRESS.md` are complete and honest.

### T3.9 — [DONE] Full Final Verification
- **Action:** Run `npm run build`, `npm run typecheck`, `npm test` (including `packages/watch-core` and planned `frontend` Vitest unit suites), `npm run test:e2e`, `npm run test:e2e:002`, and planned `npm run test:e2e:003` (`e2e/watch-offline.spec.ts` + `e2e/watch-offline-network-audit.spec.ts`).
- **Done when:** All suites exit `0`, and final report lists commit hashes, watch page path, commands/results, unverified items, and 3 manual checks.

- [x] **Phase 3 Git & Merge Gate:** Approved by the user (2026-12-26); all Phase 3 and regression tests pass; committed/pushed on `003-watch-offline` (no force-push, no history rewrite) and merged into `main` (which publishes GitHub Pages).
