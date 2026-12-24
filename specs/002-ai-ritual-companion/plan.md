# Implementation Plan: Offline-First AI Hajj & Umrah Companion (`002-ai-ritual-companion`)

**Branch**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

**Input**: Clarified specification [spec.md](spec.md) (`16/16` requirements checklist passing, `0` `[NEEDS CLARIFICATION]` markers), formally ratified [Constitution v2.0.0](../../.specify/memory/constitution.md) (`2026-12-23`), [DECISIONS.md](../../DECISIONS.md) (`D-001`–`D-051`), [glossary.md](../../docs/glossary.md), [PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md), and protected Feature 001 baseline (`001-phase1-simulation-platform`).

## Summary

Feature 002 expands Smart Pilgrim Watch **additively** on top of the protected Feature 001 monorepo (`packages/watch-core`, `backend`, `frontend`) to deliver an offline-first Hajj & Umrah companion software simulation paired with a hardware-neutral feasibility study:
- Deterministic, versioned **`Ritual Rules Engine`** as the sole authority for Umrah, Hajj Tamattu, Hajj Qiran, Hajj Ifrad, variations, modeled elderly/assisted exceptions, conservative non-GPS confirmation, and bounded last-step reversal (`Q1`).
- **Bounded closed-domain Arabic assistant** with a fail-closed safety firewall, read-only context access, graceful deterministic fallback, and reproducible extensible Arabic simulation benchmark (`N_supported = 40`, `N_ruling = 20`, `N_mutation = 15`, `Q3` Option A, `SC-005` — initial simulation fixtures only, not statistical proof of real-world AI/ASR or production readiness).
- **Offline Arabic audio guidance** (four-tier local asset distinction: neutral operational UI tones/prompts and clearly labeled synthetic test assets permitted in simulation; unapproved religious audio blocked from playing as actual pilgrimage guidance pending Gate 1 scholarly approval; 6 quick contextual buttons; `ASR` kept experimental).
- **Dual-mode offline watch map** in `/watch` (simple primary UI + on-demand offline map reusing Feature 001's `/api/v1/map/*` Range-206 web serving, explicitly separated from physical watch hardware validation).
- **Separate `Hotel Provisioning Channel` vs. transport-agnostic `Field IoT Channel`**, **`cap_journey_operations`** (`DEFAULT 0`, never granted to `HIS`, exclusive 4-item `HOS` allowlist), traceable **scholarly approval metadata gate** blocking `draft_synthetic` from production, **local-first privacy** (`pseudonymous-on-wire`), and **Mandatory Handoff / Soft-Gate** lifecycle (`Q2` Option C).
- **Hardware-neutral feasibility study** (`research.md` §`R-16`) comparing dual-processor vs. single-processor wearable architectures across 11 measurable engineering budgets while keeping hardware/radio choices and all 5 external readiness gates **OPEN / UNVERIFIED**.

## Technical Context

**Language/Version**: TypeScript 5.x on **Node.js 24 LTS** (reusing Feature 001 workspace setup)

**Primary Dependencies** *(zero new external infrastructure or paid cloud services)*:
- `packages/watch-core`: Pure zero-I/O TypeScript (`ritual-types.ts`, `ritual-engine.ts`, `bounded-assistant.ts`, `assistant-benchmark.ts`, `audio-guidance.ts`, `FieldIoTPacket`)
- `backend`: Existing Fastify 5, `@fastify/cookie`, `@fastify/static`, built-in `node:sqlite` (WAL), built-in `node:crypto`
- `frontend`: Existing React 19, Vite, Tailwind CSS v4 (RTL logical properties), `maplibre-gl`, `pmtiles`, `i18next`, `lucide-react`, locally bundled Arabic/Latin fonts

**Storage**: Additive non-destructive SQLite schema extension (`backend/src/db/schema-v2.sql`) applied idempotently after Feature 001's `schema.sql` — Feature 001 tables, constraints, and `audit_logs` immutability triggers remain **untouched**.

**Testing**: Existing Vitest (`watch-core` + `backend` Fastify `inject`) + Playwright Chromium E2E, preserving 100% of Feature 001 tests unmodified while adding Feature 002 suites mapping to `SC-001`–`SC-012`.

**Target Platform**: Same single-process local self-contained Node.js 24 server (`npm start`) and modern desktop browsers. No Docker, cloud hosting, or external AI APIs required.

**Performance Goals**: Reuses Feature 001 targets (`< 150 ms p95` local REST, `<= 30 s` connected SOS) plus deterministic sub-`10 ms` local ritual rule & bounded assistant evaluation per utterance.

**Constraints**: Synthetic `draft_synthetic` content only; zero real pilgrim/medical data; zero public internet requests during offline scenarios; zero premature lock-in to radio (`LoRaWAN`/`LTE-M`/`NB-IoT`) or hardware architecture; zero modification of Feature 001 files.

**Scale/Scope**: Full 4-pathway simulation (Umrah, Tamattu, Qiran, Ifrad) + standardized Arabic benchmark dataset (`N_supported`, `N_ruling`, `N_mutation`) + existing 3 synthetic hotels (defaulting `cap_journey_operations = 0`, selectively enabled in tests/demo) + 6 RBAC roles (`D-040`).

---

## Constitution Check (`v2.0.0`, Formally Ratified `2026-12-23`)

| Principle | Pre-Design | Post-Design | How Satisfied |
|---|---|---|---|
| **I. Offline-First Navigation, Dual-Mode Map, Arabic Audio & Dual-Channel** | PASS | PASS | Dual-mode `/watch` UI (`R-13`), pre-recorded MSA audio manifest + 6 quick buttons + experimental ASR boundary (`R-12`), separated `Hotel Provisioning Channel` & transport-agnostic `Field IoT Channel` with total-blackout offline operation (`R-14`). |
| **II. Human-in-the-Loop SOS & Escalation Accountability** | PASS | PASS | Feature 001 `alerts` table, `Co-Tier 1` lock, 3m/2m SOS, 5m off-route, and `sos` hard-block remain completely untouched; `guide_referral` gets separate single `10 min` escalation, `ritual_sequence_conflict` manual/handoff only (`R-15`, `Q2`). |
| **III. Saudi PDPL Privacy, Local-First & Medical/Track Isolation** | PASS | PASS | Detailed ritual/assistant history stays local-first; zero raw voice uploads; `field_iot_events` labeled pseudonymous-on-wire (`R-14`, `R-15`); medical (`OPS`-only) and detailed tracks (`OPS`-only) unchanged; zero plaintext medical in `audit_logs`. |
| **IV. Multi-Hotel RBAC, Isolation & Central Oversight** | PASS | PASS | Strictly 6 roles (`D-040`); `cap_journey_operations DEFAULT 0` independent 6th flag, never granted to `HIS`; exclusive 4-item `HOS` allowlist & strict denylist (`R-15`, `contracts/rest-api.md`); cross-hotel `403` isolation. |
| **V. Watch Lifecycle Integrity & Mandatory Handoff** | PASS | PASS | Strict `sos`/`off_route` hard blocks unchanged; Mandatory Handoff / Soft-Gate (`409 CONFLICT_HANDOFF_REQUIRED`) on `guide_referral`/`ritual_sequence_conflict`; Return & Subsequent Transfer wipe clear journey/ritual/assistant state; `Keep-the-Watch` ends hotel visibility immediately while keeping alerts intact for `GS`/`OPS` (`data-model.md`). |
| **VI. Shared Simulation Core, Measurable Verification & Honesty** | PASS | PASS | All new watch logic runs in pure `packages/watch-core` shared by `/watch` and backend simulator; reproducible `SC-005` thresholds (`Q3`); explicit separation of Technical Completion from Gates 1–5 (`quickstart.md`). |
| **VII. Phased Scope, Hardware-Neutral Feasibility & Traceability** | PASS | PASS | Feature 001 protected untouched (`R-09`); full hardware-neutral feasibility study comparing dual-processor vs. single-processor across 11 budgets (`R-16`), keeping hardware/radio open. |
| **VIII. Ritual Rules Governance, Non-GPS Verification & Bounded AI** | PASS | PASS | `Ritual Rules Engine` sole state authority; `bounded-assistant.ts` receives `Readonly<LocalRitualState>`; zero GPS auto-completion; bounded reversal (`Q1`); `draft_synthetic` blocked from production promotion (`R-10`, `R-11`). |

**Gate Result:** **PASS (0 violations).**

---

## System Architecture & Component Boundaries

```mermaid
flowchart LR
    subgraph VW["Virtual Watch UI (/watch) — Dual-Mode"]
        PRIM["Simple Primary UI + 6 Quick Controls + Arabic Audio"]
        MAP_W["On-Demand Offline Map (unmounted when closed)"]
        ENG_B["Ritual Rules Engine (watch-core)"]
        AI_B["Bounded Assistant (Readonly State)"]
        PRIM --> ENG_B
        PRIM --> AI_B
        AI_B -.->|"Readonly<LocalRitualState>"| ENG_B
    end

    subgraph HTL["Hotel Dashboard (/hotel) — Adaptive 6-Flag"]
        PROV_UI["HIS: Approved Template Select & Provisioning"]
        JRN_UI["HOS (cap_journey_operations=1): 4-Item Allowlist + Handoff"]
    end

    subgraph MIN["Ministry Dashboard (/ministry)"]
        CAT_UI["ADM/OPS: Ritual Packages & Approval Gate + Templates"]
        BENCH_UI["OPS/ADM: Assistant Benchmark Evaluation"]
    end

    subgraph BE["Fastify 5 Monolith (Additive Feature 002 Routes/Services)"]
        SVC2["Ritual, Journey, Provisioning, Field IoT & Handoff Services"]
        POL["Shared Policy Guard (6 Roles x 6 Flags)"]
        DB2[("SQLite WAL: Feature 001 + Additive schema-v2.sql")]
        POL --> SVC2 --> DB2
    end

    HTL -->|"Hotel Provisioning Channel"| POL
    VW -->|"Field IoT Channel (compact summaries)"| POL
    MIN --> POL
```

### Reuse vs. Extension vs. New Components
- **Reused unchanged from Feature 001:** Auth/JWT/CSRF, `scrypt` & AES-256-GCM, `audit.service.ts` + DB triggers, `clock.service.ts`, `alert.service.ts` (`sos`, `off_route`, `low_battery`, `lost_connection`), `report.service.ts`, `pdpl.service.ts`, `map.routes.ts`, `OfflineMapView.tsx`, `geometry.ts`, `SimulationClock`.
- **Minimally extended (backwards-compatible):** `backend/src/auth/policy.ts` (adds `cap_journey_operations: boolean`), `backend/src/services/lifecycle.service.ts` (adds soft-gate check on `return`, extended wipe fields, `hotel_view_active = 0` on `journey_alerts`), `backend/src/services/timer.service.ts` (adds single `10 min` `guide_referral` auto-escalation), `backend/src/server.ts` (registers additive Feature 002 routes), `frontend/src/pages/VirtualWatchPage.tsx`, `HotelDashboard.tsx`, `MinistryDashboard.tsx`.
- **New Feature 002 modules:**
  - `packages/watch-core/src/{ritual-types.ts, ritual-engine.ts, bounded-assistant.ts, assistant-benchmark.ts, audio-guidance.ts}`
  - `backend/src/db/{schema-v2.sql, seed-v2.ts}`
  - `backend/src/repositories/{ritual.repository.ts, journey.repository.ts, provisioning.repository.ts, journey-alert.repository.ts}`
  - `backend/src/services/{ritual.service.ts, provisioning.service.ts, journey.service.ts, field-iot.service.ts, journey-alert.service.ts}`
  - `backend/src/routes/{ritual.routes.ts, journey.routes.ts, provisioning.routes.ts, field-iot.routes.ts, journey-alert.routes.ts}`
  - `frontend/src/components/{RitualGuidancePanel.tsx, JourneyProvisioningPanel.tsx, JourneyAlertQueue.tsx, HandoffDispositionModal.tsx}`

---

## Requirements Traceability (`FR-001`–`FR-036` & `SC-001`–`SC-012`)

| Spec Range | Planned Solution & Artifact |
|---|---|
| `FR-001`–`FR-008`, `SC-002`–`SC-004` | `ritual-engine.ts`, `ritual_content_packages` approval DB check, `Q1` reversal (`research.md` §`R-10`, `data-model.md` §2, §8, `contracts/watch-core-protocol.md` §1–2) |
| `FR-009`–`FR-014`, `SC-005`–`SC-006` | `bounded-assistant.ts`, `assistant-benchmark.ts`, `audio-guidance.ts`, 6 quick controls, experimental ASR disclaimer (`research.md` §`R-11`–`R-12`, `contracts/watch-core-protocol.md` §3–4) |
| `FR-015`–`FR-018`, `SC-007` | Dual-mode `/watch` map reusing `/api/v1/map/*` Range-206, unmount on close/idle, simulation-vs-hardware banner (`research.md` §`R-13`) |
| `FR-019`–`FR-025`, `SC-009` | `hotels.cap_journey_operations DEFAULT 0`, `journey_templates`, `pilgrim_journeys`, exclusive 4-item `HOS` allowlist & strict denylist, audit logging (`data-model.md` §1, §3–4, `contracts/rest-api.md` §1–4, §9) |
| `FR-026`–`FR-030`, `SC-008` | Separate `provisioning_jobs` vs. `field_iot_events` (`UNIQUE(watch_id, client_event_id)`), total blackout survival, pseudonymous-on-wire labeling, `Q2` single `10 min` `guide_referral` escalation (`research.md` §`R-14`, `data-model.md` §5–7, `contracts/rest-api.md` §5–6) |
| `FR-031`–`FR-034`, `SC-010` | Unchanged `sos`/`off_route` hard blocks, `409 CONFLICT_HANDOFF_REQUIRED` soft-gate disposition, extended Return/Transfer wipe, `Keep-the-Watch` immediate hotel hide (`data-model.md` §State Machines & PDPL Matrix, `contracts/rest-api.md` §7) |
| `FR-035`–`FR-036`, `SC-011`–`SC-012` | Hardware-neutral feasibility study comparing 2 architectures across 11 budgets + 5-gate External Readiness Register (`research.md` §`R-16`, `quickstart.md`, `data/PRE-DEMO-GATES.md`) |

---

## Testing & Quality Strategy

1. **Feature 001 Regression Suite (`SC-001`):** Run unmodified `npm test` (`watch-core` + 10 `backend` test suites) after every implementation slice.
2. **Watch-Core Unit Tests (`Vitest`):** All 4 pathways + exceptions, non-GPS completion (`SC-003`), `Q1` reversal window/dependency/immutability rules, `bounded-assistant.ts` read-only guarantee + Arabic benchmark (`SC-005`), graceful fallback (`SC-006`), `audio-guidance.ts` local key resolution + **4-category audio playback guard** (`neutral_ui_tone` & `neutral_ui_prompt` allowed without scholarly approval and never classified as religious content; `synthetic_test_placeholder` fixture-only and blocked in `pilgrimage_guidance`; `scholarly_approved_religious` blocked unless `approvalStatus === 'scholarly_approved'`), `wipeWatchDataV2`.
3. **Backend Integration & Security Matrix (`Vitest` + Fastify `inject`):** `6 roles × 6 flags` authorization matrix (`SC-009`), `draft_synthetic` promotion block (`SC-004`), `provisioning_jobs` vs. `field_iot_events` separation & retry dedupe (`SC-008`), `Q2` `10 min` single `guide_referral` escalation vs. manual-only `ritual_sequence_conflict`, `409 CONFLICT_HANDOFF_REQUIRED` soft-gate + `409 CONFLICT_OPEN_ALERT` hard-block + `Keep-the-Watch` non-hotel alert persistence (`SC-010`), zero raw audio / zero medical leaks.
4. **Offline Browser E2E (`Playwright`):** Dual-mode `/watch` map toggle & unmount, 6 quick controls, zero external requests (`SC-007`), `HIS` checkout provisioning, `HOS` allowlist/denylist UI gating, Mandatory Handoff modal.
5. **Explicit External-Validation Boundary:** Software tests **never** substitute for **Gate 1** (scholarly review), **Gate 2** (verified Makkah map + watch rendering), **Gate 3** (PDPL legal review), **Gate 4** (physical hardware bench/field validation & ASR noise testing), or **Gate 5** (CST radio/regulatory certification).

---

## Risks, Unresolved Technical Decisions & Assumptions Requiring Confirmation

### Key Technical Risks & Mitigations
- **SQLite migration safety:** Additive `schema-v2.sql` with guarded `ALTER TABLE` and separate `journey_alerts` avoids breaking Feature 001's `alerts` `CHECK` constraints.
- **Arabic intent matching variability:** Closed-domain normalization + synonym tables + fail-closed safety firewall guarantee predictable `SC-005` thresholds without generative hallucination.
- **Browser audio codec / autoplay restrictions:** Pre-recorded local clips + Web Audio chimes + visual transcripts ensure clear offline UX even when browser blocks autoplay.

### Unresolved Technical / External Decisions (Kept Open Intentionally)
- **Hardware architecture** (`Dual-Processor` vs. `Single-Processor Wearable SoC`) — open pending **Gate 4** (`D-049`).
- **Physical `Field IoT Channel` radio** (`LoRaWAN` vs. `LTE-M` vs. `NB-IoT` vs. hybrid) & physical provisioning transport (USB/BLE/Wi-Fi) — open pending **Gate 4 & Gate 5** (`D-048`).
- **Scholarly approval authority, jurisprudential expansion, verified Makkah map dataset/license, PDPL legal classification, commercial `D-019` policies** — open per [PRE-DEMO-GATES.md](../../data/PRE-DEMO-GATES.md).

### Approved Product Owner Planning Decisions (Finalized 2026-12-23)
1. **Ritual Correction Window (`Q1`):** Approved configurable default **`ritual_correction_window_seconds = 120`** (2 minutes). Preserves all five safety conditions: only the most recently confirmed step may be reversed; no subsequent dependent ritual transition may have occurred; deterministic `Ritual Rules Engine` validates the correction; original confirmation remains in immutable audit history; unsafe or uncertain corrections require authorized human assistance.
2. **Initial Arabic Evaluation Dataset (`Q3`):** Approved initial deterministic simulation dataset **`N_supported = 40`**, **`N_ruling = 20`**, **`N_mutation = 15`** with meaningful variations in Arabic phrasing and extensible structure for future expansion. Explicitly documented as **initial simulation acceptance fixtures ONLY** — not statistically sufficient evidence of real-world AI reliability, real-world ASR performance, or production readiness. All approved `SC-005` thresholds remain unchanged.
3. **Separate Journey Alert Tables:** Approved separate **`journey_alerts`** and **`journey_alert_dispositions`** entities preserving Feature 001's existing `alerts` schema and behavior without destructive changes or regressions.
4. **Experimental Local Audio Restrictions (`Gate 1`):** Approved experimental local audio assets strictly under these rules: neutral operational UI tones (`neutral_ui_tone`) and neutral operational UI prompts (`neutral_ui_prompt`) — plus clearly labeled `synthetic_test_placeholder` test assets — may be used in simulation; religious instructions, ritual guidance, and religious rulings MUST **never** be presented as approved content without qualified scholarly approval; unapproved religious audio MUST **not** be played as actual pilgrimage guidance; production religious audio requires Gate 1 scholarly approval and professionally reviewed recordings.
