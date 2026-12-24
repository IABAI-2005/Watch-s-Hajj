# Implementation Plan: Phase 1 Simulation Platform — Smart Pilgrim Watch

**Branch**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from [spec.md](spec.md), ratified [constitution.md](../../.specify/memory/constitution.md) (`v1.0.0`), [DECISIONS.md](../../DECISIONS.md) (`D-001`–`D-040`), [glossary.md](../../docs/glossary.md), and [IDEA.docx](../../IDEA.docx).

## Summary

Phase 1 delivers a **self-contained, software-only simulation platform** proving Smart Pilgrim Watch's standalone offline navigation, SOS escalation, configurable multi-hotel operations, watch lifecycle data separation, Saudi PDPL privacy controls, offline Makkah & Holy Sites mapping, bilingual Arabic (RTL) / English UI, and 50-pilgrim lossless simulation — with **synthetic data only**, **no real LoRaWAN RF**, and **no live external integrations**.

The technical approach is a clean **TypeScript modular monolith** (`npm` workspaces on Node.js 24 LTS) sharing a pure, zero-I/O **`packages/watch-core`** library identically across the browser **Virtual Watch UI** and the Node.js **Scenario Simulator / backend**, backed by **Fastify 5 + SSE** and **built-in `node:sqlite` (WAL mode)** behind repository interfaces ready for future PostgreSQL/PostGIS migration, and rendering a **fully offline MapLibre GL JS + PMTiles** real geographic map of Makkah and the Holy Sites.

## Technical Context

**Language/Version**: TypeScript 5.x on **Node.js 24 LTS** (verified locally: `v24.22.0`, `npm 11.19.1`)

**Primary Dependencies**:
- *Shared Core (`packages/watch-core`):* Pure TypeScript, zero runtime dependencies
- *Backend (`backend`):* Fastify 5, `@fastify/static`, `@fastify/cookie`, built-in `node:sqlite`, built-in `node:crypto` (`scrypt`, `AES-256-GCM`, HMAC-SHA256 JWT)
- *Frontend (`frontend`):* React 19, Vite, Tailwind CSS v4 (CSS logical properties), `maplibre-gl`, `pmtiles`, bundled `@mapbox/mapbox-gl-rtl-text`, `i18next` / `react-i18next`, `lucide-react`, locally bundled Arabic/Latin fonts

**Storage**: **SQLite in WAL mode** (`node:sqlite`, local file `data/spw.sqlite`, `FOREIGN KEYS = ON`) behind repository interfaces (`backend/src/repositories/`) portable to PostgreSQL + PostGIS + TimescaleDB in future phases (`IDEA.docx` Part 3.3). Local PMTiles vector archive + style/glyphs/sprites for offline mapping.

**Testing**: **Vitest** (unit, domain, Fastify `inject` API/RBAC/isolation matrix, 50-pilgrim lossless simulation) + **Playwright** (E2E browser verification: offline map zero-network check, Arabic RTL, adaptive Hotel Dashboard across 3 synthetic hotels, accelerated clock SOS escalation).

**Target Platform**: Single-process self-contained local/demo server on Windows, macOS, or Linux (`Node.js 24+`); modern desktop browsers (Chrome/Edge/Firefox). No Docker, PostgreSQL, Redis, or cloud hosting required (`D-016`).

**Project Type**: Modular full-stack web application (`packages/watch-core` + `backend` + `frontend` monorepo).

**Performance Goals**:
- Connected SOS delivery to authorized responder dashboard: **< 1 s typical** locally (strict spec ceiling: **≤ 30 s**, `SC-002`)
- 50-pilgrim scenario tick & ingestion: **< 50 ms/tick**, **0 lost records** (`SC-005`)
- Local REST API latency: **< 150 ms p95**
- Offline map initial paint: **< 2 s** locally

**Constraints**:
- Strictly software-only simulation with synthetic data (`D-002`, `D-003`, `D-008`)
- Zero real LoRaWAN RF transmissions and zero live external integrations (`D-012`, `D-014`)
- Zero live online map tile requests or external CDN calls (`D-013`, `D-034`, `SC-008`)
- Arabic (RTL) and English localization across all UIs (`D-011`, `D-017`)
- Legal review gate before any real pilgrim data or Saudi field testing (`D-003`, `D-008`)

