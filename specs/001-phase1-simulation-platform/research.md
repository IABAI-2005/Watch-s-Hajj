# Phase 0 Research & Architecture Decisions: Phase 1 Simulation Platform

**Feature**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

This document consolidates the technical architecture choices for Phase 1 using the required `Decision / Rationale / Alternatives considered` format. Every choice is grounded in the installed local environment (`Node.js v24.22.0`, `npm 11.19.1`, `SQLite 3.50.2`, `Python 3.15.0` + `uv 0.5.9`, no Docker, no PostgreSQL) and preserves **D-001–D-040** and ratified **Constitution v1.0.0**.

---

## R-01 — Runtime Language & Shared Watch Logic Core

- **Decision:** Use a **TypeScript 5.x monorepo managed with `npm` workspaces** on **Node.js 24 LTS** with three workspaces: `packages/watch-core` (pure, zero-I/O domain package), `backend` (API, persistence, scheduler, SSE, static hosting), and `frontend` (SPA containing Virtual Watch UI, Scenario Simulator, Ministry Monitoring Dashboard, and Adaptive Modular Hotel Dashboard).
- **Rationale:**
  - **D-007 / `FR-001` (Hard requirement):** Both the browser-based **Virtual Watch UI** and the Node.js **Scenario Simulator / backend** MUST run the exact same watch logic core. TypeScript lets `packages/watch-core` compile cleanly to ESM and execute identically in both browser and Node.js with zero logic duplication or behavioral drift.
  - Matches `IDEA.docx` Part 3.3 (`Python or Node.js`).
  - Matches the host environment immediately (`Node.js v24.22.0` + `npm 11.19.1` installed; avoids `Python 3.15.0` native-extension wheel compatibility issues).
  - Keeps Phase 1 lightweight and maintainable without introducing a second runtime or polyglot build chain.
- **Alternatives considered:**
  - *Python (FastAPI) + React:* Would either duplicate watch state-machine / deviation-detection logic across Python and TypeScript (violating `D-007`) or force the Virtual Watch UI to make server round-trips for every cue (breaking offline simulation feel).
  - *Go + React:* Fast binary, but adds a second toolchain and cannot execute shared watch logic directly in the browser without WASM overhead.
  - *`pnpm` workspaces:* `pnpm` is not installed on the target machine; `npm` 11 workspaces are built in.

---

## R-02 — Backend Framework & Real-Time Delivery

- **Decision:** Use **Fastify 5 + TypeScript** as a single modular-monolith server exposing `/api/v1/*` REST endpoints, a **`GET /api/v1/stream` Server-Sent Events (SSE)** channel for live dashboard/watch/clock updates, local offline map serving (`/api/v1/map/*`), and compiled frontend static assets (`D-016` self-contained single-process deployment).
- **Rationale:**
  - Low overhead, built-in JSON-schema request/response validation, clean plugin encapsulation for domain modules, and excellent `fastify.inject()` support for fast automated API/RBAC integration testing without spinning up external ports.
  - **SSE** is simpler than WebSockets for unidirectional server-to-dashboard broadcasts (live telemetry, alert creation/escalation/re-flagging, ownership lock updates, simulation clock ticks) over standard HTTP, with automatic reconnect and zero extra broker dependency — easily meeting **SC-002** (≤30 s SOS latency; typical <1 s locally).
  - Aligns with `IDEA.docx` Part 3.3 (`WebSocket or Server-Sent Events`).
- **Alternatives considered:**
  - *WebSockets + Redis pub/sub:* Unnecessary distributed complexity for a single-server Phase 1 demo (no Docker/Redis present).
  - *Express 5:* Fewer built-in validation/encapsulation guarantees than Fastify.
  - *NestJS:* Heavy framework boilerplate for a focused Phase 1 modular monolith.

---

## R-03 — Local Persistence & Future PostgreSQL/PostGIS Migration Path

