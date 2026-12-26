# Implementation Plan: Offline-First Pilgrim Watch Experience

**Branch**: `003-watch-offline` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-watch-offline/spec.md`, root [watch-offline-cli-prompt.md](../../watch-offline-cli-prompt.md), ratified [DECISIONS.md](../../DECISIONS.md) (`D-001`–`D-056`), and formally ratified [Constitution v2.1.0](../../.specify/memory/constitution.md).

---

## Summary

Turn `/p/<code>` into the **reference software implementation of the pilgrim's watch** across all three phases:
1. **Phase 1 (Offline Reliability & Truthful Timing):** Real Service Worker shell/package cache (`/api/*` network-only), persistent IndexedDB (`watch-offline-v1`) outbox/track/progress/package, FIFO idempotent replay with `5 s → 60 s` backoff, preserved `recordedAtMs` + optional `gpsTimestampMs` without server overwrite, receipt-based escalation, late-SOS flagging (`> 60 s` / offline-queued), `10 s` local recording vs `5 m / 30 s / 60 m` duty cycle uplink, hardened 3 s SOS UX, and stay-anchored sliding `24 h` revocable watch session with zero silent outbox discard.
2. **Phase 2 (Watch Face, Guidance, Audio & Decision Engine):** Square-in-circle RTL Arabic watch face (`30 s` stale fix threshold), ordered day view with explicit pilgrim confirmation (`تم / لم يتم / لست متأكداً`), tap-face orientation queries, `"مساعدة"` with four spoken icon buttons (`D-055`: Tier 1 → OPS `5 min` single escalation for first 3; log-only for `انتهيت`), pure-TS Decision Engine in `watch-core` (`(distance − accuracy) > 30 m` for `60 s`, `> 150 m` straight-line direction mode, precomputed turn points), pre-recorded Arabic audio (`D-047` unapproved clips + numbers-only speech + missing scripts list + handover unlock + Wake Lock + hidden-page gap), on-demand offline Makkah map (`D-042`), `20%` low-battery sampling reduction (`10 s → 60 s`), and five clean adapters.
3. **Phase 3 (Hotel Routes, Packages, Handover, Wipe, Isolation & Docs):** `HOS` (`cap_journey_operations = 1`) own-hotel route drafts & activity times → `OPS` approval → `HIS` provisioning (`D-053`), versioned SHA-256 hotel package + compact per-pilgrim file, staff handover screen (`"جاهزة"`), return flush/handoff (`D-050`) + honest wipe (`"تم المسح"` only when actually executed), role-scoped on-device track replay (`OPS`/`GS`/`HOS` with `cap_live_location`, denying `HIS`; server history `OPS`-only `D-038`), cross-hotel isolation tests, zero-public-host runtime audit, and `WATCH-MODE.md` / `ARCHITECTURE.md` / `PROGRESS.md`.

---

## Technical Context

**Language/Version**: TypeScript 5.8, Node.js >= 24.0.0 (`node:sqlite` `DatabaseSync`), ES Modules
**Primary Dependencies**: Existing monorepo packages only (`fastify`, `@fastify/cookie`, `@fastify/static`, `react 19`, `vite 6`, `tailwindcss 4`, `i18next`, `lucide-react`, `maplibre-gl`, `pmtiles`). **Zero new NPM dependencies.**
**Storage**: Server SQLite (`schema.sql` + `schema-v2.sql` + additive `schema-v3.sql`, WAL, FK ON); Client `IndexedDB` (`watch-offline-v1`) + `CacheStorage` via Service Worker (`frontend/public/sw.js`)
**Testing**: Vitest (`packages/watch-core` + `backend` + planned `frontend` `"test": "vitest run --config vitest.config.ts"` with unit tests under `frontend/tests/`, outside `frontend/src` so `tsc --noEmit` is unaffected, reusing hoisted `vitest ^3.1.0`, zero new NPM packages), Playwright E2E (`frontend/e2e` including planned `npm run test:e2e:003`), runtime zero-public-host network audit. *(All Feature 003 test files and new scripts below are planned — not yet created or executed.)*
**Target Platform**: Mobile/desktop modern browsers over HTTPS or `localhost` (reference watch page `/p/<code>`), local Node.js server acting as hotel/camp gateway
**Project Type**: Full-stack TypeScript monorepo (`packages/watch-core`, `backend`, `frontend`)
**Performance Goals**: Offline reload boots cleanly with zero network; `10 s` local recording without flooding uplinks; outbox FIFO backoff `5 s → 60 s`; `≥ 24 h` routine track retention (`8,640` points) where space permits
**Constraints**: No SIM/SMS/NB-IoT/LoRa/BLE mesh in web page; zero public-host requests; transport-neutral (`D-048`); six roles unchanged; `draft_synthetic` until Gate 1 (`D-044`); rituals never auto-completed (`D-045`); preserve `PilgrimPage.tsx`'s existing `STATIC_DEMO_MODE` fallback for static GitHub Pages builds during Phase 2 refactoring; keep official `data/demo/spw-demo.sqlite` intact until PO instructs otherwise
**Scale/Scope**: Reference watch page + hotel/ministry dashboard extensions + 3 additive DB tables + 1 approved non-destructive `field_iot_events` rebuild + 5 adapters + 6 watch UI components

---

## Constitution Check

*GATE: Checked against formally ratified Constitution **v2.1.0** (`2026-12-26`).*

| Principle | Status | Verification |
|---|---|---|
| **I. Offline-First, Dual-Mode Map, Arabic Audio & Watch Reference Page (`D-042`, `D-047`, `D-048`, `D-053`–`D-056`)** | ✅ PASS | Real SW + IndexedDB, on-demand map, pre-recorded unapproved Arabic audio, transport-neutral local gateway, no SIM/SMS/LoRa/BLE mesh. |
| **II. Human-in-the-Loop SOS & Escalation Accountability** | ✅ PASS | 3 s hold, no confirmation/cancel, receipt-based escalation, `D-030` repeat-SOS dedupe, `D-055` single 5-min escalation for first 3 preset help messages. |
| **III. PDPL Privacy, Local-First & Medical/Track Isolation** | ✅ PASS | PII-free wire, `recordedAtMs` preserved, server historical tracks `OPS`-only (`D-038`), `HIS` denied location/SOS/ritual history, honest wipe on return. |
| **IV. Multi-Hotel RBAC (6 Roles) & Isolation** | ✅ PASS | No 7th role; `GET /api/v1/routes` scoped by `hotel_id` for `HIS`/`HOS`; cross-hotel isolation tests required. |
| **V. Lifecycle Integrity & Mandatory Handoff (`D-050`)** | ✅ PASS | Flush or formal handoff before wipe; `"تم المسح"` reported only when deletion actually succeeded. |
| **VI. Shared Core, Measurable Verification & Honest Readiness** | ✅ PASS | Pure-TS Decision Engine in `packages/watch-core`; Feature 001/002 tests preserved; 5 external gates stay OPEN. |
| **VII. Phased Scope, Baseline Protection & Traceability** | ✅ PASS | Builds incrementally in `specs/003-watch-offline/`; `D-001`–`D-056` synchronized; official demo DB preserved. |
| **VIII. Ritual Rules Authority & Bounded Safety** | ✅ PASS | Decision Engine composes `ritual-engine.ts` read-only; never auto-completes; never called "AI". |

*Post-Design Re-Check:* **PASS (0 violations).**

---

## Project Structure

### Documentation (this feature)

```text
specs/003-watch-offline/
├── spec.md                              # Clarified specification (US1–US6, FR-001–FR-034, SC-001–SC-014)
├── decisions-draft.md                   # Historical draft record (now ratified in DECISIONS.md)
├── plan.md                              # This file (/speckit-plan)
├── research.md                          # Phase 0 architectural decisions
├── data-model.md                        # SQLite schema-v3 + IndexedDB watch-offline-v1
├── quickstart.md                        # Planned post-implementation validation guide
├── tasks.md                             # Synchronized 3-phase task breakdown
├── checklists/
│   └── requirements.md                  # Spec quality checklist (16/16 passing)
└── contracts/
    ├── rest-api.md                      # REST API & RBAC contracts
    └── watch-offline-protocol.md        # Decision Engine, adapters, sync & SW contracts
```

### Source Code Layout (Target Changes After Approval)

```text
packages/watch-core/
├── src/
│   ├── decision-engine.ts               # Replace in place (pure TS + precomputeRouteTurnPoints)
│   ├── outbox-engine.ts                 # Planned pure TS FIFO/dedup/backoff/retention/wipe engine
│   ├── types.ts                         # Add recordedAtMs, gpsTimestampMs, TurnPoint, ActivityTimeWindow
│   ├── ritual-types.ts                  # Add 4 D-055 preset help event types
│   └── index.ts                         # Export decision-engine.ts & outbox-engine.ts
└── tests/
    ├── decision-engine.test.ts          # Planned unit tests (off-route, ±3m on-route, turn points)
    └── outbox-engine.test.ts            # Planned unit tests (FIFO, dedup, backoff, retention, wipe stub)

backend/
├── src/
│   ├── db/
│   │   ├── schema-v3.sql                # Additive tables & approved field_iot_events rebuild
│   │   └── client.ts                    # applySchemaV3()
│   ├── auth/jwt.ts                      # Sliding 24h stay cookie TTL
│   ├── repositories/{telemetry,field-iot,journey-alert,route}.repository.ts
│   ├── services/{watch-access,command,alert,field-iot,journey-alert,timer,lifecycle,hotel-package}.service.ts   # Share Tier 1 routing (D-031/D-035) across alert & journey-alert services
│   ├── routes/{pilgrim-access,telemetry,field-iot,group-route,hotel-package,watch}.routes.ts
│   └── server.ts                        # Register hotel-package routes
└── tests/
    ├── watch-timestamps-sos.test.ts     # New
    ├── watch-session-stay.test.ts       # New
    ├── preset-help-alerts.test.ts       # New
    └── hotel-routes-isolation.test.ts   # New

frontend/
├── vitest.config.ts                     # Planned Vitest config (outside src/ compilation)
├── public/
│   └── sw.js                            # Real Service Worker (new)
├── src/
│   ├── registerServiceWorker.ts         # Replace in place (registration/cache/wipe helper)
│   ├── main.tsx                         # Register SW
│   ├── App.tsx                          # Add /handover route
│   ├── lib/
│   │   ├── watch-indexeddb.ts           # Replace in place
│   │   └── timestamp.ts                 # Replace in place
│   ├── watch/
│   │   ├── outbox-sync.ts               # Duty cycle, FIFO 5s→60s backoff, ack-before-delivered
│   │   └── adapters/{gps,audio,storage,transport,battery}.adapter.ts
│   ├── components/watch/
│   │   ├── WatchFace.tsx
│   │   ├── WatchDayView.tsx
│   │   ├── WatchHelpSheet.tsx
│   │   ├── WatchAudioPanel.tsx
│   │   ├── WatchOnDemandMap.tsx
│   │   └── WatchStaffTrackReplay.tsx
│   └── pages/{PilgrimPage,HandoverScreen,HotelDashboard,MinistryDashboard}.tsx
├── tests/
│   ├── timestamp.test.ts                # Planned Vitest unit test (outside tsconfig src/)
│   └── outbox-sync.test.ts              # Planned Vitest unit test (outside tsconfig src/)
└── e2e/
    ├── watch-offline.spec.ts            # Phases 1–3 E2E (simulated Makkah tracks)
    └── watch-offline-network-audit.spec.ts
```

**Structure Decision**: Reuse the existing 3-workspace monorepo (`packages/watch-core`, `backend`, `frontend`) with strictly additive, modular additions.

---

## Implementation Order & Dependencies

1. **Pre-Implementation Note**: The 5 Antigravity-created draft files (`registerServiceWorker.ts`, `watch-indexeddb.ts`, `timestamp.ts`, `decision-engine.ts`, `phase1-watch-offline.spec.ts`) are slated for safe in-place replacement/integration during Phase 1 & Phase 2. Run Feature 003 tests against isolated temporary SQLite databases so official `data/demo/spw-demo.sqlite` remains intact.
2. **Phase 1 (`T1.1`–`T1.8`)**: `schema-v3.sql` timestamp columns + approved non-destructive `field_iot_events` rebuild (`T1.3`) → `timestamp.ts` + `watch-indexeddb.ts` + `sw.js`/`registerServiceWorker.ts` → backend timestamp preservation & late-SOS (`Date.now() - recordedAtMs > 60_000` or `queuedOffline`) & ack → `outbox-sync.ts` → `D-054` stay session + no discard on `401`/`403` → SOS UX inside `PilgrimPage.tsx` (no `WatchFace.tsx` dependency) → Phase 1 tests.
3. **Phase 2 (`T2.1`–`T2.9`)**: `decision-engine.ts` + unit tests → 5 adapters → `journey_alerts` columns + `journey-alert.repository.ts` + shared Tier 1 routing (`D-031`/`D-035`) + 5-min single escalation (`T2.3`) → `WatchFace` (preserving `STATIC_DEMO_MODE`), `WatchDayView`, `WatchHelpSheet`, `WatchAudioPanel`, `WatchOnDemandMap` + `20%` low-battery policy → Phase 2 tests.
4. **Phase 3 (`T3.1`–`T3.9`)**: `D-053` hotel routes & `OPS` approval → `hotel_packages` + per-pilgrim file → Dashboard UIs → `HandoverScreen.tsx` + honest wipe + role-scoped on-device track replay → cross-hotel isolation tests → zero-public-host runtime audit → `WATCH-MODE.md`, `ARCHITECTURE.md`, `PROGRESS.md` → full regression (`build`, `typecheck`, `npm test`, `test:e2e`, `test:e2e:002`).

## Git Phase-Gate Workflow
- Work on branch **`003-watch-offline`**.
- Use small, logical commits.
- **Never** force-push or rewrite history.
- **Never** commit or push automatically; **never push without the user's explicit approval**.
- Do not start the next phase until the current phase's tests pass.
- Ask the user explicitly before merging into `main` (which publishes GitHub Pages).

## Unit-Test Setup (Planned — Zero New NPM Dependencies)
- **`packages/watch-core`** (`npm --workspace=packages/watch-core run test`): runs `vitest run` on planned `packages/watch-core/tests/decision-engine.test.ts` and `packages/watch-core/tests/outbox-engine.test.ts` (testing FIFO ordering, `clientEventId` dedup, `5 s → 60 s` backoff, ack-before-delivered, duty-cycle throttling, zero discard on `401`/`403`, zero eviction of safety events, oldest-first routine track pruning, and honest wipe reporting via an in-memory `StorageAdapter` stub).
- **`frontend`** (planned `"test": "vitest run --config vitest.config.ts"` script in `frontend/package.json`, with dedicated `frontend/vitest.config.ts`, reusing workspace `vitest ^3.1.0`, wired into root `npm test`): runs planned `frontend/tests/timestamp.test.ts` and `frontend/tests/outbox-sync.test.ts` **outside** `frontend/src` so `tsc --noEmit` stays clean.
- **Real-browser `IndexedDB` / `Service Worker` / `CacheStorage` / wipe verification** (planned `npm run test:e2e:003` → `playwright test e2e/watch-offline.spec.ts e2e/watch-offline-network-audit.spec.ts`): verifies persistence across offline reload, actual `indexedDB.deleteDatabase('watch-offline-v1')` + `caches.delete(...)`, and zero public-host requests.

## Complexity Tracking

No constitution violations require justification. Zero new NPM dependencies.