**Scale/Scope**: Phase 1 demo seeded with 3+ synthetic hotels (distinct capability profiles), 6 RBAC roles, synthetic groups/assembly points/approved routes across Haram/Mina/Arafat/Muzdalifah, watch pool covering return/reset & Keep-the-Watch states, and **50 concurrent simulated pilgrims**.

---

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified post-Phase 1 design against ratified [constitution.md](../../.specify/memory/constitution.md) (`v1.0.0`) and `D-001`–`D-040`.*

| Principle / Gate | Pre-Design | Post-Design | How Satisfied |
|---|---|---|---|
| **I. Offline-First Standalone Navigation & Accessible Guidance** | PASS | PASS | `packages/watch-core` simulates GNSS + pre-loaded Waypoint Routes (no on-watch map tiles), Outdated-Route Warning, Route Sync, Phase 1 small-command set (`route_switch`, `duty_cycle`, `ping_status` — extensible for future phases), arrow/symbol/vibration/sound cues + Arabic (RTL) / English labels (`D-004`, `D-011`, `D-014`, `D-017`). |
| **II. Human-in-the-Loop SOS & Unambiguous Escalation Accountability** | PASS | PASS | Long-press 3 s SOS (no confirmation step, no pilgrim cancel, immediate vibration/audio cue), local offline queue/retry dedupe, configurable Tier 1 (`supervisor_only`, `hotel_only`, `co_tier1`), SQLite `BEGIN IMMEDIATE` ownership lock, Tier 1 manual escalation + Tier 2 override, repeat-SOS dedupe, 3-min SOS escalation + 2-min re-flag, single 5-min off-route escalation + missing-Tier-1 fallback, auto-clear low-battery/lost-connection (`D-005`, `D-009`, `D-021`, `D-025`, `D-030`, `D-031`). |
| **III. Saudi PDPL Privacy by Design & Strict Medical-Data Isolation** | PASS | PASS | Saudi PDPL baseline, synthetic data only, AES-256-GCM field encryption, PII-free `LoRaPayload`, separate `pilgrim_medical_profiles` table created/read/updated **exclusively** by `operations_room_operator` when `consent_granted = 1`, `ADM` consent-flag/revocation only, consent/revocation + guarded irreversible anonymisation with non-reversible token, complete immutable `audit_logs` (`D-008`, `D-016`, `D-022`, `D-026`, `D-033`, `D-037`, `D-038`). |
| **IV. Configurable Multi-Hotel RBAC, Strict Isolation & Continuous Ministry Oversight** | PASS | PASS | Centralized policy guard enforcing strictly `6 roles` (no 7th Hotel Admin role) `× 5 independent per-hotel capability flags` + per-alert-type `Co-Tier 1` eligibility; `HIS` never inherits monitoring/location/SOS; `GS` restricted to assigned active groups (no unrestricted historical tracks); strict cross-hotel `403` isolation; continuous `OPS` oversight; aggregate-only `MV` (0 PII); `ADM` admin + self-logged CSV audit export without SOS/medical/historical-track access (`D-001` rev. `D-019`, `D-006`, `D-015`, `D-020`, `D-023`, `D-024`, `D-027`, `D-029`, `D-035`, `D-038`, `D-040`). |
| **V. Watch Lifecycle Integrity & User-Change Data Separation** | PASS | PASS | Explicit separation of hotel inventory, watch-to-hotel pool, temporary watch-to-pilgrim stay, lifecycle events, Keep-the-Watch status, and wipe events. Active-alert block (`409`), two-step Return (`returned_pending_reset` → `complete-reset` wipe → `available`), same-pilgrim Keep-the-Watch ends hotel access **without** auto-wipe (`device_has_pilgrim_data=1`, continues same-pilgrim operation via `kept_by_pilgrim_id` with zero hotel access), `simulate-subsequent-transfer-wipe` test action, original-pilgrim tracks preserved strictly for `OPS` (`D-015`, `D-019`, `D-024`, `D-032`, `D-036`, `D-038`). |
| **VI. Shared Simulation Core & Verifiable Phase 1 Quality Bar** | PASS | PASS | Single `packages/watch-core` + synchronized `SimulationClock` (`1×`, `10×`, `60×`, pause, manual step); Vitest + Fastify `inject` + Playwright automated suite covering `SC-001`–`SC-010` (no mandatory TDD imposed) (`D-007`, `D-010`, `D-034`). |
| **VII. Phased Scope Discipline, Legal/Cost Maintainability & Full IDEA Traceability** | PASS | PASS | Low-cost zero-daemon stack; every deferred/superseded `IDEA.docx` item preserved in `spec.md` & `DECISIONS.md`; open commercial/legal/map-licensing decisions explicitly left open (`D-018`, `D-019`). |