- **Decision:** Use **SQLite in WAL mode** via **Node.js 24 built-in `node:sqlite`** (`DatabaseSync`) behind clean repository interfaces inside `backend/src/repositories/`. Implement spatial distance/corridor math (Haversine distance and local equirectangular point-to-polyline projection for the 30 m off-route rule) in pure TypeScript inside `packages/watch-core`.
- **Rationale:**
  - **Zero native compilation and zero external DB daemon:** `node:sqlite` ships inside Node.js 24, runs reliably on Windows without C++ build tools, Docker, or PostgreSQL installation, and satisfies `D-016` (self-contained local demo).
  - **Transactional guarantees & DB-level immutability:** Connection opens with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`. Because `node:sqlite` `DatabaseSync` is synchronous and shared per process, all `BEGIN IMMEDIATE` transactions (atomic `Co-Tier 1` acknowledgement locks, Return/Keep-the-Watch transitions, PDPL anonymisation) MUST execute synchronously inside a transaction helper with **zero `await`** calls inside the block. `audit_logs` enforces append-only immutability at the database level via `BEFORE UPDATE` and `BEFORE DELETE` triggers calling `RAISE(ABORT, 'audit_logs is immutable')`. Idempotent telemetry ingestion is enforced via `UNIQUE(watch_id, client_event_id)`.
  - **Future migration path:** Clean repository interfaces allow swapping SQLite for **PostgreSQL + PostGIS + TimescaleDB** (`IDEA.docx` Part 3.3) in the multi-node production / hardware phase without rewriting domain services or `packages/watch-core`.
- **Alternatives considered:**
  - *PostgreSQL + PostGIS + TimescaleDB now:* Neither PostgreSQL nor Docker is installed locally; violates Phase 1 low-cost self-contained demo priority (`D-016`, Constitution VII).
  - *`better-sqlite3`:* Requires native addon compilation / prebuilt binaries for Node 24 ABI on Windows.
  - *JSON flat files:* Cannot provide atomic `Co-Tier 1` locking, foreign-key integrity, or efficient 50-pilgrim querying.

---

## R-04 — Fully Offline Real Geographic Map (Makkah & Holy Sites)

- **Decision:** Use **MapLibre GL JS** rendering a locally stored **PMTiles** vector tile archive covering **Haram area, Mina, Arafat, and Muzdalifah** from regional overview down to **street and building-footprint detail**, paired with locally bundled style JSON, fonts/glyphs, sprites, and the locally bundled Arabic RTL text-shaping plugin (`@mapbox/mapbox-gl-rtl-text`). All map assets reside in a **runtime directory outside `frontend/public/`** (`MAP_DATA_DIR`, default `data/map/`, gitignored so Vite never bundles huge tile archives or exposes them as unauthenticated static files) and are served exclusively through the authenticated local backend (`GET /api/v1/map/*` with HTTP-only session cookie, `credentials: 'same-origin'`, HTTP `Range` / `206 Partial Content` support for `.pmtiles`, and same-origin RTL worker/glyph loading) with **zero external URLs**. Runtime metadata (`GET /api/v1/map/status`) reads `data/map/manifest.json` dynamically so viewport bounds and legal attribution are never hardcoded (`D-013`, `D-034`, `SC-008`).
- **Licensing, Coverage & Availability Gate (Explicitly Unverified — Do NOT Assume Cleared):**
  - **Candidate data source A:** Regional **OpenStreetMap** extract converted locally into a single `.pmtiles` archive (subject to **ODbL 1.0** license — requires visible `© OpenStreetMap contributors` attribution and legal review of share-alike obligations; dynamic synthetic GeoJSON overlays stay separated from the base tile archive).
  - **Candidate data source B:** Official **Saudi Ministry / authorized GIS extract** (requires formal written reuse permission and attribution terms).
  - **Status:** Neither dataset availability, exact bounding coordinates/zoom coverage across all four Holy Sites, building-footprint completeness, nor formal legal sign-off is claimed as confirmed here.
  - **Preparation & Verification Procedure:** Before demo packaging, prepare the local archive + `manifest.json` in `data/map/` and run `npm run map:verify` plus `npm run test:e2e:map-gate` to confirm: (1) local `.pmtiles` covers Haram, Mina, Arafat, and Muzdalifah with streets and building footprints, (2) valid recorded license and visible attribution matching `manifest.json`, and (3) `0` outbound network requests and `0` broken tiles under Playwright offline mode. Normal app E2E tests (`npm run test:e2e`) run cleanly against an isolated test map fixture before the legally verified production demo archive is installed.
- **Rationale:**
  - Single-file **PMTiles** needs no tile-server daemon or Docker; the backend serves HTTP byte-range requests natively.
  - Vector tiles render crisp Arabic/English street labels and building footprints at a fraction of raster PNG pyramid disk size.
  - Matches `IDEA.docx` Part 3.3 (`MapLibre with offline maps`) and satisfies `D-013` + `D-034`.
- **Alternatives considered:**
  - *Raster PNG tile pyramid:* Very large disk footprint for z16–z17 across four Holy Sites and blurry/non-rotatable Arabic labels.
  - *Leaflet + online OSM tiles:* Violates `D-013` offline requirement (zero live online tile services).
  - *Schematic SVG/canvas map:* Explicitly prohibited by `D-013`.

---

## R-05 — Authentication, RBAC & Field-Level Encryption

- **Decision:**
  - **Authentication:** Local username/password accounts hashed with **`node:crypto` `scrypt`** (per-user random salt, constant-time compare) issuing signed **HTTP-only, SameSite=Lax JWT session cookies** (HMAC-SHA256 using an environment/local-file secret, never hardcoded).
  - **Browser Simulator Auth:** `/watch` authenticates `POST /telemetry/uplink` with the existing **HTTP-only session cookie** (`OPS` / `ADM` only); the server-side Scenario Simulator invokes the ingestion service in-process — **zero** permanent secrets or tokens are shipped in frontend code.
  - **Authorization (RBAC):** Centralized policy guard (`backend/src/auth/policy.ts`) executed before every route handler, enforcing:
    1. Role check (strictly **6 roles** — no seventh Hotel Admin role per `D-040`: `group_supervisor`, `operations_room_operator`, `system_admin`, `ministry_viewer`, `hotel_inventory_staff`, `hotel_operations_staff`)
    2. Tenant/scope check (`hotel_id` + active `hotel_stays.hotel_view_active = 1` for hotel roles, assigned `group_ids` for `Group Supervisor`, platform-wide for `Operations Room Operator` / `System Admin` / `Ministry Viewer`; detailed historical tracks `GET /pilgrims/:id/tracks` restricted strictly to `OPS` per `D-038`)
    3. Per-hotel capability flag check (`device_health` gating health fields on `GET /watches` AND `low_battery`/`lost_connection` alerts on `GET /alerts`, `live_location`, `route_compliance_off_route`, `sos_awareness_readonly`, `sos_response`) — **never** granted to `Hotel Inventory Staff` (`D-020`, `D-027`); in `Co-Tier 1`, eligibility is evaluated **per alert type** with zero spillover (`D-035`)
    4. Unconditional medical-data guard (`pilgrim_medical_profiles` create/read/update strictly by `operations_room_operator` when `consent_granted = 1`, audit-logged; `system_admin` may toggle/revoke `consent_granted` only and MUST NEVER read, create, or update medical values; **zero** medical fields ever written into `notification_logs` or logs visible to unauthorized roles; `D-026`, `D-037`)
    5. `System Admin` SOS/medical/historical-track denial + audit-log CSV export self-logging (`D-015`, `D-029`, `D-037`, `D-038`)
  - **Field-Level Encryption:** **AES-256-GCM** (`node:crypto`) with random 96-bit IV + auth tag per encrypted column (`name_enc`, `passport_id_enc`, `external_ref_id_enc`, `blood_type_enc`, `chronic_illnesses_enc`), keyed from a local env var / generated demo key file excluded from source control.
  - **Defense-in-Depth:** `pilgrim_medical_profiles` is stored in a **separate database table** so hotel/inventory/report SQL queries never touch medical columns by accident.
- **Rationale:** Simple, zero-external-IdP, auditable, and strictly satisfies `D-006`, `D-008`, `D-020`–`D-022`, `D-024`, `D-026`, `D-029`, and `SC-006`.
- **Alternatives considered:**
  - *External OAuth2/OIDC provider:* Violates self-contained offline demo requirement (`D-016`).
  - *Client-side JWT in `localStorage`:* Less safe than HTTP-only cookies against XSS.
  - *Full-disk encryption only:* Does not prevent PII/medical leakage in exported backups or logs.

---

## R-06 — Atomic Alert State Machines & Shared Accelerated Simulation Clock

- **Decision:**
  - **Shared `SimulationClock` (`packages/watch-core`):** Pure deterministic clock supporting `1×`, `10×`, `60×`, `pause`, and `advanceBy(ms)` manual time step (`D-034`). Backend owns the canonical `simulation_clock_state` row and broadcasts clock updates over SSE so Virtual Watch UI and Scenario Simulator stay synchronized; only `OPS` and `ADM` may mutate it via `POST /simulation/clock`, while other authenticated roles have read-only visibility (`D-039`).
  - **Timer Evaluation:** Single server-side scheduler loop ticks against `sim_now_ms` (never wall-clock `setTimeout`!) to evaluate:
    - SOS 3-minute Tier 2 escalation & 2-minute repeat re-flagging (`D-009`, `D-014`)
    - Off-route 5-minute default single escalation (no repeat re-flagging) (`D-025`, `D-031`)
    - Lost-connection 15-minute threshold (`D-028`)
    - Outdated-route 30-day freshness check (`D-028`)
    - PDPL 90-day retention-expiry eligibility check evaluated dynamically against `sim_now_ms` and `system_settings.pdpl_retention_days` (`D-028`, `D-033`)
  - **Command Delivery, Internal SOS Closure, Kept-Watch Continuity & Wipe Reconciliation:** `POST /telemetry/uplink` returns `UplinkResponse` containing `pendingCommands`, `stateEpoch`, and `serverSyncHints`; watches reply with `command_ack` carrying `commandId` and `commandResult`. Kept watches (`ownership_transferred_kept`) may continue operating for the same pilgrim (`kept_by_pilgrim_id`, `hotel_id = NULL`, zero previous-hotel access) under approved consent/retention rules (`D-036`). Human SOS closure queues an internal server-generated `sos_closed` downlink to clear `sosActive` and restore normal duty cycle without allowing pilgrim cancellation. Monotonic `watches.state_epoch` + SSE `watch_state_reset` prevent stale browser `localStorage` from overwriting server-side wipes (`409 CONFLICT_STALE_EPOCH`).
  - **Atomic `Co-Tier 1` Ownership Lock:** Executed inside SQLite `BEGIN IMMEDIATE`:
    `UPDATE alerts SET status='acknowledged', owner_user_id=?, owner_role=?, acknowledged_at=? WHERE id=? AND owner_user_id IS NULL AND status IN ('active','escalated')`.
    If `changes === 0`, return `409 Conflict` with the current owner metadata and log the rejected/losing attempt in `audit_logs` (`D-021`, `D-025`, `FR-013`).
  - **Idempotent Telemetry / Deduplication:** `UNIQUE(watch_id, client_event_id)` prevents duplicate ingestion across offline retries (`SC-001`), while open-incident checks append repeat SOS presses (`D-030`) and repeated off-route excursions (`D-031`) as rows in `alert_events`.
- **Rationale:** Decoupling timers from wall-clock time makes every timed requirement deterministically testable in milliseconds in Vitest and smoothly demonstrable in real time during the Ministry demo.
- **Alternatives considered:**
  - *Wall-clock `setTimeout` / cron jobs:* Non-deterministic under accelerated simulation, lost on server restart, and slow to test.
  - *In-memory lock:* Fragile across retries; SQLite conditional `UPDATE` is atomic and durable.

---

## R-07 — Frontend Architecture, Arabic RTL & Accessibility

- **Decision:** **React 19 + TypeScript + Vite** SPA styled with **Tailwind CSS v4** (using CSS logical properties: `ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `text-end`), **`i18next` + `react-i18next`** (`ar` RTL and `en` LTR), **locally bundled Arabic/Latin fonts** (e.g., Noto Sans Arabic + Inter font files stored locally — zero CDN calls!), and **lucide-react** icons.
- **Module Boundaries (Single Focused SPA, Shared Components):**
  - `/watch` — **Virtual Watch UI** (interactive single-watch device simulator powered directly by `packages/watch-core`, orthogonal SOS/deviation/low-battery indicators, arrow/symbol/vibration/sound-indicator cues + bilingual labels, long-press 3 s SOS button with no confirmation/cancel, offline toggle, route position slider, `SimClockBar` interactive for `OPS`/`ADM` and read-only for other roles)
  - `/simulator` — **Scenario Simulator** (runs multi-pilgrim presets including the **50-pilgrim lossless scenario**, offline bursts, off-route 5 s vs. 60 s tests, simultaneous `Co-Tier 1` races, shared clock controls)
  - `/ministry` — **Ministry Monitoring Dashboard** (`Operations Room Operator` full map + SOS/alert queue + medical view + watch commands; `Group Supervisor` assigned-group filtered view; `Ministry Viewer` PII-free Daily Reports + CSV export; `System Admin` hotels/capabilities/users/routes/settings/PDPL/audit log)
  - `/hotel` — **Adaptive Modular Hotel Dashboard** (single workspace built from shared map, telemetry, and alert components: *Inventory & Lifecycle* tab always visible; *Monitoring* and *SOS Response* tabs dynamically rendered solely from the hotel's 5 enabled capability flags and the user's role)
- **Rationale:** Zero duplicated map/alert/telemetry code (`D-023`), crisp RTL mirroring without manual CSS forks, zero external CDN dependencies for offline demos (`D-013`, `D-016`), and accessible icon/symbol-first Virtual Watch UI (`D-017`).
- **Alternatives considered:**
  - *Separate frontend apps per role/hotel:* Violates `D-023` (one adaptive dashboard using shared components).
  - *Google Fonts CDN:* Breaks offline demo (`SC-008`).

---

## R-08 — Testing, Verification & Performance Strategy

- **Decision:** Three-tier automated test suite covering every Constitution v1.0.0 Verification Gate and `SC-001`–`SC-010`:
  1. **Unit & Domain (`Vitest`):** `packages/watch-core` geometry, 30 m/60 s vs. 5 s off-route filter, 3 s long-press SOS, offline queue/retry dedupe, outdated-route warning, `SimulationClock`, and pure state machines.
  2. **API Integration & Security Matrix (`Vitest` + Fastify `inject`):** Exhaustive **`6 roles × 5 capability flags × 3+ synthetic hotels`** authorization matrix (confirming no 7th Hotel Admin role per `D-040`, `cap_device_health` field & alert gating, and partial `Co-Tier 1` per-alert-type eligibility per `D-035`), `hotel_stays` pre-assignment visibility & post-Return/Keep-the-Watch isolation, cross-hotel assignment/access rejection (`403` + audit log), hotel/supervisor/admin/viewer medical-data prohibition (`0` leaks even during active SOS or `notification_logs`), `OPS` consent-gated `PUT`/`GET /pilgrims/:id/medical` vs. `ADM` consent-only restriction (`D-037`), `POST /simulation/clock` `403` for non-`OPS`/`ADM` (`D-039`), atomic `Co-Tier 1` concurrent race, command delivery + `command_ack` correlation + internal `sos_closed` downlink, `state_epoch` stale-overwrite protection, maintenance lifecycle transitions, `GET /pilgrims/:id/tracks` strictly `OPS`-only (`403` for `GS`, `ADM`, `MV`, `HIS`, `HOS` per `D-038`), kept-watch same-pilgrim telemetry continuity with zero previous-hotel exposure (`D-036`), DB-level `audit_logs` immutability triggers, dynamic `pdpl_retention_days` evaluation, Watch Return two-step wipe vs. same-pilgrim Keep-the-Watch non-wipe vs. subsequent transfer wipe, PDPL irreversible scrubbing + active-alert block, CSV export PII-zero check, audit-log self-logging, and **50-pilgrim lossless simulation** run.
  3. **End-to-End Browser (`Playwright` — Two-Tier Split):**
     - **Standard E2E (`npm run test:e2e`):** Runs before legally verified map data is installed using an isolated minimal test map fixture; validates Virtual Watch UI Arabic (RTL) + English switching, orthogonal SOS/low-battery display, adaptive Hotel Dashboard module visibility across all 3 seeded hotel profiles, command ack loop, and live SOS escalation under accelerated `60×` clock.
     - **Real Offline Map Gate (`npm run test:e2e:map-gate`):** Mandatory `SC-008` acceptance test executed once `data/map/makkah.pmtiles` + `manifest.json` are installed; aborts all external network calls and verifies `0` external requests, `0` broken tiles, Range-request streaming, RTL Arabic vector labels, and visible attribution across Haram, Mina, Arafat, and Muzdalifah.
- **Performance Targets (Phase 1 Local Demo):**
  - Connected SOS end-to-end latency: **< 1 s local** (strict budget: **≤ 30 s** per `SC-002`).
  - 50-pilgrim scenario tick & telemetry ingestion: **< 50 ms/tick**, **0 lost records** (`SC-005`).
  - Standard API reads/writes: **< 150 ms p95** locally.
  - Offline map initial paint: **< 2 s** locally with smooth pan/zoom.
- **Alternatives considered:**
  - *Manual UI testing only:* Fails Constitution Principle VI (mandatory automated verification).
  - *Strict red-green TDD requirement:* Explicitly NOT mandated by Constitution Principle VI.
