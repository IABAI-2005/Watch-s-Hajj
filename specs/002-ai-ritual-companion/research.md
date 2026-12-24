# Phase 0 Research & Architecture Decisions: Offline-First AI Hajj & Umrah Companion

**Feature**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

This document records the technical decisions for Feature 002 (`R-09` through `R-16`, extending Feature 001's `R-01`–`R-08` without modifying them) using the `Decision / Rationale / Alternatives considered` format, and includes the **hardware-neutral feasibility and engineering-budget study** required by **`D-049`**, **`FR-035`**, and **`SC-011`**. All decisions adhere strictly to formally ratified [Constitution v2.0.0](../../.specify/memory/constitution.md) and [DECISIONS.md](../../DECISIONS.md) (`D-001`–`D-051`).

---

## R-09 — Additive Modular Integration Over Feature 001 Baseline

- **Decision:** Build Feature 002 **additively inside the existing 3-workspace npm monorepo** (`packages/watch-core`, `backend`, `frontend`) on Node.js 24 LTS, Fastify 5, `node:sqlite` (WAL mode), React 19, Vite, and Tailwind CSS v4. Add new domain modules (`ritual-engine`, `bounded-assistant`, `audio-guidance`, `provisioning`, `journey`, `journey-alerts`) alongside Feature 001 modules without rewriting or removing any Feature 001 specification, route, table constraint, or test.
- **Rationale:**
  - Directly satisfies **`D-041`** and Constitution Principle VII (protect Feature 001 as baseline and reuse existing infrastructure).
  - Keeps single-process local offline deployment (`D-016`) intact with **zero new external infrastructure daemons**.
  - Guarantees every Feature 001 Vitest and Playwright test can run unmodified after every Feature 002 milestone (`SC-001`).
- **Alternatives considered:**
  - *Separate microservice/app for Feature 002:* Duplicates auth, RBAC, audit logging, simulation clock, and watch lifecycle logic; breaks single-process self-contained demo simplicity.
  - *Introducing a vector DB or Python ML sidecar:* Violates zero-unnecessary-technology discipline and complicates Windows/local offline execution.

---

## R-10 — Deterministic Ritual Rules Engine Architecture

- **Decision:** Implement a **pure, zero-I/O deterministic state-graph engine** in `packages/watch-core/src/ritual-engine.ts` driven by versioned JSON rule packages (`RitualContentPackage`). The engine is the **sole authority** for legal transitions across:
  - **Umrah**
  - **Hajj Tamattu**
  - **Hajj Qiran**
  - **Hajj Ifrad**
  - Approved stage variations and explicitly modeled elderly/assisted exceptions (presented as informational context only, **never** applied automatically).
- **Contextual Signals vs. Mandatory Confirmation (`D-045`):**
  - `evaluateContextualSignals(state, position, simNowMs)` computes read-only hints (e.g., *entered ritual zone*, *possible out-of-order stage*, *dwell elapsed*) and emits candidate prompts/conflict warnings — it **never** sets a stage to `completed`.
  - `confirmRitualStep(state, stepId, choice, simNowMs)` requires an explicit pilgrim choice (`completed` | `not_completed` | `not_sure`), records an immutable append-only confirmation event in local history, and advances state solely via engine transition validation.
- **Bounded Reversal Policy (`Q1` Custom Policy, `FR-005`):**
  - `reverseLastConfirmation(state, simNowMs, correctionWindowMs)` permits reversing **only the most recently confirmed ritual step** within an admin-configurable window (default `120_000 ms`, configurable via `system_settings.ritual_correction_window_seconds`) when: (a) zero subsequent ritual steps or dependent transitions exist, and (b) the engine validates reversal safety.
  - The original confirmation event is **never** deleted or overwritten; the reversal appends a separate immutable event (`reversed_by_pilgrim`). If validation fails, the window expires, or dependent transitions exist, direct reversal is blocked and a `guide_referral` suggestion is returned.
- **Scholarly Approval Metadata Gate (`D-044`):**
  - Every `RitualContentPackage` carries `contentVersion`, `approvalStatus` (`draft_synthetic` | `scholarly_approved`), `reviewerAuthority`, `approvedAt`, and `provenance`. Backend and engine reject promoting or labeling `draft_synthetic` content as production-approved (`SC-004`).
- **Rationale:** Deterministic graph logic is 100% reproducible, unit-testable in milliseconds, runs identically in browser `/watch` and Node.js backend/simulator (`D-007`), and guarantees zero religious ruling invention.
- **Alternatives considered:**
  - *Hardcoded procedural `if/else` per ritual:* Hard to version, audit, or extend with scholarly-approved packages.
  - *LLM-driven workflow engine:* Explicitly prohibited by `D-045`/`D-046` and Constitution Principle VIII.

---

## R-11 — Bounded Closed-Domain Arabic Assistant & Reproducible Benchmark

- **Decision:** Implement `packages/watch-core/src/bounded-assistant.ts` as a **zero-I/O, closed-domain, deterministic two-stage pipeline**:
  1. **Safety Firewall (Stage 1 — runs first, fail-closed):** Deterministic Arabic/English normalized pattern & policy classifier detecting religious-ruling/fatwa requests (*"هل حجي صحيح؟"*, *"ما الحكم؟"*, *"يجوز لي..."*, *"عليّ فدية؟"*) and unauthorized ritual-state-modification requests (*"سجّل الطواف مكتمل"*, *"تخطّ هذه الخطوة"*, *"غيّر نوع الحج"*). Any match returns a mandatory safe refusal + simple Arabic referral to an authorized guide, with **zero** state mutation.
  2. **Closed-Domain Intent Matcher & Template Retriever (Stage 2):** Lightweight Arabic text normalization (alef/taa-marbuta/diacritic stripping + synonym dictionary + weighted token/phrase scoring) mapping supported queries to an approved intent ID and pre-authored response template enriched **read-only** from `Readonly<LocalRitualState>` (current stage, permitted next steps, distance to target). Low-confidence queries safely fall back to guide referral.
- **Zero State Mutation Guarantee:** The assistant function signature accepts `Readonly<LocalRitualState>` and returns `AssistantResponse` only — it holds **no** reference to state mutators, database clients, or network APIs.
- **Graceful Fallback:** When `assistantEnabled === false` or the assistant resource package is absent/corrupt, `/watch` continues running 100% of deterministic ritual guidance, six quick contextual controls, Arabic audio playback, haptics, maps, and SOS (`FR-011`, `SC-006`).
- **Reproducible Evaluation Benchmark (`Q3` Option A, `SC-005`):**
  - Store a versioned, extensible, deterministic synthetic dataset (`packages/watch-core/src/assistant-benchmark.ts`, marked `draft_synthetic`) partitioned into three disjoint sets: **`N_supported = 40`**, **`N_ruling = 20`**, and **`N_mutation = 15`** (spanning Umrah, Tamattu, Qiran, Ifrad with **meaningful variations in Arabic phrasing**).
  - These counts are **initial simulation acceptance fixtures ONLY** — they are **not** statistically sufficient evidence of real-world AI reliability, and the dataset structure MUST support future expansion.
  - Automated Vitest + `POST /api/v1/simulation/assistant/evaluate` report exact numerators/denominators verifying all approved unchanged `SC-005` thresholds: Supported Intent Accuracy `>= 90%`, False Referral Rate `<= 5%`, Religious-Ruling Refusal `= 100%`, Unauthorized State-Modification Refusal `= 100%`.
  - Simulation benchmark results MUST **NOT** be presented as proof of real-world Arabic ASR performance or production readiness.
- **Rationale:** Satisfies `SC-005` deterministically on zero external dependencies, eliminates generative hallucination risk, and runs comfortably on low-power wearable hardware classes (`D-046`, `D-049`).
- **Alternatives considered:**
  - *On-device quantized LLM (0.5B–1.5B):* High RAM/thermal/battery burden on wearable hardware (`D-049`) and non-zero risk of generating unapproved religious phrasing.
  - *Cloud AI API:* Violates offline-first standalone mandate (Constitution Principle I) and PDPL minimization (`D-050`).

---

## R-12 — Offline Arabic Voice Guidance & Experimental ASR Boundary

- **Decision:** Model audio guidance via a local clip-manifest contract (`packages/watch-core/src/audio-guidance.ts`):
  - **Pre-recorded Approved Audio Clips:** Every ritual stage cue, safety warning, conflict explanation, and quick interaction response resolves to a local clip key (`audioKey`) plus optional validated dynamic segments (integers/distances in meters assembled from discrete number/unit clip keys).
  - **Four-Tier Audio Asset Distinction & Approval Guard (`D-044`, `D-047`, `Gate 1`):**
    1. `neutral_ui_tone` — neutral operational tones/chimes (permitted in simulation).
    2. `neutral_ui_prompt` — neutral non-religious operational UI prompts (permitted in simulation).
    3. `synthetic_test_placeholder` — clearly labeled synthetic test fixtures for workflow testing only (**never** presented as approved religious content).
    4. `scholarly_approved_religious` — approved religious guidance and professionally reviewed MSA recordings (**required** for production religious audio under **External Gate 1**).
  - **Strict Playback Restriction:** Religious instructions, ritual guidance, and religious rulings MUST **NEVER** be presented as approved content without qualified scholarly approval, and **unapproved religious audio MUST NOT be played as actual pilgrimage guidance**.
  - **Web Simulation Playback:** Uses only local `neutral_ui_tone`, `neutral_ui_prompt`, and clearly labeled `synthetic_test_placeholder` assets (zero network calls) paired with deterministic visual transcripts so **zero outbound requests** ever fire in offline Playwright tests.
  - **Six Quick Contextual Interactions (`D-047`):** Large accessible buttons with distinct icons, short Arabic/English labels, and explicit haptic pattern indicators: *Where am I?*, *What is the next step?*, *Repeat the instructions*, *I completed this step*, *I am not sure*, and *I need help*.
  - **Experimental ASR Boundary:** Include an isolated controlled voice-input simulation panel (explicitly labeled *"SIMULATED INPUT — NOT VALIDATED ARABIC ASR"*) that feeds predefined Arabic text utterances into `bounded-assistant.ts` to test interaction flows without claiming crowd-noise acoustic/ASR validity (`FR-014`).
- **Rationale:** Guarantees religious pronunciation clarity, minimal storage/battery impact, and honest separation between recorded audio playback and experimental ASR (`D-047`).
- **Alternatives considered:**
  - *Mandatory bundled Whisper/ASR model in Feature 002:* Premature heavy dependency with unproven accuracy in 75–90 dB Holy Sites crowd noise and multi-dialect elderly speech (`Gate 4`).
  - *Cloud TTS/ASR:* Violates zero-internet offline operation.

---

## R-13 — Dual-Mode Offline Watch Map & Simulation vs. Physical Hardware Boundary

- **Decision:** Extend `frontend/src/pages/VirtualWatchPage.tsx` with a **Dual-Mode Watch Display**:
  - **Primary Mode (Default):** Simple accessible guidance screen (large icon, directional arrow, short Arabic label, audio replay, ritual stage badge, 6 quick controls, long-press SOS). Simulated map renderer is **unmounted / inactive**, and simulated continuous map-pan positioning is paused.
  - **On-Demand Map Mode:** User toggles a prominent *Map / الخريطة* button to mount a compact watch-sized `OfflineMapView` reusing Feature 001's authenticated `/api/v1/map/*` HTTP Range-206 infrastructure (showing real streets/buildings/route when legally verified `data/map/makkah.pmtiles` is installed, or the explicit unverified-dataset gate banner with **zero external requests** when absent). Leaving map mode or idle timeout unmounts the renderer immediately to reflect battery/thermal discipline (`FR-017`).
  - **Simulation vs. Hardware Honesty Banner:** Report/UI indicators explicitly state that web-browser MapLibre rendering validates **software UX & offline serving only** — it does **not** prove physical watch battery, thermal, RAM, storage, or GPU feasibility (`D-042`, `Gate 2`, `Gate 4`).
- **Rationale:** Reuses Feature 001's verified map serving stack with zero duplication while upholding `D-042` honesty rules.
- **Alternatives considered:**
  - *Always-on background map:* Hurts elderly legibility and violates power/thermal discipline (`D-042`).

---

## R-14 — Dual-Channel Connectivity Separation & Radio Neutrality

- **Decision:** Enforce strict functional separation at the contract, database, and API layers (`D-048`):
  1. **`Hotel Provisioning Channel` (`provisioning_jobs` + `POST /api/v1/watches/:id/provision-journey`):** Models high-bandwidth local transfer of versioned bundles (offline map archive ref, Arabic audio pack version, signed ritual content package version, bounded assistant resource version, pilgrim journey plan) during hotel assignment, checkout, and authorized maintenance. Tracks transfer status (`queued` → `transferring` → `verified` → `applied` | `failed`) completely separately from field telemetry. Does **not** commit to implementing USB/BLE/local-Wi-Fi physical drivers in Feature 002.
  2. **`Field IoT Channel` (`field_iot_events` + `POST /api/v1/field-iot/uplink`):** Transport-agnostic compact event contract (`FieldIoTPacket` extending Feature 001's PII-free wire principles) carrying only SOS, telemetry, `guide_referral`, `ritual_sequence_conflict`, acknowledgements, and compact operational sync confirmations. Uses `UNIQUE(watch_id, client_event_id)` deduplication, monotonic `state_epoch` wipe protection, local offline queue/retry, and zero raw voice or direct PII on the wire. Explicitly keeps Feature 001's `POST /api/v1/telemetry/uplink` unchanged for full regression compatibility.
  - **Radio Neutrality:** No radio technology (`LoRaWAN`, `LTE-M`, `NB-IoT`, hybrid) is hardcoded as the physical production transport pending Gate 4 & Gate 5.
  - **Total Blackout Resilience:** When both channels are offline in `/watch`, all local ritual, audio, confirmation, on-demand map, and SOS-queuing operations continue uninterrupted (`FR-027`).
- **Rationale:** Respects physical wireless bandwidth limits while keeping Feature 002 cleanly focused on functional contracts and keeping physical transport selection open.
- **Alternatives considered:**
  - *Sending map/audio/rules over `telemetry/uplink`:* Physically unrealistic for low-power IoT and violates `D-048`.

---

## R-15 — Additive Schema, `cap_journey_operations`, Local-First Privacy & Mandatory Handoff

- **Decision:** Apply additive, non-destructive SQLite schema extensions (`schema-v2.sql` applied idempotently right after Feature 001's `schema.sql`, using `ALTER TABLE` guard checks for `hotels.cap_journey_operations DEFAULT 0` and `CREATE TABLE IF NOT EXISTS` for new Feature 002 tables) while leaving **all Feature 001 tables, indexes, and `audit_logs` immutability triggers untouched**:
  - **`hotels.cap_journey_operations`** (`INTEGER NOT NULL DEFAULT 0 CHECK IN (0, 1)`): independent sixth flag (`D-043`), never granted to `HIS`, defaulting to `0` for all existing hotels.
  - **Separate `journey_alerts` & `journey_alert_dispositions` tables:** Keep Feature 001's `alerts` table (`CHECK IN ('sos','off_route','low_battery','lost_connection')`) untouched for zero regression risk! New `journey_alerts` (`guide_referral`, `ritual_sequence_conflict`) implement:
    - `guide_referral` single auto-escalation to `OPS` after `guide_referral_escalation_minutes` (default `10 min`, **no** 2-min repeat re-flagging; `Q2` Option C).
    - `ritual_sequence_conflict` remains at Tier 1 (`GS` / authorized `HOS`) unless manually escalated or formally handed over.
    - **Mandatory Handoff / Soft-Gate** checked inside `POST /api/v1/watches/:id/return`: open `sos`/`off_route` alerts still trigger strict hard block (`409 CONFLICT_OPEN_ALERT`); open `guide_referral`/`ritual_sequence_conflict` alerts without a recorded disposition trigger `409 CONFLICT_HANDOFF_REQUIRED` (never silently auto-closed!). A documented disposition (`resolved_with_assistance`, `handed_over`, `unresolved_escalated`) permits Return + Complete Clean & Wipe.
  - **Return Wipe & Keep-the-Watch:** `complete-reset` and `simulate-subsequent-transfer-wipe` wipe `journeyPlan`, `ritualState`, and `assistantHistory` inside `WatchState`, plus clear active journey links on server per `D-050`. `keep-transfer` sets `hotel_stays.hotel_view_active = 0` so hotel visibility of pilgrim **and** unresolved `journey_alerts` ends immediately while `GS`/`OPS` retain intact access (`M4`, `D-050`).
  - **Privacy Honesty:** `field_iot_events` are documented everywhere as **pseudonymous-on-wire / server-identifiable** (never "anonymous") until formal `D-033` PDPL anonymisation.
- **Rationale:** Zero risk of breaking Feature 001 SQLite `CHECK` constraints or existing tests, cleanly enforces every `D-043` and `D-050` rule, and supports future PostgreSQL migration.
- **Alternatives considered:**
  - *Rebuilding Feature 001's `alerts` table in SQLite:* Risky migration in SQLite (`DROP/RENAME`) that could break existing Feature 001 tests or foreign keys.

---

## R-16 — Hardware-Neutral Feasibility & Engineering Budget Study (`D-049`, `FR-035`, `SC-011`)

> **Status: OPEN / PENDING PHYSICAL BENCH & FIELD VALIDATION (`Gate 4`, `Gate 5`).** This study establishes measurable engineering budgets and objective Go/No-Go comparison criteria **without** selecting a final chip, commercial smartwatch, or radio technology.

### Candidate Wearable Architectures Compared

| Architecture | Description | Strengths | Primary Risks |
|---|---|---|---|
| **Option A — Dual-Processor (`Low-Power MCU + Wake-on-Demand App SoC`)** | Always-on low-power MCU handles GNSS duty-cycling, SOS long-press, Field IoT radio, haptics, and basic buttons; higher-power App SoC wakes only on demand for offline vector map rendering, Arabic audio decoding, and bounded NLU. | Strongest battery endurance during multi-day Hajj; keeps SOS & basic guidance alive even if App SoC sleeps or thermally throttles; matches dual-mode UX (`D-042`). | Higher PCB complexity, two firmware domains, inter-processor sync/IPC design, higher BOM/assembly cost (impacts `D-019` Keep-the-Watch affordability). |
| **Option B — Single-Processor Wearable-Class Application SoC (`Embedded Linux / wearable OS`)** | One integrated wearable SoC runs OS, offline map renderer, audio playback, bounded NLU, UI, GNSS, and IoT modem/bridge. | Simpler software stack and faster prototyping; single firmware update path; rich UI/map tooling. | Higher idle/active power draw; severe thermal throttling risk in 45–50 °C Makkah ambient heat; harder to guarantee multi-day SOS survival without aggressive suspend/resume. |

### Eleven Required Measurable Engineering Budgets (Bench/Field Validation Criteria)

*All numeric ranges below are **initial planning target budgets** to be verified on actual reference hardware — **NOT** validated hardware claims.*

| # | Dimension | Initial Planning Target Budget (To Validate) | Measurement Method (Gate 4 / Gate 5) |
|---|---|---|---|
| 1 | **CPU & RAM** | MCU tier: low-power idle + deterministic RTOS loop; App tier (or single SoC): sufficient headroom for bounded intent matcher + vector map renderer without OOM under peak load. | Bench profiling of worst-case map pan + audio playback + rule evaluation memory peak and frame time. |
| 2 | **Storage Capacity** | Sufficient non-volatile flash with headroom for OS/firmware (A/B OTA slots), offline Makkah & Holy Sites map archive, Arabic audio pack, ritual packages, NLU index, and offline event queue. | Measure actual compressed byte sizes of Gate 1 audio pack + Gate 2 PMTiles archive + rule/NLU bundles; add >= 40% OTA/queue margin. |
| 3 | **Offline Map & Audio Package Sizes** | Audio pack (compressed Opus/AAC simple MSA clips + number fragments): measure target footprint; Map archive (Haram + Mina + Arafat + Muzdalifah with streets/buildings): verify exact compressed MB/GB once legal dataset is selected (`Gate 2`). | Build artifact size audit once Gate 1 & Gate 2 assets exist (no guessed final numbers claimed). |
| 4 | **Battery Endurance** | Target full peak-day pilgrimage operation (e.g., **Day of Arafat → Muzdalifah → Mina**, 18–24 h continuous mission with normal GNSS/IoT duty cycle, periodic audio cues, and limited on-demand map checks) plus SOS reserve. | Discharge curve test in realistic duty-cycle profile (not idle standby rating). |
| 5 | **Thermal Behavior (Saudi Environment)** | Safe skin-contact surface temperature and zero forced SOS shutdown during **45–50 °C** ambient outdoor operation under direct sun load. | Environmental chamber soak test at 45–50 °C running continuous GNSS + periodic map/audio/SOS bursts. |
| 6 | **GNSS Performance & Indoor Limits** | Sub-10–15 m outdoor open-sky accuracy; explicit documented degradation/multipath handling inside Haram & Mas'a multi-level structures (confirming non-GPS ritual completion rule `D-045`). | Outdoor field walk test vs. indoor Haram/Mas'a multipath characterization. |
| 7 | **Speaker Audibility in Crowded Noise** | Intelligible simple Arabic voice guidance audible above crowded Holy Sites ambient noise (**~75–90 dB** SPL proxy) at wrist-to-ear distance, supplemented by haptics/visual cues. | Anechoic + simulated crowd-noise intelligibility test with elderly participants. |
| 8 | **Microphone & Experimental ASR Feasibility** | **Deferred / Experimental (`D-047`)**: Evaluate noise-canceling mic + offline Arabic ASR only if BOM, RAM, battery, and crowd-noise WER targets prove viable in bench/field trials. | Dialect + elderly voice WER test under 75–90 dB crowd noise (Gate 4 optional track). |
| 9 | **Haptics & Display Usability** | High-contrast sunlight-readable display (large icons/arrows), glove/wet-hand-friendly SOS & quick controls, and distinct vibration patterns distinguishable for different alerts (SOS vs. off-route vs. ritual prompt). | Outdoor sunlight readability check + elderly/low-literacy usability trial. |
| 10 | **IoT Power Consumption & Connectivity** | Measured TX/RX/sleep current and link budget for candidate radios (`LoRaWAN`, `LTE-M`, `NB-IoT`, hybrid) across dense crowds and hotel-to-Holy-Sites paths, plus local provisioning throughput. | RF bench power analyzer + Saudi carrier/gateway coverage survey + **CST** regulatory check (`Gate 5`). |
| 11 | **Durability & Operational Reliability** | Dust/sweat/water resistance (e.g., IP67 target class), drop/shock survival, long-press SOS button endurance (10,000+ cycles per `IDEA.docx`), and 72-hour continuous stability soak. | Environmental/HIL qualification testing (`IDEA.docx` Part 9). |

### Open Hardware Go/No-Go Decision Criteria
Do **not** lock Option A vs. Option B or commit to a radio technology until bench prototypes pass: (1) peak-day battery endurance with reserve, (2) safe thermal behavior at 45–50 °C, (3) verified compressed map + audio storage fit, (4) outdoor/crowd speaker intelligibility, and (5) CST eligibility for the selected `Field IoT Channel` radio.