**Gate Result:** **PASS (0 violations).**

---

## Architecture & Module Design

### 1. System Architecture Overview

```mermaid
flowchart LR
    subgraph Browser["Frontend SPA (React 19 + Vite + Arabic RTL/EN)"]
        VW["Virtual Watch UI (/watch)"]
        SIM["Scenario Simulator (/simulator)"]
        MIN["Ministry Dashboard (/ministry)"]
        HTL["Adaptive Hotel Dashboard (/hotel)"]
        MAP["Shared Offline Map (MapLibre + PMTiles)"]
        CORE_B["packages/watch-core (Browser ESM)"]
        VW --> CORE_B
        SIM --> CORE_B
        MIN --> MAP
        HTL --> MAP
    end

    subgraph Server["Single-Process Modular Monolith (Fastify 5 on Node 24)"]
        AUTH["Auth + Policy Guard (6 Roles x 5 Flags)"]
        SVC["Domain Services (Alerts, Lifecycle, PDPL, Commands, Reports, SimClock)"]
        SCHED["Timer Evaluator (SimClock-driven)"]
        SSE["SSE Broadcaster (/api/v1/stream)"]
        MAP_SRV["Local Map Asset Server (/api/v1/map/*)"]
        REPO["Repository Layer (Portability Boundary)"]
        CORE_N["packages/watch-core (Node ESM)"]
        AUTH --> SVC
        SVC --> CORE_N
        SCHED --> SVC
        SVC --> REPO
        SVC --> SSE
    end

    DB[("SQLite WAL (data/spw.sqlite)")]
    PMTILES[("Runtime data/map/ (PMTiles + manifest.json + RTL Plugin)")]

    Browser <-->|"REST /api/v1/* + HTTP-only JWT"| AUTH
    SSE -->|"Scoped Live Events + watch_state_reset"| Browser
    MAP -->|"Auth Range Requests (0 External URLs)"| MAP_SRV
    MAP_SRV --> PMTILES
    REPO --> DB
```

### 2. Core Technical Workstreams (Covering All 13 Objectives)
1. **System Architecture & Module Boundaries:** Clean 3-workspace monorepo (`packages/watch-core`, `backend`, `frontend`). Zero direct DB access from routes; all business rules live in domain services; all watch state/geometry/clock math lives in `packages/watch-core`.
2. **Frontend Architecture:** Single SPA with four focused workspaces (`/watch`, `/simulator`, `/ministry`, `/hotel`) sharing reusable `OfflineMapView`, `AlertQueue`, `TelemetryPanel`, `LifecycleTable`, `SimClockBar` (interactive for `OPS`/`ADM`, read-only badge for other roles), and `LocaleSwitcher` components — avoiding duplicate dashboards or unnecessary UI complexity (`D-023`).
3. **Backend Architecture, REST API, Auth & RBAC:** Full endpoint & authorization contract in [contracts/rest-api.md](contracts/rest-api.md). Centralized `policy.ts` enforces strictly **6 roles** (`D-040`) + tenant (`hotel_id` + active `hotel_stays` / `group_ids`) + all 5 capability flags (including `cap_device_health` on watch health fields and alerts, plus per-alert-type `Co-Tier 1` eligibility per `D-035`) + unconditional medical-data restriction (`OPS` create/read/update when consented; `ADM` consent-flag only; zero medical fields in `notification_logs` per `D-037`) + `OPS`-only detailed historical tracks (`D-038`) + maintenance endpoints + audit logging of denials.
4. **Database Schema & Relationships:** Full ERD, tables (including explicit `hotel_stays`, `state_epoch`, `kept_by_pilgrim_id`, nullable unassigned `telemetry_events`), SQLite `DatabaseSync` synchronous `BEGIN IMMEDIATE` rules, DB-level `audit_logs` immutability triggers, partial unique indexes, and state machines in [data-model.md](data-model.md).
5. **Offline-First Behavior, Command Loop & Local Persistence:** Watch-side offline queue lives inside orthogonal `WatchState.offlineQueue` (`packages/watch-core`) and persists in browser storage / `watches.simulated_device_state_json`, retrying with stable `clientEventId` keys until acknowledged (`UNIQUE(watch_id, client_event_id)`). `POST /telemetry/uplink` (authenticated via HTTP-only session cookie, zero frontend secrets) delivers `pendingCommands` (`route_switch`, `duty_cycle`, `ping_status`, `route_sync`, and internal `sos_closed`), reconciles `command_ack` (`commandId`), and protects server-side wipes against stale browser `localStorage` via monotonic `watches.state_epoch` (`409 CONFLICT_STALE_EPOCH`) + SSE `watch_state_reset`.
6. **Real Offline Geographic Mapping (Makkah & Holy Sites):** MapLibre GL JS + local `.pmtiles` vector archive stored in runtime `data/map/` (`MAP_DATA_DIR`, **outside** `frontend/public/`), served exclusively via authenticated `/api/v1/map/*` with HTTP `Range` (`206 Partial Content`), bundled style JSON, fonts/glyphs, sprites, and same-origin Arabic RTL text worker plugin, plus `GET /api/v1/map/status` reading `data/map/manifest.json` (`D-013`, `D-034`). **Availability, coverage, coordinates, licensing, and attribution are explicitly UNVERIFIED** — verified pre-demo via `npm run map:verify` and `npm run test:e2e:map-gate`.
7. **Shared Accelerated Simulation Clock & Deterministic Scenarios:** Backend owns canonical `simulation_clock_state` (`1×`, `10×`, `60×`, pause, manual step) synced via SSE to Virtual Watch UI & Scenario Simulator (`D-034`), mutable strictly by `OPS` and `ADM` and read-only for other authenticated roles (`D-039`). Offline outdated-route age checks run inside `watch-core`; connected version-mismatch checks use `UplinkResponse.serverSyncHints`. Exact contracts in [contracts/watch-core-protocol.md](contracts/watch-core-protocol.md).
8. **SOS & Off-Route State Machines:** Atomic synchronous `BEGIN IMMEDIATE` `Co-Tier 1` lock, per-alert-type Tier 1 eligibility (`D-035`), repeat-SOS & repeated-off-route deduplication via partial unique open-alert index + `alert_events` append, Tier 1 manual escalation, Tier 2 audit-logged intervention/takeover, internal `sos_closed` downlink on human closure (zero pilgrim cancel), 3-min SOS escalation + 2-min re-flag, single 5-min off-route escalation + immediate Tier 2 fallback when zero eligible Tier 1 responders exist, single source of truth for `alerts.hotel_id` (active assignment), and auto-clear low-battery/lost-connection (including on assignment end) (`D-009`, `D-021`, `D-025`, `D-030`, `D-031`, `D-035`).
9. **Watch Lifecycle (Return, Wipe, Keep-the-Watch, Maintenance, Subsequent Transfer):** Active-alert guard (`409`), explicit `hotel_stays` pre-assignment visibility and immediate post-stay removal, cross-hotel assignment validation, checkout/reset-scoped `route-sync` for `HIS`, two-step return (`returned_pending_reset` hides hotel PII immediately → `complete-reset` wipes device + bumps `state_epoch` → `available`), maintenance flag/clear endpoints, same-pilgrim Keep-the-Watch ends hotel access without auto-wipe (`device_has_pilgrim_data=1`, continues same-pilgrim operation via `kept_by_pilgrim_id` with zero hotel visibility per `D-036`), `simulate-subsequent-transfer-wipe` test action, and non-PII `watch_lifecycle_events` (`D-019`, `D-024`, `D-032`, `D-036`).
10. **PDPL Privacy, Anonymisation, Retention & Encryption:** Separate `pilgrim_medical_profiles` table (`OPS` create/read/update when consented; `ADM` consent-flag/revocation only per `D-037`), AES-256-GCM field encryption, PII-free `LoRaPayload`, dynamic `sim_now_ms`-based 90-day retention evaluation, active-assignment/open-alert anonymisation guard (`409`, `D-033`; a kept watch with no open alert does **not** block anonymisation or retention expiry and clears `kept_by_pilgrim_id = NULL` so future telemetry is never linked to the anonymized identity), irreversible scrubbing + non-reversible `anonymized_token`, and DB-immutable append-only `audit_logs` (`D-008`, `D-026`, `D-028`, `D-033`, `D-036`, `D-037`).
11. **Arabic (RTL) & English Localization:** `i18next` + `react-i18next`, root `dir="rtl|ltr"` & `lang="ar|en"`, Tailwind CSS v4 logical properties, locally bundled Arabic/Latin fonts, bilingual DB fields (`name_en`, `name_ar`), and non-text-only Virtual Watch UI cues (`D-011`, `D-017`).
12. **Testing, Performance, Security & Local Deployment:** Vitest + Fastify `inject` + two-tier Playwright E2E (`npm run test:e2e` with isolated test fixture + `npm run test:e2e:map-gate` for `SC-008`) mapping 1-to-1 to `SC-001`–`SC-010` (see [quickstart.md](quickstart.md)); HTTP-only cookies, `scrypt` hashing, CSRF SameSite protection, strict input validation, zero inline secret literals, self-contained single-process Node server (`npm run build && npm start`).
13. **Development Environment & Reproducible Setup:** Exact commands, seeded demo entities, and offline map verification gate documented in [quickstart.md](quickstart.md).

---

## Project Structure

### Documentation (this feature)

```text
specs/001-phase1-simulation-platform/
├── plan.md                          # This file
├── research.md                      # Phase 0 architecture decisions
├── data-model.md                    # Phase 1 schema, ERD & state machines
├── quickstart.md                    # Phase 1 setup & SC-001..SC-010 validation guide
├── contracts/
│   ├── rest-api.md                  # REST + SSE + RBAC matrix
│   └── watch-core-protocol.md       # Shared watch-core TS contract
├── checklists/
│   └── requirements.md              # Spec quality checklist (16/16 passing)
└── spec.md                          # Feature specification (D-001–D-034)
```

### Source Code (repository root — to be created during implementation, NOT created now)

```text
package.json                         # npm workspaces root scripts (dev, build, test, test:e2e, db:seed)
.env.example                         # Local demo secrets template (JWT_SECRET, FIELD_ENC_KEY_BASE64)
data/                                # Runtime gitignored dir: spw.sqlite
└── map/                             # Runtime offline map archive (outside frontend/public/): makkah.pmtiles, manifest.json, style.json, glyphs/, sprites/, rtl-text.js
scripts/
└── verify-map.ts                    # Pre-demo offline map coverage, manifest & attribution check (npm run map:verify)
packages/
└── watch-core/
    ├── package.json
    ├── src/
    │   ├── types.ts                 # WatchState, LoRaPayload, WaypointRoute, WatchCommand
    │   ├── geometry.ts              # Haversine + local equirectangular point-to-route distance
    │   ├── state-machine.ts         # tickWatch, SOS long press, deviation filter, wipeWatchData
    │   ├── clock.ts                 # Shared SimulationClock (1x, 10x, 60x, pause, advanceBy)
    │   └── scenario.ts              # Deterministic 50-pilgrim & edge-case scenario definitions
    └── tests/
        └── watch-core.test.ts
backend/
├── package.json
├── src/
│   ├── server.ts                    # Fastify 5 app factory, static SPA + /api/v1/map/* + SSE
│   ├── config.ts                    # Env config & demo key loading
│   ├── db/
│   │   ├── client.ts                # node:sqlite WAL connection & BEGIN IMMEDIATE helper
│   │   ├── schema.sql               # DDL for all tables & partial unique indexes
│   │   └── seed.ts                  # 3+ synthetic hotels, 6 roles, groups, routes, 50 pilgrims
│   ├── crypto/
│   │   ├── field-crypto.ts          # AES-256-GCM encrypt/decrypt
│   │   └── password.ts              # scrypt hash/verify
│   ├── auth/
│   │   ├── jwt.ts                   # HMAC-SHA256 HTTP-only cookie sessions
│   │   └── policy.ts                # Centralized 6-role x 5-flag + medical + isolation guard
│   ├── repositories/                # Portable SQLite repository layer (future Postgres/PostGIS swap)
│   ├── services/
│   │   ├── alert.service.ts         # SOS/off-route/battery/connection state machines & locks
│   │   ├── lifecycle.service.ts     # Return, wipe, Keep-the-Watch, subsequent transfer
│   │   ├── pdpl.service.ts          # Consent, retention, guarded irreversible anonymisation
│   │   ├── command.service.ts       # Watch commands & Route Synchronization
│   │   ├── report.service.ts        # PII-free daily aggregates + CSV export
│   │   ├── audit.service.ts         # Immutable append-only audit log + self-logged CSV export
│   │   ├── simulation.service.ts    # Canonical clock owner, timer loop, scenario runner
│   │   └── sse.ts                   # Role/hotel-scoped SSE broadcaster
│   └── routes/                      # Thin Fastify route plugins matching contracts/rest-api.md
└── tests/
    ├── rbac-isolation.test.ts       # 6 roles x 5 flags x 3+ hotels + medical ban matrix
    ├── alerts-escalation.test.ts    # Co-Tier 1 race, 3m/2m SOS, 5m off-route, fallback, dedupe
    ├── lifecycle-pdpl.test.ts       # Return wipe vs Keep-the-Watch non-wipe, anonymisation guard
    └── scenario-50.test.ts          # 50-pilgrim lossless simulation & audit completeness
frontend/
├── package.json
├── index.html
├── public/
│   └── fonts/                       # Locally bundled Arabic (Noto Sans Arabic) + Latin fonts
├── src/
│   ├── i18n/                        # ar.json (RTL), en.json (LTR)
│   ├── api/                         # Typed REST client & SSE hook
│   ├── components/                  # Shared OfflineMapView, AlertQueue, SimClockBar, TelemetryPanel
│   ├── pages/
│   │   ├── LoginPage.tsx
│   │   ├── VirtualWatchPage.tsx     # /watch (uses @spw/watch-core directly)
│   │   ├── SimulatorPage.tsx        # /simulator (50-pilgrim & custom runs)
│   │   ├── MinistryDashboard.tsx    # /ministry (OPS, GS, MV, ADM views)
│   │   └── HotelDashboard.tsx       # /hotel (adaptive modular HIS/HOS workspace)
│   └── main.tsx
└── e2e/
    └── phase1.spec.ts               # Playwright offline map, RTL, adaptive hotel, SOS clock tests
```

**Structure Decision**: A **3-workspace npm monorepo** (`packages/watch-core`, `backend`, `frontend`) is the minimal structure that satisfies **D-007** (one shared watch logic core executing in both browser and server) without adding microservices, message brokers, or external databases.

---

## Risks, Dependencies & Explicitly Unresolved External Gates

| Risk / Open Item | Severity | Mitigation / Status |
|---|---|---|
| **Offline Makkah PMTiles data sourcing, coverage & licensing** | **High** | **Open external dependency — UNVERIFIED** (do NOT assume cleared). Before demo packaging, select OSM extract (ODbL 1.0 attribution + share-alike review) or official Ministry GIS extract (written permission), place `.pmtiles` + `manifest.json` in runtime `data/map/` (outside `frontend/public/`), run `npm run map:verify` to check streets/building footprints across Haram, Mina, Arafat, and Muzdalifah, and pass `npm run test:e2e:map-gate` (`0` external requests). |
| **Arabic RTL vector-label rendering offline** | Medium | Bundle `@mapbox/mapbox-gl-rtl-text` and Arabic PBF glyphs locally in `data/map/` (same-origin); test in Playwright offline mode. |
| **Node.js 24 `node:sqlite` (`DatabaseSync`) maturity & transaction safety** | Medium | Verify exact Node 24.22.0 `node:sqlite` API behavior during implementation setup. Enforce strictly synchronous `BEGIN IMMEDIATE` helper (never `await` inside transactions) + `busy_timeout = 5000`; repository layer isolates SQLite cleanly for future Postgres/PostGIS swap. |
| **PDPL legal review & data-controller split** | **High (pre-real-data)** | Phase 1 uses **synthetic data only** (`D-008`). Formal Saudi PDPL legal review (including legal retention start-trigger) required before any real pilgrim data enters the platform. |
| **Unresolved commercial policies (`D-019`)** | Low for Phase 1 | Watch legal ownership stored as `'unspecified'` default. Commercial pricing, rentals, deposits, Keep-the-Watch eligibility, warranty, firmware-update responsibility, and connectivity subscription policies remain explicitly **Open** in `DECISIONS.md` (Phase 1 runtime product decisions are now recorded in `D-035`–`D-040`). |
| **PowerShell 5.1 deprecation in Spec Kit** | Low | Spec Kit CLI works on PS 5.1 today; future minor Spec Kit updates will require PowerShell 7+. |

---

## Complexity Tracking

No Constitution violations exist. The 3-workspace modular monolith is strictly justified by `D-007` (single shared watch logic core across browser Virtual Watch UI and Node.js Scenario Simulator/backend) while avoiding distributed infrastructure (no Docker, Redis, Kafka, or separate microservices).
