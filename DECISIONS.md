# Confirmed Decisions — Smart Pilgrim Watch

This file records **confirmed decisions only**, each with its reasoning and date. Unconfirmed items and unresolved tensions with [IDEA.docx](IDEA.docx) live under **Open Questions**.

## Decisions

### D-001 — Primary Target Customer: Saudi Ministry of Hajj and Umrah *(Revised by D-019)*
- **Date:** 2026-12-22
- **Status:** **Superseded in part by D-019** (retained for decision-log auditability).
- **Original Decision:** The target customer was set exclusively to the **Saudi Ministry of Hajj and Umrah**, with no hotel partner.
- **Revision Note:** Corrected by **D-019** on 2026-12-22. Both the **Saudi Ministry of Hajj and Umrah** and **hotels** remain in the intended stakeholder and business model. Do not assume a Ministry-only platform.

### D-002 — Phase 1 Scope: Software-Only Simulation Platform
- **Date:** 2026-12-22
- **Decision:** Phase 1 is **software only** and covers:
  - **Watch logic (simulated):** positioning, saved routes, arrow/vibration/sound guidance, deviation detection, long-press SOS, local storage and retry, battery status, outdated-route warning.
  - **Dashboard:** watch assignment, accommodation (data field), groups and assembly points, approved routes, last known location, battery and connection status, SOS acknowledge/resolve, off-route alerts.
  - **Platform:** alert engine with escalation, role-based access control (RBAC), audit log, daily reports, encryption, and data minimisation.
- **Out of Scope for Phase 1:** Physical hardware and firmware integration (separate later phase); cellular fallback (LTE-M / NB-IoT), crowd prediction, advanced ETA, smart route recommendation, and anomaly detection (later features).
- **Reasoning:** Selected during Round 1 (2B) to prove the full software, routing, SOS, and monitoring workflow before committing to hardware procurement, PCB design, or field trials.
- **Impact / Doc Tension:** Defers the physical hardware/firmware milestones (Months 2–4, 8–9) and field/CST gates in `IDEA.docx` Parts 8 and 10.6 to a later phase.
- **Clarification Note (D-019, D-023):** Phase 1 remains strictly software-only simulation; dashboard scope includes the adaptive modular Hotel Dashboard (reusing shared components) with multiple synthetic hotel capability profiles.
- **Extension Note (D-041):** Feature 001 (`001-phase1-simulation-platform`) remains preserved as a protected software-only simulation baseline. **Feature 002** extends software simulation with Hajj/Umrah ritual rules, bounded on-device NLU/retrieval, offline Arabic audio guidance, dual-mode offline watch maps, hotel journey provisioning, and a hardware-neutral feasibility study before physical hardware development.

### D-003 — Validation Strategy: Simulation First, Saudi Field Testing Later
- **Date:** 2026-12-22
- **Decision:** Phase 1 is validated entirely in **simulation**. Real-world field testing takes place in **Saudi Arabia** during the later hardware phase, after required regulatory approvals (e.g., CST) are obtained.
- **Reasoning:** Selected during Round 1 (3E), decoupling Phase 1 completion from seasonal dates and pre-approval hardware deployment.
- **Impact / Doc Tension:** Replaces the `IDEA.docx` Part 8 timeline assumptions (Nov 2026 start, Sep 2027 pilot) for Phase 1.
- **Reinforcement Note (D-041, D-049, D-051):** Feature 002 continues simulation-first validation; physical hardware laboratory testing, Saudi field testing, and applicable CST/regulatory approvals remain mandatory external gates before production or hardware deployment.

### D-004 — Watch Navigation & LoRaWAN Boundary (No On-Watch Map Tiles)
- **Date:** 2026-12-22
- **Decision:** The watch determines its position via GNSS without internet and guides the pilgrim along **pre-loaded waypoint routes** (no map tiles required on the watch). Phase 1 tests this with simulated location data. **LoRaWAN** carries only telemetry, SOS, and small commands.
- **Reasoning:** Selected during Round 1 (4C+D) to respect LoRaWAN Class A bandwidth constraints (`IDEA.docx` Part 3.4, ~10–20 byte payloads) while preserving standalone offline navigation.
- **Impact / Doc Tension:** Contradicts `IDEA.docx` Parts 2.1, 3.3, and 7.1 where on-watch OpenStreetMap MBTiles/vector tiles and "old map warning" were listed; Phase 1 uses an **outdated-route warning** instead (D-002).
- **Status Note (D-042, D-048):** **Superseded in part by D-042 and D-048 for Feature 002+.** Feature 001 baseline remains unchanged (`no on-watch map tiles`, simulated LoRaWAN boundary). For Feature 002+, the watch adopts a **Dual-Mode Offline Watch Map** (simple primary cues + on-demand offline real geographic map; **D-042**) and a **Dual-Channel Connectivity Architecture** separating the high-bandwidth `Hotel Provisioning Channel` from a transport-agnostic `Field IoT Channel` (without prematurely locking to LoRaWAN, LTE-M, or NB-IoT; **D-048**).

### D-005 — Two-Tier SOS Response & Escalation Chain
- **Date:** 2026-12-22
- **Decision:**
  - **Tier 1:** Assigned **group supervisor**.
  - **Tier 2:** **Ministry-designated operations room**, escalated automatically if Tier 1 does not acknowledge within **3 minutes**.
  - Phase 1 simulates both roles.
- **Reasoning:** Selected during Round 1 (5B) to satisfy the human-in-the-loop requirement in `IDEA.docx` Parts 1.4 and 2.3.
- **Status Note (D-021):** **Extended / superseded in part by D-021.** Tier 1 is no longer restricted solely to the Group Supervisor; it is now configurable per hotel/group agreement (`Supervisor-only`, `Hotel-only` for SOS-enabled hotels, or `Co-Tier 1` with first-to-acknowledge ownership lock). The 3-minute escalation to Tier 2 (Ministry Operations Room) is preserved.

### D-006 — Role-Based Access Control (4 Roles)
- **Date:** 2026-12-22
- **Decision:** Phase 1 enforces four roles:
  1. **Group Supervisor (Tier 1):** sees and acts on assigned group(s) only.
  2. **Operations Room Operator (Tier 2):** sees all groups; handles SOS and escalated alerts.
  3. **System Admin:** manages users, watches, approved routes, and views the audit log.
  4. **Ministry Viewer:** read-only access to reports and summary metrics only, with **no personal data**.
- **Reasoning:** Confirmed during Round 2 (6E) to replace per-hotel tenancy from `IDEA.docx` Part 2.2 with Ministry-aligned access boundaries.
- **Status Note (D-020, D-024):** **Extended by D-020 and D-024.** RBAC is expanded from 4 to 6 roles by adding `Hotel Inventory Staff` and `Hotel Operations Staff` governed by per-hotel capability flags. `Operations Room Operator` retains platform-wide oversight across all hotels; `System Admin` manages hotels and capability profiles without SOS/medical access; `Ministry Viewer` sees cross-hotel aggregate metrics only (no PII).

### D-007 — Dual Watch Simulation Sharing One Logic Core
- **Date:** 2026-12-22
- **Decision:** Phase 1 provides **both** an interactive **Virtual Watch UI** (for hands-on demos and single-pilgrim testing) and a **Scenario Simulator** (for automated multi-pilgrim runs such as 50-pilgrim stress/edge-case tests), **sharing the same watch logic**.
- **Reasoning:** Confirmed during Round 2 (7C) so interactive demonstrations and automated scenario verification cannot drift in behaviour.

### D-008 — Privacy Baseline: Saudi PDPL, Consent-Gated Medical Fields, Synthetic Data Only
- **Date:** 2026-12-22
- **Decision:**
  - **Saudi PDPL** is the design baseline (Egypt Law 151 of 2020 from `IDEA.docx` Part 4.2 is not part of Phase 1 scope).
  - Profile fields follow `IDEA.docx` Part 4.1: name, passport/ID (encrypted at rest, never in LoRaWAN payload), group/accommodation info, plus optional **consent-gated** blood type and chronic illnesses (visible only during active SOS or to authorised operations roles).
  - Phase 1 uses **synthetic data only**.
  - **Legal review is required** before any real pilgrim data is used.
- **Reasoning:** Confirmed during Round 2 (8E) to align with the Saudi Ministry of Hajj and Umrah and Saudi-based hotel operations (D-001, revised by D-019) while keeping Phase 1 safe for simulation and demos.
- **Clarification Note (D-022, D-024):** Medical fields must **never** be exposed through hotel accounts (including during active SOS) and remain restricted to explicitly authorized Ministry operational roles; sensitive-data access is audit-logged; post-stay personal data is immediately separated from hotel views upon watch return/reset or ownership transfer.
- **Extension Note (D-050):** Extended for Feature 002 ritual and AI assistant data with local-first storage, no raw pilgrim voice uploads by default, clear legal distinction between pseudonymous-on-wire / server-identifiable summaries (never described as anonymous while server-linkable) and anonymized records, explicit separation of operationally necessary vs. optional data collection, and formal PDPL legal review covering ritual and journey data before any real personal data is processed.

### D-009 — SOS Trigger, Non-Cancellation, Escalation & Alert Policy
- **Date:** 2026-12-22
- **Decision:**
  - **Trigger:** SOS is triggered by **long press only**, with **no extra on-screen confirmation step**.
  - **No pilgrim cancellation:** A pilgrim cannot cancel an SOS once triggered; only a Tier 1 or Tier 2 user can close it (including classifying it as a **false alarm**).
  - **SOS escalation:** Unacknowledged SOS escalates to Tier 2 after **3 minutes**, then is **re-flagged every 2 minutes** until acknowledged.
  - **Non-SOS alerts:** Unacknowledged **off-route alerts** escalate to Tier 2; **low-battery** and **lost-connection** alerts do **not** escalate to Tier 2.
- **Reasoning:** Confirmed during Round 2 (9B) to minimise friction for distressed/elderly pilgrims and guarantee human closure of every alert.
- **Impact / Doc Tension:** Contradicts `IDEA.docx` Part 5.2, which proposed an "on-screen confirmation before sending" to mitigate accidental SOS presses; D-009 removes that confirmation step in favour of long press + human closure/false-alarm logging.
- **Clarification Note (D-021):** Preserves long-press SOS, no confirmation step, no pilgrim cancellation, 3-minute escalation, 2-minute re-flag interval, and human-only closure, while extending Tier 1 acknowledgement/closure to authorized `Hotel Operations Staff` under `Hotel-only` or `Co-Tier 1` routing with first-to-acknowledge single-owner lock.

### D-010 — Phase 1 Acceptance Criteria & Evaluators
- **Date:** 2026-12-22
- **Decision:** Evaluators are the **project team first**, followed by a **demonstration to the Saudi Ministry of Hajj and Umrah**. Phase 1 succeeds when:
  - Every simulated SOS reaches the dashboard — including after offline periods — with **no loss and no duplicates**.
  - When connected, an SOS appears on the dashboard within **30 seconds**.
  - Escalation fires correctly at **3 minutes**.
  - Being **30 m off route for 60 seconds** raises an off-route alert; **5 seconds** off route does not.
  - A **50-pilgrim scenario** runs without data loss.
  - Role-access (RBAC) tests pass and the **audit log is complete**.
- **Reasoning:** Defined during Round 2 (10) to give Phase 1 objective, testable pass/fail criteria before advancing to hardware and field testing.
- **Clarification Note (D-023, D-024):** Phase 1 RBAC tests and Ministry demonstration also verify multiple synthetic hotels with distinct capability profiles, actual hotel-user `role × capability` permissions, and strict cross-hotel isolation.

### D-011 — Bilingual Interface: Arabic (RTL) and English
- **Date:** 2026-12-22
- **Decision:** Phase 1 supports **Arabic (RTL)** and **English**.
- **Reasoning:** Confirmed during Round 2 (10) for evaluation by both the team and the Saudi Ministry of Hajj and Umrah.

### D-012 — Simulated Notifications & External Integration Boundary
- **Date:** 2026-12-22
- **Decision:**
  - Phase 1 uses **in-app simulated notifications** for SMS, push, and voice, recorded in a **notification log**.
  - Pilgrim records may include an **optional external reference ID** field for future Nusuk / official RFID bracelet integration.
  - **No live external integrations** are required in Phase 1.
- **Reasoning:** Confirmed during Round 3 (11C) to demonstrate escalation and alert workflows cleanly without external dependencies or live credentials.

### D-013 — Fully Offline Real Geographic Map of Makkah & Holy Sites (Dashboard)
- **Date:** 2026-12-22
- **Decision:**
  - The Ministry dashboard must use a **real geographic map** of **Makkah and the Holy Sites** showing actual streets, buildings, and landmarks (**not** a schematic map).
  - Required coverage: **Haram area, Mina, Arafat, and Muzdalifah**.
  - Must run **fully offline** during the demo using **locally stored map data**, with **no dependency on live online map tile services**.
  - Must display synthetic pilgrim locations, routes, and alerts.
  - Map data must be **legally reusable** and comply with its **licensing and attribution requirements**.
- **Reasoning:** Confirmed during Round 3 (12A modified) to deliver a credible, offline-capable Ministry demonstration while respecting map licensing (`IDEA.docx` Part 5.3).

### D-014 — Simulated Watch Commands & Route Sync (No Real LoRaWAN RF)
- **Date:** 2026-12-22
- **Decision:** Phase 1 simulates:
  - **Route switching** (selecting among pre-loaded waypoint routes),
  - **Reporting interval / duty-cycle changes**,
  - **Ping / status requests**, and
  - A **route synchronization** action (representing pre-loading approved routes and clearing outdated-route warnings).
  - **No actual LoRaWAN radio transmission** is required in Phase 1.
- **Reasoning:** Confirmed during Round 3 (13A). Keeps simulated commands aligned with LoRaWAN small-command constraints (D-004). Note: *remote disable* for lost/stolen watches (`IDEA.docx` Part 5.2) is deferred to a later phase.
- **Extension Note (D-043, D-048):** For Feature 002+, large resource delivery (offline maps, Arabic audio packs, signed ritual-rule packages, NLU resources, journey plans) uses the separate **`Hotel Provisioning Channel`**, while small operational messages/SOS/alerts/permitted commands use the transport-agnostic **`Field IoT Channel`**. `HIS` checkout provisioning is extended strictly to selecting approved journey templates and non-religious preferences (**D-043**).

### D-015 — Non-SOS Alert Closure, System Admin Limits & Watch Reassignment
- **Date:** 2026-12-22
- **Decision:**
  - **Off-route alerts** require **human acknowledgement and closure**, even if the pilgrim returns to the route.
  - **Low-battery** and **lost-connection** alerts may **auto-clear** when the condition recovers, with **all state transitions logged**.
  - **System Admin** **cannot** handle SOS cases or access medical fields.
  - **Watch reassignment** preserves historical records and tracks under the **original pilgrim's identity**.
- **Reasoning:** Confirmed during Round 3 (14B) to maintain accountability on safety alerts, enforce least-privilege access, and keep pilgrim audit histories intact.
- **Clarification Note (D-020, D-022, D-024):** System Admin manages hotel profiles and capabilities without inheriting SOS handling or medical-data access; original-pilgrim track ownership is reinforced by immediate post-stay personal-data separation at the hotel boundary.

### D-016 — PDPL Workflows, Daily Reports & Self-Contained Hosting
- **Date:** 2026-12-22
- **Decision:**
  - Include **synthetic consent and revocation workflows**, **configurable retention policies**, and **manual deletion / anonymisation actions** (PDPL design demonstration).
  - **Daily reports** include aggregate operational metrics and **CSV export**; **PDF export** is optional if it does not delay core functionality.
  - Phase 1 runs **locally or on a self-contained demo server**, with **no mandatory cloud hosting**.
- **Reasoning:** Confirmed during Round 3 (15A modified) to keep Phase 1 low-cost, legally aligned, and easy to demonstrate offline.

### D-017 — Virtual Watch UI Accessibility & Bilingual Labels
- **Date:** 2026-12-22
- **Decision:** The Virtual Watch UI supports **Arabic and English labels** alongside **clear visual symbols and directional cues**, and **must not rely on text alone**.
- **Reasoning:** Confirmed during Round 3 (Virtual Watch UI note) to preserve the elderly/illiterate usability principle (`IDEA.docx` Part 1.4) while remaining legible during bilingual demos.
- **Extension Note (D-047):** Extended for Feature 002 with mandatory **pre-recorded, professionally reviewed simple Modern Standard Arabic offline audio guidance**, limited dynamic pronunciation for numbers/distances, large controls/icons/haptics, and 6 quick contextual interactions. Offline Arabic ASR remains an experimental future hardware-feasibility gate.

### D-018 — Cross-Cutting Priorities & IDEA Traceability Rule
- **Date:** 2026-12-22
- **Decision:**
  - Prioritise **legal compliance, safety, low cost, and maintainable architecture**.
  - **Every feature and requirement from [IDEA.docx](IDEA.docx) must remain accounted for** — nothing is silently removed or downgraded; superseded or deferred items are explicitly documented.
- **Reasoning:** Confirmed during Round 3 ("Important Constraints").

### D-019 — Hybrid Stakeholder Model & Hotel-Managed Watch Inventory (with Optional Keep-the-Watch)
- **Date:** 2026-12-22
- **Decision:**
  - **Stakeholders:** Both **hotels** and the **Saudi Ministry of Hajj and Umrah** remain part of the intended stakeholder and business model (supersedes the "no hotel partner" clause of D-001).
  - **Primary distribution model (Option C — Hotel-Managed Watch Inventory):** Hotels maintain a pool of watches. Each watch is assigned to a specific hotel, then temporarily assigned to a pilgrim staying at that hotel. After the pilgrim's stay or journey ends, the watch is normally **returned to the hotel, cleaned/reset, and reassigned** to another pilgrim.
  - **Optional secondary model (Keep-the-Watch):** If manufacturing and procurement costs are sufficiently low, the business may allow a pilgrim to keep the watch instead of returning it (e.g., via a package or separate pricing arrangement). **Final pricing, ownership, and eligibility policies are NOT yet decided.**
  - **Required data-model distinctions:** The system architecture and data model must explicitly distinguish:
    1. Hotel-owned or hotel-managed inventory (without locking ownership to one commercial party yet).
    2. Watch-to-hotel assignment.
    3. Temporary watch-to-pilgrim assignment.
    4. Watch return, cleaning/reset, and reassignment history.
    5. Permanent ownership transfer / keep status (when applicable).
    6. **Secure data separation and personal-data deletion** when a watch changes users.
- **Reasoning:** Business-model correction issued after discovery summary on 2026-12-22 to reflect real-world hotel-based watch distribution while preserving flexibility for a future low-cost Keep-the-Watch option.
- **Impact on Earlier Decisions:**
  - **D-001:** Revised (hotels restored alongside the Ministry).
  - **D-002:** Watch-assignment and accommodation scope now carries explicit hotel-pool, return/reset, and keep-status lifecycle modeling (exact Phase 1 UI depth vs. data-model support flagged under Open Questions).
  - **D-005 & D-006:** Resolved by **D-020**, **D-021**, **D-022**, and **D-024** (two hotel roles + per-hotel capability flags, configurable Tier 1 SOS routing with first-to-acknowledge lock, medical data prohibited for hotels, strict cross-hotel isolation).
  - **D-008 & D-016:** Reinforced — watch return/reset (or any transfer to a different person) triggers secure data separation and device personal-data wipe, while same-pilgrim Keep-the-Watch ownership transfer ends hotel access/operational association without automatically wiping the current pilgrim's data (continued storage remains subject to consent, privacy, retention, and deletion requirements; see D-024).
  - **D-010:** Acceptance criteria (RBAC tests, audit log, Ministry demo) remain valid; if a Hotel role/tenant scope is added, RBAC isolation tests must cover cross-hotel boundaries too.
  - **D-015:** Reinforced — reassignment history remains bound to the original pilgrim's identity, extended with return/reset and permanent ownership-transfer states.
- **Resolution Note (D-020–D-024):** Hotel RBAC roles, configurable Tier 1 SOS routing, hotel data-access boundaries, adaptive Phase 1 Hotel Dashboard scope, and cross-hotel / post-stay isolation are settled by **D-020 through D-024**. Commercial policies (watch ownership, pricing, deposits, Keep-the-Watch eligibility, and post-transfer lifecycle) remain **Open**.
- **Extension Note (D-050):** Feature 002 extends Watch Return Wipe, Keep-the-Watch separation, and subsequent user-transfer wipe to cover pilgrim journey plans, ritual state, and local assistant interaction history, without altering the 6 required `D-019` distinctions or open commercial policies.

### D-020 — Hotel RBAC Roles & Per-Hotel Configurable Capabilities (Q16B)
- **Date:** 2026-12-22
- **Decision:**
  - Extends **D-006** from 4 to **6 roles** by adding two dedicated hotel roles: **`Hotel Inventory Staff`** and **`Hotel Operations Staff`**.
  - Operational capabilities are configured **independently for each hotel** to support heterogeneous partnership agreements (*Inventory-only*, *Partially integrated*, *Monitoring-enabled*, *SOS-enabled*) within one shared platform.
  - **`Hotel Inventory Staff`** is strictly limited to watch-pool inventory, temporary assignment, return, cleaning/reset, reassignment history, and Keep-the-Watch status; it must **never** inherit monitoring, location, or SOS permissions simply because the hotel has those capabilities enabled.
  - **`Hotel Operations Staff`** can exercise **only** the operational capabilities explicitly enabled for their hotel.
- **Reasoning:** Approved in Round 4 (Q16B) to support different hotel partnership levels in one codebase while enforcing separation of duties and least-privilege access inside monitoring- and SOS-enabled hotels.

### D-021 — Configurable Tier 1 SOS Routing & First-to-Acknowledge Ownership Lock (Q17B)
- **Date:** 2026-12-22
- **Decision:**
  - Extends **D-005** and **D-009** to support configurable Tier 1 SOS routing per hotel/group agreement: **`Supervisor-only`**, **`Hotel-only`** (for SOS-enabled hotels), and **`Co-Tier 1`**.
  - SOS reception, acknowledgement, and response responsibilities are **never** automatically assigned to every hotel.
  - In **`Co-Tier 1`** mode, both authorized Tier 1 parties receive the SOS alert; the **first human acknowledgement** establishes a **single accountable owner**, recorded in the audit log.
  - If nobody acknowledges within **3 minutes**, the alert escalates to Tier 2 (`Ministry Operations Room`).
  - Preserves the **2-minute** re-notification/re-flag interval and **human-only closure** requirements (D-005, D-009).
  - Unauthorized hotels or users are strictly prevented from acknowledging or closing SOS alerts.
- **Reasoning:** Approved in Round 4 (Q17B) to accommodate independent guests, group-supervised pilgrims, and joint hotel + supervisor agreements while keeping emergency accountability unambiguous.

### D-022 — Capability-Based Hotel Data Access & Strict Medical-Data Prohibition (Q18B)
- **Date:** 2026-12-22
- **Decision:**
  - Applies **granular capability-based access** to hotel accounts: hotels access only the operational data required by their explicitly authorized responsibilities (inventory and device status by default; live location, route status, and off-route alerts for currently staying pilgrims only when explicitly enabled).
  - **Medical data (blood type, chronic illnesses) must NEVER be exposed through hotel accounts, including during active SOS incidents.**
  - Medical data remains restricted to explicitly authorized Ministry operational roles, subject to consent and Saudi PDPL requirements (D-008).
  - All sensitive-data access is recorded in the audit log.
- **Reasoning:** Approved in Round 4 (Q18B) to enforce Saudi PDPL data minimisation and eliminate health-data exposure through hotel accounts.

### D-023 — Adaptive Modular Hotel Dashboard in Phase 1 (Q19A)
- **Date:** 2026-12-22
- **Decision:**
  - Phase 1 builds **one adaptive modular Hotel Dashboard** using shared platform components (no separate software implementation per hotel).
  - **Inventory and lifecycle management** (D-019) is always available for every hotel.
  - **Monitoring and SOS modules** appear and function **only** when explicitly enabled for that hotel.
  - The Phase 1 demonstration includes **multiple synthetic hotels with different capability profiles** (e.g., *Inventory-only*, *Partially integrated / Monitoring-enabled*, *SOS-enabled*).
  - Phase 1 testing explicitly verifies actual hotel-user permissions (`role × capability`) and cross-hotel isolation.
- **Reasoning:** Approved in Round 4 (Q19A) to demonstrate heterogeneous hotel operational models live in the Ministry demo while keeping code maintainable through shared components.

### D-024 — Strict Cross-Hotel Isolation, Immediate Post-Stay Separation & Continuous Ministry Oversight (Q20A)
- **Date:** 2026-12-22
- **Decision:**
  - Enforces **strict hotel-to-hotel isolation**: a hotel must never access another hotel's watches, pilgrims, routes, alerts, or operational records.
  - **Watch return and reassignment:** When a pilgrim returns a watch to the hotel for preparation/reassignment to another pilgrim, **immediately separates** the previous pilgrim's personal data from the hotel's operational view and **securely wipes all previous pilgrim personal data from the simulated watch**; the hotel retains only non-PII inventory and lifecycle metadata (watch ID, checkout/return/reset timestamps, device status/condition).
  - **Keep-the-Watch ownership transfer (same pilgrim):** When the current pilgrim permanently keeps the watch, the watch leaves the hotel's inventory and hotel-management boundary and the hotel's access to the pilgrim's personal data and operational association with the watch **immediately ends** (the hotel retains only non-PII inventory/transfer metadata). **Do NOT automatically wipe the current pilgrim's personal data from the watch** merely because ownership changes from the hotel-managed pool to that same pilgrim. Any continued storage of personal data on the personally owned watch remains subject to applicable consent, privacy, retention, and deletion requirements. If the watch is **subsequently transferred to another person**, a secure user-change and data-wipe process must apply.
  - Historical pilgrim tracks and personal incident records remain associated with the **original pilgrim** (D-015) and accessible only to authorized Ministry/audit roles.
  - **`Operations Room Operator`** retains continuous **platform-wide operational oversight** across all hotels, groups, watches, and alerts regardless of each hotel's participation level.
  - **`Ministry Viewer`** remains restricted to aggregate reports and summary metrics without PII (D-006).
  - **`System Admin`** retains administrative responsibilities (including managing hotels and per-hotel capability profiles) without inheriting SOS handling or medical-data access (D-015).
- **Reasoning:** Approved in Round 4 (Q20A) to ensure the strongest cross-hotel and post-stay PDPL isolation while guaranteeing unbroken central Ministry safety oversight.
- **Extension Note (D-050):** Post-stay separation and cross-hotel isolation also govern Feature 002 journey plans, minimized ritual-stage summaries, `guide_referral` / `ritual_sequence_conflict` alerts, and `provisioning_jobs`. Keep-the-Watch immediately terminates hotel access without silently discarding unresolved alert records.

### D-025 — Off-Route Escalation Default Timeout & Tier 1 Routing (Spec Q1A)
- **Date:** 2026-12-22
- **Decision:**
  - Admin-configurable off-route escalation timeout is seeded to a **5-minute default** (distinct from the 3-minute SOS timer).
  - Unacknowledged **off-route alerts** reuse the same configurable Tier 1 routing as SOS (`Supervisor-only`, `Hotel-only` for hotels with `route_compliance_off_route` enabled, or `Co-Tier 1` with atomic first-to-acknowledge ownership lock and unauthorized rejection), escalating to Tier 2 (`Operations Room Operator`) if unacknowledged past the timeout.
  - Preserves explicit human-only acknowledgement and closure even if the pilgrim returns to the route (**D-009**, **D-015**, **D-021**; `spec.md` `FR-016`).
- **Reasoning:** Approved during `speckit-specify` clarification (Q1A) to give Tier 1 responders more breathing room than SOS while keeping alert routing and ownership logic consistent and auditable.

### D-026 — Consent-Gated Medical-Field Access Restricted Strictly to Operations Room Operator (Spec Q2A)
- **Date:** 2026-12-22
- **Decision:**
  - During an active SOS (and across the platform), access to consent-gated medical fields (`blood type`, `chronic illnesses`) is restricted strictly to **`Operations Room Operator` only** (Ministry Operations Room), subject to explicit consent and Saudi PDPL.
  - All hotel accounts, `Group Supervisor`, `System Admin`, and `Ministry Viewer` are excluded.
  - Every access to sensitive personal or medical data is recorded in the audit log (**D-008**, **D-022**; `spec.md` `FR-031`, `SC-006`).
- **Reasoning:** Approved during `speckit-specify` clarification (Q2A) to maintain the strictest PDPL least-privilege boundary for pilgrim health data.

### D-027 — Phase 1 Independently Toggleable Per-Hotel Capability Flags (Spec Q3A)
- **Date:** 2026-12-22
- **Decision:** Defines **5 independently toggleable Phase 1 per-hotel capability flags** on top of the always-on inventory/lifecycle baseline:
  1. `device_health` — battery, connection, and sync status visibility.
  2. `live_location` — live last-known location visibility for currently staying pilgrims.
  3. `route_compliance_off_route` — active route compliance and off-route alert visibility/handling.
  4. `sos_awareness_readonly` — read-only SOS awareness notification without acknowledgement/closure authority.
  5. `sos_response` — Tier 1 SOS acknowledgement/closure authority when configured as `Hotel-only` or `Co-Tier 1`.
  - Preserves independent per-hotel configurability; *Inventory-only*, *Partially integrated*, *Monitoring-enabled*, and *SOS-enabled* remain illustrative profiles rather than a fixed preset enum (**D-020**, **D-023**; `spec.md` `FR-019`, `SC-006`).
- **Extension Note (D-043):** Feature 002 adds a **sixth independently toggleable per-hotel capability flag**: **`cap_journey_operations`** (`DEFAULT 0` for all existing hotels, independent of the five existing flags, never granted to `HIS`). It governs only the exclusive allowlisted active-journey operational actions for `HOS`. Feature 001 baseline remains unchanged.
- **Reasoning:** Approved during `speckit-specify` clarification (Q3A) to support any *partially integrated* hotel agreement cleanly in Phase 1.

### D-028 — Phase 1 Configurable Default Simulation Thresholds (Spec Q4A)
- **Date:** 2026-12-22
- **Decision:** Seeds the following admin-configurable Phase 1 default simulation thresholds (supporting an accelerated simulation clock for demos and automated tests):
  - SOS long-press duration: **3 seconds**.
  - Low-battery alert threshold: **20%**.
  - Lost-connection alert threshold: **15 minutes** (3× normal reporting interval).
  - Outdated-route warning threshold: **30 days** (or route version mismatch).
  - Duty-cycle reporting intervals: **5 minutes (normal) / 30 seconds (SOS) / 60 minutes (standby)**.
  - Synthetic PDPL retention default: **90 days**.
  - All thresholds remain admin-configurable settings, not hardcoded constants (**D-002**, **D-008**, **D-009**, **D-014**, **D-016**; `spec.md` `FR-030`).
- **Reasoning:** Approved during `speckit-specify` clarification (Q4A), grounded in `IDEA.docx` baseline examples with accelerated simulation clock support for repeatable demos/tests.

### D-029 — Watch Command, Route Synchronization & Audit-Log Export Permissions (Spec Q5B)
- **Date:** 2026-12-22
- **Decision:**
  - Simulated watch commands (`route switching`, `reporting interval / duty-cycle changes`, `ping / status requests`) and **Route Synchronization** may be triggered by **`Operations Room Operator`** and **`System Admin`** only.
  - **`Hotel Inventory Staff`** may trigger **Route Synchronization** strictly during checkout/reset for watches within their own hotel pool; **`Group Supervisor`** does not directly issue watch commands.
  - **`System Admin`** is permitted to export the **Audit Log** as **CSV**, and every audit-log export itself MUST be recorded in the audit log (**D-006**, **D-014**, **D-015**, **D-020**, **D-024**; `spec.md` `FR-022`).
- **Reasoning:** Approved during `speckit-specify` clarification (Q5B) to preserve tighter operational command control while allowing auditable administrative log exports.
- **Extension Note (D-043):** For Feature 002+, `HIS` checkout/reset provisioning is extended strictly to selecting an `ADM`/`OPS`-approved journey template, configuring permitted non-religious preferences, and initiating `Hotel Provisioning Channel` sync (without creating/editing religious rules or gaining monitoring/location/SOS/ritual-progress access). `HOS` may execute only the exclusive allowlisted active-journey operational actions when `cap_journey_operations = 1` is enabled for the hotel.

### D-030 — SOS Tier 2 Override, Manual Escalation & Repeat-Press Deduplication (Clarify Q1A)
- **Date:** 2026-12-22
- **Decision:**
  - Tier 1 may **manually escalate** an acknowledged SOS to Tier 2 at any time.
  - `Operations Room Operator` (Tier 2) may **intervene/take over and close** any active or acknowledged SOS with an audit-logged reason.
  - Repeat long-press SOS activations while an SOS incident is already open append a timestamped follow-up event to the **existing active incident** rather than creating a duplicate incident (**D-009**, **D-021**; `spec.md` `FR-013`, `FR-014`).
- **Reasoning:** Approved during `speckit-clarify` (Q1A) to guarantee central Ministry safety override and prevent duplicate incident clutter while preserving single-owner auditability.

### D-031 — Off-Route Single Escalation, Duplicate Suppression & Missing-Tier-1 Fallback (Clarify Q2A)
- **Date:** 2026-12-22
- **Decision:**
  - Unacknowledged off-route alerts escalate **once** to Tier 2 at the configured timeout (default **5 minutes**) **without** 2-minute SOS-style repeat re-flagging.
  - Repeated deviations while an off-route alert is already open attach updated coordinates/events to the **existing open alert** rather than creating duplicates.
  - If the configured Tier 1 responder is absent or lacks `route_compliance_off_route`, the alert routes **immediately to Tier 2 (`Operations Room Operator`)** with the fallback audit-logged (**D-025**, **D-027**; `spec.md` `FR-016`).
- **Reasoning:** Approved during `speckit-clarify` (Q2A) to prevent orphaned safety alerts and duplicate alert flooding while keeping off-route urgency distinct from emergency SOS.

### D-032 — Watch Return/Transfer Active-Alert Guards, Two-Step Reset & Kept-Watch Transfer Test (Clarify Q3A)
- **Date:** 2026-12-22
- **Decision:**
  - **Watch Return** and **Keep-the-Watch** ownership transfer are **blocked** while an open SOS or off-route alert exists for the watch.
  - Watch return follows a **two-step workflow**: (1) Return moves the watch to `Returned / Pending Reset` and immediately removes previous pilgrim PII from the hotel's operational view; (2) an explicit **Complete Clean & Wipe** action securely wipes the simulated watch and moves it to `Available`.
  - Phase 1 exposes a **`Simulate Subsequent User Transfer & Wipe`** action on `Ownership Transferred / Kept` watches to verify subsequent user-change wipe behaviour (**D-019**, **D-024**; `spec.md` `FR-025`, `FR-026`, `SC-007`).
- **Reasoning:** Approved during `speckit-clarify` (Q3A) to prevent abrupt unlinking during active emergencies and make every lifecycle rule directly demonstrable and testable.
- **Extension Note (D-050):** Strict hard-block guards for open `SOS` and `off_route` alerts remain unchanged. For Feature 002 `guide_referral` and `ritual_sequence_conflict` alerts, a **mandatory handoff / soft-gate disposition** applies before Watch Return (never silently auto-closed as resolved on hotel checkout); a documented disposition/handoff permits Return + Complete Clean & Wipe, wiping journey, ritual, assistant, and personal data from the reusable watch.

### D-033 — PDPL Deletion/Anonymisation Active-State Guard & Irreversible Scrubbing (Clarify Q4A)
- **Date:** 2026-12-22
- **Decision:**
  - Manual deletion/anonymisation (and retention-expiry execution) is **blocked** while a pilgrim has an active watch assignment or open SOS/off-route alert.
  - When executed, all PII and medical fields (name, passport/ID, External Reference ID, blood type, chronic illnesses) are **irreversibly scrubbed/anonymised** and identity links are replaced with a **non-reversible anonymous token**, preserving pseudonymised historical tracks, alert counts, daily-report aggregates, and immutable audit entries (**D-008**, **D-016**, **D-028**; `spec.md` `FR-030`).
- **Reasoning:** Approved during `speckit-clarify` (Q4A) to satisfy PDPL deletion/anonymisation while preserving safety audit integrity and accurate aggregate metrics.
- **Extension Note (D-050):** Feature 002 server-side retention and anonymisation also cover journey and minimized ritual/alert records under applicable PDPL rules, preserving audit immutability and ensuring unresolved `guide_referral` / `ritual_sequence_conflict` records are not silently dropped on checkout or Keep-the-Watch transfer.

### D-034 — Offline Makkah Map Detail/Bounds & Shared Simulation Clock Controls (Clarify Q5A)
- **Date:** 2026-12-22
- **Decision:**
  - The offline Makkah & Holy Sites dashboard map covers the **Haram area, Mina, Arafat, and Muzdalifah** from regional overview down to **street and building-footprint detail**, with a constrained viewport (or clear "outside offline coverage" indicator) and zero broken tiles.
  - Phase 1 exposes **shared simulation clock controls** (`1×`, `10×`, `60×`, pause, and manual time-advance step) synchronized across the Virtual Watch UI and Scenario Simulator (**D-007**, **D-013**, **D-028**; `spec.md` `FR-001`, `FR-029`, `SC-008`).
- **Reasoning:** Approved during `speckit-clarify` (Q5A) to deliver a clean zero-broken-tile offline demo and deterministic testing of every timed requirement.

### D-035 — Partial Co-Tier 1 Alert Eligibility & Capability-Gated Routing (Plan Review Decision 1)
- **Date:** 2026-12-23
- **Decision:**
  - For each alert type, only Tier 1 recipients who are explicitly eligible and have the required capability may receive that alert (`cap_sos_response` for SOS; `cap_route_compliance_off_route` for off-route; active assigned `Group Supervisor` for the pilgrim's group).
  - An ineligible recipient MUST NOT receive an alert merely because they participate in `Co-Tier 1` for another alert type.
  - If no eligible Tier 1 recipient exists for a particular alert, immediately apply the existing Tier 2 fallback rules, consistent with **D-031** (audit-logged).
  - Does not change the existing acknowledgement ownership, escalation, or audit requirements (**D-005**, **D-009**, **D-021**, **D-025**, **D-027**, **D-030**, **D-031**).
- **Reasoning:** Approved during the Phase 1 technical plan review to ensure strict per-alert-type capability gating under partial `Co-Tier 1` agreements with no orphaned safety alerts.

### D-036 — Keep-the-Watch Post-Transfer Same-Pilgrim Operational Continuity (Plan Review Decision 2)
- **Date:** 2026-12-23
- **Decision:**
  - A watch transferred through **Keep-the-Watch** (`ownership_transferred_kept`) may continue operating for the same pilgrim.
  - The watch MUST:
    - Remain associated with the same pilgrim.
    - Continue using the approved consent and retention rules.
    - Stop being part of the hotel's inventory (`current_hotel_id = NULL`).
    - Immediately lose all hotel access and management capabilities.
    - Never expose the pilgrim's data to the previous hotel.
  - If the watch is transferred to another person, require the approved secure user-change and data-wipe process before reassignment (**D-024**, **D-032**).
  - Does not introduce new commercial, ownership, warranty, or connectivity subscription policies — those remain **Open** (**D-019**).
- **Reasoning:** Approved during the Phase 1 technical plan review to clarify runtime operational continuity for same-pilgrim kept watches while maintaining strict post-transfer hotel isolation.
- **Extension Note (D-050):** For Feature 002, Keep-the-Watch terminates hotel access immediately and preserves only data the pilgrim is authorized to retain, without silently discarding unresolved alert records. Any subsequent user transfer requires secure wipe of journey, ritual, assistant, and personal data.

### D-037 — Consent-Gated Medical Data Entry, Update & Read Restricted Strictly to Operations Room Operator (Plan Review Decision 3)
- **Date:** 2026-12-23
- **Decision:**
  - Only the Ministry **`Operations Room Operator`** (`OPS`) may create, read, or update medical values (`blood_type`, `chronic_illnesses`), and only when valid pilgrim consent exists (`consent_granted = 1`).
  - **`System Admin`** (`ADM`) may manage consent status and revocation only. `ADM` MUST NEVER read, create, or update medical values.
  - Hotel roles (`HIS`, `HOS`), `Group Supervisor` (`GS`), and `Ministry Viewer` (`MV`) MUST NEVER access medical values.
  - All medical access and changes MUST be audit-logged (`sensitive_data_accessed = 1`, zero plaintext medical values in log metadata).
  - No medical information may appear in notifications or logs accessible to unauthorized roles (**D-008**, **D-015**, **D-022**, **D-026**).
- **Reasoning:** Approved during the Phase 1 technical plan review to complete least-privilege medical-data write/read governance under Saudi PDPL.

### D-038 — Detailed Historical-Track Access Restricted Strictly to Operations Room Operator (Plan Review Decision 4)
- **Date:** 2026-12-23
- **Decision:**
  - Keep detailed historical-track access (`GET /pilgrims/:id/tracks`) restricted strictly to **`Operations Room Operator`** (`OPS`) under the existing authorization and audit requirements.
  - **`Group Supervisor`** (`GS`) may only access the location and route information permitted by their existing operational role and active group assignment; this does not grant unrestricted historical-track access.
  - **`System Admin`** (`ADM`) MUST NOT access detailed historical tracks, even when they are pseudonymized.
  - **`Ministry Viewer`** (`MV`) remains restricted to aggregate information without personally identifiable data, and hotel roles (`HIS`, `HOS`) remain excluded.
  - Existing retention, anonymisation, and privacy rules are preserved (**D-006**, **D-015**, **D-024**, **D-033**).
- **Reasoning:** Approved during the Phase 1 technical plan review to apply strict fail-closed privacy protection to historical movement tracks.

### D-039 — Shared Simulation Clock Control Permissions (Plan Review Decision 5)
- **Date:** 2026-12-23
- **Decision:**
  - Only **`Operations Room Operator`** (`OPS`) and **`System Admin`** (`ADM`) may control the shared Simulation Clock through `POST /simulation/clock` (pause, resume, accelerate, or manually advance).
  - Other authenticated roles may read the current simulation time (`GET /simulation/clock`) but MUST NOT pause, resume, accelerate, or manually advance it.
  - The Virtual Watch UI and Scenario Simulator MUST continue sharing the same synchronized simulation clock (**D-007**, **D-034**).
- **Reasoning:** Approved during the Phase 1 technical plan review to keep deterministic simulation-clock mutation tightly restricted while exposing read-only time visibility to all authenticated roles.

### D-040 — Preservation of Six-Role RBAC Model (No Seventh Hotel Admin Role) (Plan Review Decision 6)
- **Date:** 2026-12-23
- **Decision:**
  - Do not introduce a seventh role.
  - Preserve the existing six-role RBAC model: **`GS`**, **`OPS`**, **`ADM`**, **`MV`**, **`HIS`**, **`HOS`**.
  - Use the exact existing role definitions and permissions. Do not confuse `ADM` (`System Admin`) with hotel staff or invent a separate Hotel Admin role (**D-006**, **D-020**, **D-024**).
- **Reasoning:** Approved during the Phase 1 technical plan review to keep RBAC governance aligned with the ratified constitution and prevent unintended role drift.

### D-041 — Feature 002 Scope: Software Simulation Expansion on Protected Feature 001 Baseline + Hardware Feasibility Study (Discovery Q1)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Stage 1 Documentation Update — Feature 002 specs not yet created)**
- **Decision:**
  - Preserve **`001-phase1-simulation-platform` (Feature 001)** intact as a protected historical baseline and reuse its existing architecture, security, RBAC, SOS, lifecycle, PDPL, audit, offline-map serving, and shared `packages/watch-core` infrastructure.
  - Plan the independent, offline-first AI-powered Hajj and Umrah companion capabilities as **Feature 002** (`specs/002-ai-ritual-companion/`), combining **complete software simulation** on top of Feature 001 with a **hardware-neutral feasibility and engineering-budget study** before committing to physical hardware development (**D-002**, **D-003**).
  - Do not silently rewrite Feature 001 specifications, checklists, or completed code.
- **Reasoning:** Validates complex ritual logic, AI safety boundaries, Arabic audio guidance, dual-mode watch map UX, and hotel provisioning workflows quickly and safely in software before incurring PCB/firmware/hardware procurement costs.

### D-042 — Dual-Mode Offline Watch Map & Simulation vs. Physical Hardware Boundary (Discovery Q2)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Supersedes the "no on-watch map tiles" clause of D-004 for Feature 002+)**
- **Decision:**
  - On Feature 002+ watches, the **primary pilgrim interface** MUST remain simple and accessible (large icons, clear directional arrows, short Arabic audio instructions, distinct haptic feedback, and current ritual status).
  - A **real geographic offline map** containing streets, buildings, landmarks, and the pilgrim's route MUST also be available directly on the watch **on demand** (dual-mode), working without public internet access.
  - The watch MUST NOT keep the map renderer or GPS unnecessarily active; battery consumption and thermal behavior must be explicitly optimized.
  - **Software Simulation vs. Real Hardware Claim Boundary:** Feature 002 may simulate and test offline watch map rendering in software, but MUST NOT claim proven battery, thermal, memory, storage, or rendering performance on physical watch hardware, and MUST NOT assume the existing dashboard MapLibre/PMTiles implementation runs unchanged on real watch hardware.
  - Map source, licensing, geographic coverage (Haram, Mina, Arafat, Muzdalifah), storage footprint, and physical watch rendering performance remain independently validated external gates (**D-013**, **D-034**, **D-049**, **D-051**).
- **Reasoning:** Balances full offline geographic awareness for independent pilgrims with elderly/low-literacy usability (`D-017`) and realistic wearable power/thermal constraints.

### D-043 — Hotel Journey Provisioning Governance, Sixth Capability Flag (`cap_journey_operations`) & Exclusive `HOS` Allowlist (Discovery Q3)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Extends D-014, D-020, D-027, D-029; preserves D-040 six-role model)**
- **Decision:**
  - **`ADM` / `OPS`** manage and publish approved Hajj and Umrah journey templates and their versioned, scholarly-approved religious content packages.
  - **`HIS`** (at own hotel during watch assignment and hotel checkout) may select an approved journey template, configure permitted non-religious preferences (e.g., interface language, volume), and initiate provisioning sync. `HIS` MUST NOT create, edit, or alter religious ritual rules or approved journey sequences, and MUST NOT access ritual progression, personal location history, assistant interactions, monitoring, or SOS.
  - **Sixth Independent Per-Hotel Capability Flag — `cap_journey_operations`:**
    - Default value MUST be **`0`** for all existing hotels (zero unintended permission expansion on Feature 001 profiles).
    - Independent of the five existing flags (`D-027`).
    - MUST **never** be granted to `HIS`.
    - MUST be explicitly enabled per authorized hotel.
  - **Exclusive `HOS` Active-Journey Allowlist (ONLY when `cap_journey_operations = 1` and strictly for currently assigned guests with `hotel_stays.hotel_view_active = 1`):**
    1. Change the pilgrim's **assembly point / approved walking route** within the pilgrim's approved group routes (operational change only).
    2. Update **non-religious interface/guidance preferences** (language `ar`/`en`, audio volume, default visual mode).
    3. Trigger **operational preference/route sync** (`operational_sync`) to the active watch via the authorized channel.
    4. View a **compact operational alert summary only** (`guide_referral` / `ritual_sequence_conflict` needing assistance) for the currently staying guest and coordinate/escalate with the assigned supervisor or `OPS` (fully audit-logged).
  - **Strict `HOS` Denylist (NEVER allowed regardless of flags):**
    - MUST NOT modify ritual type (Umrah / Tamattu / Qiran / Ifrad), religious rules, exceptions, ritual completion state, or scholarly-approved content.
    - MUST NOT access detailed ritual progression history, raw voice recordings, raw assistant interaction logs, detailed historical location tracks (`D-038`), medical values (`D-022`, `D-037`), prior/other-hotel guests (`D-024`), or `Keep-the-Watch` devices (`D-036`).
  - **`OPS`** retains authorized platform-level intervention. All assignments, updates, synchronizations, and handoffs are audit-logged.
  - Preserve strictly **6 RBAC roles** (`GS`, `OPS`, `ADM`, `MV`, `HIS`, `HOS`); do NOT introduce a seventh role (**D-040**).
- **Reasoning:** Preserves strict separation of duties, prevents hotels from altering religious content, and avoids silently expanding existing `cap_route_compliance_off_route` hotels.

### D-044 — Full Hajj & Umrah Pathway Coverage & Traceable Scholarly Approval Gate (Discovery Q4)
- **Date:** 2026-12-23
- **Status:** **Approved Direction**
- **Decision:**
  - Feature 002 ritual architecture MUST support:
    - **Umrah** pathways.
    - **Hajj Tamattu**, **Hajj Qiran**, and **Hajj Ifrad**.
    - Principal ritual stages and their approved variations.
    - Relevant approved exceptions and accommodations for elderly pilgrims and people requiring assistance.
  - **Scholarly Approval Metadata & Production Gate:**
    - All ritual rules, exceptions, and religious guidance MUST undergo **qualified scholarly review** before production use.
    - Content packages MUST carry traceable approval metadata: **`content_version`**, **`approval_status`** (`draft_synthetic` vs. `scholarly_approved`), **`reviewer / approving authority`**, **`approved_at`**, and **`provenance`**.
    - Synthetic or unverified content MUST remain explicitly marked as **`draft_synthetic` / unverified**, MUST be blocked from production deployment, and MUST NEVER be presented as approved religious guidance.
    - Never invent religious rulings or assume an exception applies automatically; unresolved or disputed cases MUST be referred to an authorized religious guide.
    - The rules architecture MUST be versioned, testable, and extensible.
  - **Explicit Scope Honesty:** Feature 002 software itself does **NOT** provide real scholarly approval (**D-051**).
- **Reasoning:** Covers the full Hajj and Umrah domain safely while keeping religious liability and unverified synthetic content strictly fenced off from production.

### D-045 — Conservative Contextual Verification Model & Non-GPS Ritual Completion (Discovery Q5)
- **Date:** 2026-12-23
- **Status:** **Approved Direction**
- **Decision:**
  - GPS, geofencing, time, and available sensor readings MUST be used **only as contextual signals** to suggest the next step and detect possible inconsistencies or out-of-order movement.
  - A ritual MUST **NEVER** be marked completed solely because of location, movement, elapsed time, or sensor readings.
  - The pilgrim MUST explicitly confirm each step with clear choices: **Completed**, **Not Completed**, or **Not Sure / Unsure**.
  - When uncertainty or a possible sequence conflict occurs, the watch MUST:
    1. Explain the situation in simple Arabic.
    2. Ask the pilgrim for confirmation when appropriate.
    3. Offer access/referral to an authorized guide.
    4. Never issue an independent religious ruling.
  - Maintain clear journey-state and confirmation history locally with appropriate privacy protections (**D-050**).
- **Reasoning:** Prevents erroneous ritual completion caused by indoor/multi-level GNSS multipath inside the Haram and Mas'a while safeguarding religious accuracy.

### D-046 — Deterministic Ritual Rules Engine as Sole Authority & Bounded NLU/Retrieval with Graceful Fallback (Discovery Q6)
- **Date:** 2026-12-23
- **Status:** **Approved Direction**
- **Decision:**
  - The **deterministic `Ritual Rules Engine`** MUST remain the **sole authority** for ritual progression, ritual state transitions, and determining which approved next steps are available.
  - The **on-device NLU / retrieval layer** may interpret supported user intents and retrieve **approved pre-authored responses** injected with current journey context, but MUST **NEVER** independently change ritual state, invent ritual rules, issue independent religious rulings, or override the Rules Engine.
  - **Graceful Deterministic Fallback:** If the NLU/retrieval layer is unavailable or disabled, the watch MUST still provide all essential functions through deterministic rules, large buttons, icons, audio guidance, and haptic feedback.
- **Reasoning:** Eliminates free-form generative religious hallucination risk while keeping on-device intelligence feasible within realistic wearable compute/battery budgets (**D-049**).

### D-047 — Phased Offline Arabic Voice Architecture & Experimental ASR Boundary (Discovery Q7)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Extends D-017)**
- **Decision:**
  - Mandatory in Feature 002 (working completely offline without internet access):
    - **Pre-recorded, professionally reviewed Arabic audio guidance** stored locally on the watch using clear, simple Modern Standard Arabic suitable for elderly and low-literacy pilgrims.
    - **Limited dynamic pronunciation** for numbers, distances, and other validated values where needed.
    - Large physical or touchscreen controls, clear icons, and distinct haptic feedback.
    - **Six quick contextual interactions:** *Where am I?*, *What is the next step?*, *Repeat the instructions*, *I completed this step*, *I am not sure*, and *I need help*.
  - **Experimental ASR Boundary:** **Offline Arabic ASR** (free-form speech recognition) remains an **experimental capability** and a future hardware-feasibility gate (**D-049**). It is **NOT** a mandatory dependency for Feature 002. Simulation may exercise controlled voice-input scenarios to test interaction workflows, but MUST NOT claim validated real-world Arabic ASR performance in crowded Holy Sites noise.
- **Reasoning:** Maximizes clarity, religious pronunciation accuracy, low storage/battery footprint, and reliability for elderly pilgrims in high-noise crowds (75–90 dB).

### D-048 — Dual-Channel Connectivity Architecture: Hotel Provisioning Channel vs. Field IoT Channel (Discovery Q8)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Supersedes single-channel LoRaWAN assumption in D-004 for Feature 002+; extends D-014)**
- **Decision:**
  - Functionally separate watch connectivity into two distinct channels:
    1. **`Hotel Provisioning Channel`** — used during assignment, preparation, checkout, and authorized maintenance to transfer large resources (offline maps, approved Arabic audio packages, signed ritual-rule packages, NLU resources, and journey plans) via local transfer without depending on public internet availability.
    2. **`Field IoT Channel`** — used during the pilgrim's journey to transfer small operational messages, SOS events, telemetry, alerts, acknowledgements, and permitted commands, with local queuing, retry, deduplication, acknowledgement, and eventual synchronization across intermittent connectivity.
  - **Scope & Transport Neutrality:**
    - Feature 002 MUST model both channels as separate functional contracts, but is **NOT** required to implement every possible physical transport (USB, BLE, local Wi-Fi, etc.).
    - **Do NOT commit prematurely** to `LoRaWAN`, `LTE-M`, `NB-IoT`, or any other radio technology before hardware and regulatory (`CST`) feasibility validation (**D-049**, **D-051**).
  - Essential watch operations MUST continue offline even when **both** channels are unavailable.
- **Reasoning:** Respects real wireless bandwidth physics — low-power IoT cannot practically carry offline map archives, audio packs, or AI resources.

### D-049 — Hardware-Neutral Feasibility Study & Measurable Engineering Budgets (Discovery Q9)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Hardware Architecture Remains Open)**
- **Decision:**
  - Feature 002 MUST deliver a **hardware-neutral feasibility study** comparing at least:
    1. **Dual-processor architecture** (low-power always-on MCU + wake-on-demand application processor for maps, UI rendering, and local intelligence).
    2. **Single-processor wearable application architecture** (Embedded Linux or realistic wearable-class SoC).
  - The study MUST establish measurable engineering budgets and bench/field validation criteria for: CPU & RAM, storage capacity, offline map and audio package sizes, battery endurance across realistic pilgrimage scenarios, thermal behavior in Saudi environmental conditions, GNSS performance and known indoor limitations, speaker audibility in crowded/noisy environments, microphone & ASR feasibility (if considered), haptics & display usability, IoT power consumption & connectivity, and device durability/operational reliability.
  - Keep the final hardware architecture **open** until validated evidence exists. Do NOT assume a commercial smartwatch, MCU-only device, or dual-processor design is automatically correct.
- **Reasoning:** Prevents premature hardware lock-in and avoids claiming unvalidated thermal, battery, audio, or compute feasibility (**D-003**, **D-042**).

### D-050 — Local-First Privacy, Minimized Operational Reporting & Mandatory Handoff / Soft-Gate Lifecycle (Discovery Q10 + Approved Decision 2)
- **Date:** 2026-12-23
- **Status:** **Approved Direction (Extends D-008, D-019, D-024, D-032, D-033, D-036)**
- **Decision:**
  - **Local-First Data Handling:** Keep detailed ritual progression and assistant interaction history locally on the watch whenever possible. Do NOT upload raw pilgrim voice recordings by default and do NOT collect or retain unrestricted conversations.
  - **Minimized Operational Reporting & Accurate Terminology:** Transmit only compact event summaries required for safety and authorized assistance (e.g., SOS, `guide_referral`, `ritual_sequence_conflict`). **Do NOT describe these summaries as "anonymous" if they can be linked to a pilgrim on the server** — they are *pseudonymous on the wire / server-identifiable* until formally anonymized under `D-033`. Apply encryption, RBAC, retention limits, and audit logging.
  - **Role-Based Access Boundaries:**
    - `HIS`: NO access to ritual progression, personal location history, or assistant interactions.
    - `HOS`: ONLY explicitly authorized operational summaries for currently assigned hotel guests per `cap_journey_operations = 1` (**D-043**).
    - `GS`: minimum necessary operational information for assigned groups only.
    - `OPS`: authorized platform-level operational access under strict auditing and existing restrictions.
    - `MV`: aggregate metrics only (zero PII).
    - Medical values: strictly restricted per **D-022** and **D-037** (`OPS`-only, consent-gated).
  - **Mandatory Handoff / Soft-Gate Lifecycle for `guide_referral` & `ritual_sequence_conflict` Alerts:**
    - Existing strict hard-block guards for open **`SOS`** and **`off_route`** alerts remain **unchanged** (**D-032**, **D-033**).
    - An unresolved `guide_referral` or `ritual_sequence_conflict` alert MUST **never** be silently auto-closed as resolved merely because a hotel stay ended or the pilgrim checked out.
    - Before returning a watch, the system MUST require an **explicit disposition** for each relevant open alert:
      1. *Resolved with assistance*,
      2. *Handed over to an authorized guide or `OPS`*, or
      3. *Unresolved and formally escalated to an authorized responsible party*.
    - Record disposition, responsible actor, timestamp, and audit trail in `audit_logs`.
    - A documented handoff permits **Return + Complete Clean & Wipe**, even if the underlying issue remains unresolved, provided operational responsibility has been formally transferred. The watch MUST still be fully wiped of journey plan, ritual state, assistant history, and personal data.
    - **Keep-the-Watch** MUST immediately terminate hotel access, preserve only data the pilgrim is authorized to retain, and MUST **NOT** silently discard unresolved alert records. Any subsequent user transfer requires full secure reset and wipe.
  - **Consent & Legal Governance:** Clearly distinguish operationally necessary data from optional data collection; require formal Saudi PDPL legal review before processing any real personal data (**D-008**). Server-side retention and anonymisation continue respecting **D-032**, **D-033**, and **D-036** and existing audit immutability guarantees.
- **Reasoning:** Protects sensitive religious/behavioral data via data minimization while preventing unresolved pilgrim guidance issues from disappearing silently at hotel checkout.

### D-051 — Feature 002 Four-Pillar Measurable Acceptance Criteria & Separation of Technical Completion vs. External Readiness (Discovery Q11)
- **Date:** 2026-12-23
- **Status:** **Approved Direction**
- **Decision:**
  - Feature 002 MUST satisfy **four mandatory, executable technical acceptance pillars**:
    1. **Feature 001 regression protection:** All existing relevant tests continue passing; auth, RBAC, hotel isolation, SOS, lifecycle, audit, and privacy do not regress (any intentional change requires updated tests and an approved decision record).
    2. **Ritual & assistant safety:** Executable tests covering Umrah, Hajj Tamattu/Qiran/Ifrad, approved variations, and modeled exceptions; proving GPS alone never completes a ritual, uncertain/conflicting states trigger safe guidance or human escalation, `draft_synthetic` / unapproved content cannot deploy as production-approved, and the NLU layer cannot modify ritual state or issue unsupported religious rulings. Define **measurable safety tests, prohibited behaviors, and explicit acceptance thresholds** rather than claiming absolute "zero hallucinations" or "zero defects".
    3. **Integration, offline & E2E verification:** Hotel journey selection & provisioning, offline watch journey operation, Arabic audio guidance, dual-mode offline map simulation, role/tenant isolation, provisioning vs. Field IoT channel separation, intermittent connectivity/retry/ack/dedupe, and automated checks proving essential offline scenarios require zero public internet access.
    4. **Hardware feasibility & external readiness:** Documented hardware feasibility study with measurable budgets and unresolved validation items, plus an explicit **5-gate External Readiness Register** (`data/PRE-DEMO-GATES.md`):
       - Gate 1: Qualified scholarly approval of religious content & Arabic audio.
       - Gate 2: Verified Makkah & Holy Sites offline map source, licensing, geographic coverage, and physical watch rendering validation.
       - Gate 3: Formal Saudi PDPL legal review.
       - Gate 4: Hardware laboratory & field validation.
       - Gate 5: Applicable Saudi communications & regulatory approvals (including **CST** where required).
  - **Honesty Rule:** Feature 002 may be declared **technically complete** once its software, simulation, tests, documentation, and feasibility deliverables meet approved acceptance criteria. Technical completion MUST **NEVER** be represented as production readiness, religious approval, legal compliance certification, or proven hardware readiness while external gates remain open.
- **Reasoning:** Ensures rigorous, auditable engineering sign-off without blocking software progress on external reviews or over-claiming readiness.

### D-052 — Pilgrim Phone Identity: Per-Watch Access Code Exchanged for a Watch-Scoped Session (Review 2026-12-25, Step 0)
- **Date:** 2026-12-25
- **Status:** **Approved for implementation** (Step 0 of `Smart-Pilgrim-Watch-Technical-Review.docx` section 8)
- **Decision:** Option A. Each watch may be issued a high-entropy per-watch access code (operator/admin action, audited, stored only as a SHA-256 hash). The pilgrim opens `/p/<code>`; the server exchanges the code for an HTTP-only, SameSite=Lax, watch-scoped session cookie with a bounded TTL (12 h). The session carries no user role and cannot open operator routes. It authorizes only:
  1. reading its own watch's minimal pilgrim state (watch ID, current ritual stage, state epoch, simulation time), and
  2. submitting uplinks strictly for that watch (`watchId` must equal the session's watch) through the existing telemetry and Field IoT validation/deduplication/alert pipelines.
  - The six existing roles remain unchanged; no seventh "pilgrim" role is added to `users`.
  - Regenerating the code revokes all prior codes (and therefore sessions bound to them); codes are also revoked when the watch leaves the pilgrim (return/transfer/wipe). Operator/admin ingestion role checks are unchanged.
- **Reasoning:** Matches the review's recommended lightest identity path, needs no password for an elderly pilgrim, keeps operator RBAC and audit trails intact, and is revocable server-side without rewriting history.

### D-053 — Hotel Route Authoring & Activity Times by HOS with OPS Approval Gate
- **Date:** 2026-12-26
- **Status:** **Formally Approved (2026-12-26)**
- **Dependencies:** `D-019`, `D-020`, `D-023`, `D-043`, `D-045`, `D-046`, `D-051`
- **Decision:**
  - When `hotels.cap_journey_operations = 1`, `Hotel Operations Staff (HOS)` MAY author walking routes (waypoint lists) and enter non-religious activity times (e.g., "Departure to Mina — 05:30") **strictly for their own hotel** (`hotel_id = user.hotelId`).
  - Every route created or modified by `HOS` is forced to `is_approved = 0` and MUST remain invisible to pilgrim watches and ineligible for provisioning until an `Operations Room Operator (OPS)` or `System Admin (ADM)` explicitly approves it (`is_approved = 1`, recording `approved_by_user_id` and `approved_at`).
  - `ADM`-authored global/ministry routes (`hotel_id IS NULL`) retain their existing Feature 001 default (`is_approved = 1`) so Feature 001/002 behavior and tests remain untouched.
  - `Hotel Inventory Staff (HIS)` provisions **only approved routes** belonging to their own hotel or approved global routes (`hotel_id IS NULL`), and never authors or modifies routes.
  - `GET /api/v1/routes` MUST be scoped strictly to own `hotel_id` + approved global routes (`hotel_id IS NULL AND is_approved = 1`) for `HIS` and `HOS` (`HOS` may also view its own hotel's pending drafts with `is_approved = 0`). `OPS`/`ADM` retain full read visibility across all hotels.
  - When a route is approved and packaged, the server deterministically precomputes `turn_points_json` using `@spw/watch-core` geometry functions. No routing engine runs on the watch.
  - Straight-line direction mode activates when no approved route is assigned or when the pilgrim is more than `150 meters` from the assigned approved route, targeting the nearest approved-route point (or assigned assembly point when no route exists or when closer), explicitly worded as a straight-line direction and not a walking path (`2026-12-26` clarification).
  - **Additive Schema:** `waypoint_routes` gains nullable `hotel_id`, `activity_times_json`, `turn_points_json`, `approved_by_user_id`, and `approved_at`. A new `hotel_packages` table stores versioned, SHA-256 checksummed per-hotel offline packages (map metadata, approved routes + turn points, audio manifest).
- **Never:** `HOS` never edits religious rules, ritual sequences, scholarly-approved content, or another hotel's routes or activity times. Route authoring or arrival at a waypoint never auto-completes a ritual step (`D-045`).
- **Reasoning:** Keeps the six-role model intact while letting the hotel prepare camp-specific routes behind a Ministry approval gate before anything reaches a pilgrim watch.

### D-054 — Watch Session Valid for the Hotel Stay, Revocable & Offline-Resilient (Extends D-052)
- **Date:** 2026-12-26
- **Status:** **Formally Approved (2026-12-26)**
- **Dependencies:** `D-024`, `D-036`, `D-050`, `D-052`
- **Decision:**
  - The watch-scoped pilgrim session introduced in `D-052` is anchored to the **active hotel stay** (`hotel_stays.status = 'active'`) rather than a fixed 12-hour wall-clock limit.
  - The session token uses a **sliding 24-hour TTL** silently refreshed on `GET /api/v1/pilgrim/me` (issuing a fresh HTTP-only cookie) while the hotel stay remains `active`, the watch remains `assigned`, and the `watch_access_codes` row is unrevoked.
  - For an `ownership_transferred_kept` watch (`D-036`, no active hotel stay), the session retains `D-052`'s **12-hour renewable TTL** while the watch access code remains unrevoked and `device_has_pilgrim_data = 1`.
  - The session is **immediately revocable at any time** by: (a) regenerating the watch access code (`D-052`), (b) explicit revocation via `POST /api/v1/watches/:id/access-code/revoke`, (c) watch return/wipe, or (d) hotel stay ending (`ended_return`, `ended_keep_transfer`, `ended_checkout`).
  - **Offline Survival & No Silent Discard:** If the session expires or the server is unreachable while offline, the watch MUST keep operating locally (cached watch face, ritual progress, position track, and persistent outbox). Unsent outbox events MUST **never** be silently discarded on HTTP `401`/`403`; they remain preserved for authorized reconnection or formal handover (`D-050`).
  - Revocation is detected on the next server contact; while offline, the watch displays `"لا توجد بوابة — الرسائل محفوظة"`.
- **Never:** A watch session never acquires any of the 6 user roles, never accesses operator routes, and never exposes another watch's data.
- **Reasoning:** Elderly pilgrims cannot re-authenticate mid-journey; the active stay is the natural trust boundary, while revocation + offline preservation protect both security and safety events.

### D-055 — Four Preset Help Message Event Types, Single 5-Min Escalation & Non-Destructive `field_iot_events` Rebuild
- **Date:** 2026-12-26
- **Status:** **Formally Approved (2026-12-26)** — including explicit approval for the idempotent, non-destructive transactional rebuild of `field_iot_events`.
- **Dependencies:** `D-030`, `D-031`, `D-035`, `D-045`, `D-048`, `D-050`
- **Decision:**
  - The watch `"مساعدة"` button exposes **exactly four** preset, non-free-text, spoken icon buttons transported over the existing Field IoT Channel (`POST /api/v1/field-iot/uplink`) as additive `field_iot_events.event_type` values:
    1. `pilgrim_lost` (`أنا تائه`) — opens a `journey_alerts` record (`type = 'guide_referral'`, `preset_help_type = 'pilgrim_lost'`, `escalation_timeout_minutes = 5`) routed to the hotel's configured eligible Tier 1 recipients (`D-031`/`D-035`), escalating **once** to `OPS` after **5 minutes** if unacknowledged (no 2-minute SOS-style repeat re-flagging).
    2. `pilgrim_exhausted` (`تعبت`) — same routing and single 5-minute escalation as `pilgrim_lost`.
    3. `pilgrim_need_help` (`أحتاج مساعدة`) — same routing and single 5-minute escalation as `pilgrim_lost`.
    4. `pilgrim_finished` (`انتهيت`) — **log-only**: stored in `field_iot_events` and shown in compact staff views; opens **no alert**, triggers **no escalation**, and completes **no ritual step** (`D-045`).
  - All four events are pseudonymous on the wire (zero direct PII, zero raw audio), idempotent by `(watch_id, client_event_id)`, and carry device `recordedAtMs` (plus optional `gpsTimestampMs`). Escalation timers run strictly from **server receipt** (`opened_sim_ms`).
  - Existing non-preset Feature 002 `guide_referral` alerts retain their configurable **10-minute** default unchanged via `COALESCE(escalation_timeout_minutes, <setting>)`.
  - **Approved Schema Migration:** Execute an **idempotent, non-destructive transactional table rebuild** of `field_iot_events` (`BEGIN IMMEDIATE`, guarded by inspecting `sqlite_master` SQL so it runs at most once), copying 100% of existing rows, expanding the `event_type CHECK` constraint to allow all 9 values (5 existing + 4 preset help), adding `recorded_at_ms` and `gps_timestamp_ms`, and preserving existing indexes and foreign keys.
- **Never:** No free-text messaging, no chat, no SMS or `sms:` links, and no automated religious completion or ruling.
- **Reasoning:** Elderly pilgrims under stress need four clear spoken buttons while keeping the alert model small, deterministic, auditable, and non-destructive.

### D-056 — On-Device Storage, Device Timestamps, Duty-Cycle Sync, Role-Scoped Replay & Honest Wipe-on-Return
- **Date:** 2026-12-26
- **Status:** **Formally Approved (2026-12-26)**
- **Dependencies:** `D-008`, `D-009`, `D-020`, `D-024`, `D-028`, `D-038`, `D-042`, `D-043`, `D-048`, `D-050`
- **Decision:**
  - **Offline Shell & Package:** A Service Worker (`frontend/public/sw.js`, registered by `frontend/src/registerServiceWorker.ts`) caches the app shell and watch package assets for offline reload of `/p/<code>`. Requests to `/api/*` are strictly **network-only**.
  - **IndexedDB Persistence (`watch-offline-v1`):** Holds `package`, `progress`, `track`, `outbox` (keyed by `clientEventId` for idempotency), and `meta`. Outbox replays in FIFO order with bounded backoff (`5 s` up to `60 s`) while the page is open.
  - **Retention & Eviction Policy (`2026-12-26` clarification):** Discrete safety and operational outbox events (`SOS`, preset help messages, ritual confirmations) MUST **never** be silently evicted before server acknowledgement or formal return handover (`D-050`). Routine local location track storage retains at least `24 hours` of 10-second points where space permits and, under storage pressure, prunes only the oldest routine track points first while warning the user honestly if storage fills.
  - **Truthful Timestamps & Freshness (`2026-12-26` clarification):** Every uplinked event carries `recordedAtMs` (device wall clock) and optional `gpsTimestampMs` (`pos.timestamp` when supplied). The server stores both alongside its own receive timestamps (`sim_timestamp_ms` / `ingested_wall_at`) and **never overwrites** device values. Alert escalation timers run from server receipt. Any position fix older than `30 seconds` is stale and MUST NOT be displayed as live. Any SOS received more than `60 seconds` after `recordedAtMs` (or queued while offline before delivery) is flagged (`is_late_sos = 1`, `device_pressed_at_ms`).
  - **Sampling vs. Duty-Cycle Uplink (`2026-12-26` clarification):** Position is recorded **locally** every `10 seconds` normally (slowing to `60 seconds` when battery is `≤ 20%` without active SOS, reverting to `10 seconds` if SOS activates or battery recovers above `20%`). Network uplinks occur strictly at the existing duty cycle (**5 min normal**, **30 s during SOS**, **60 min standby**) and **immediately** on discrete events.
  - **Ack-Before-Delivered:** An outbox item is displayed as `"تم التسليم"` only after explicit server HTTP 200 acknowledgement. Until then, SOS displays `"محفوظة ولم تصل بعد"` and instructs the pilgrim to seek a nearby staff member.
  - **Handover vs. On-Device Track Replay (`2026-12-26` clarification):** Staff handover verification is permitted for `HIS`, `HOS` (own hotel), `OPS`, and `ADM` using device-readiness checks only (no location, SOS, or ritual history exposed to `HIS`). On-device track replay is restricted to `OPS`, `GS` (active assigned group), and `HOS` (own hotel, active stay, with `cap_live_location = 1`), explicitly denying `HIS`; server-side historical tracks remain exclusively `OPS`-only (`D-038`).
  - **Honest Wipe on Return:** Extending `D-024`/`D-050`, watch return flushes or formally hands over unsent outbox events, then executes real browser `indexedDB.deleteDatabase('watch-offline-v1')` and `caches.delete(...)`, records the wipe result in `watch_device_wipes`, and reports `"تم المسح"` **only** when deletion actually ran and succeeded.
- **Never:** Never fabricate delivery, battery, position, timestamps, audio, or wipe confirmation. Browser storage is best-effort compared to hardware secure storage (`WATCH-MODE.md`).
- **Reasoning:** Preserves truthful timing, prevents data loss during prolonged offline intervals, maintains strict RBAC boundaries, and protects reused devices on return.

### D-057 — Part 1: Required Local-Only `DEMO_PASSWORD`, Legacy Password Rotation & Auth Rate Limiting
- **Date:** 2026-12-26
- **Status:** **Approved (implementation hardening, 2026-12-26)**
- **Dependencies:** `D-012`, `D-028`
- **Decision:**
  - **No Default Password:** `DEMO_PASSWORD` is required from the local gitignored `.env` (or process environment). Server startup and demo seeding refuse a missing value, the `REPLACE_WITH_` placeholder, values shorter than 16 characters, and the old committed demo password (matched by SHA-256 fingerprint; the literal is never stored in source). `.env.example` carries only a placeholder.
  - **Local Rotation:** A new strong password was generated into the local `.env` only and never printed/logged/committed; the demo SQLite databases were backed up locally (gitignored) and re-seeded so the old password no longer authenticates. Tests use throwaway values only.
  - **Static Pages Fake Demo Credentials:** The GitHub Pages in-browser fake backend uses its own clearly labelled fake-only password (`pages-fake-demo-only`) shown only when the build flag `VITE_STATIC_DEMO=1` is set; normal full-stack builds prefill nothing and never contain that string. Full-stack E2E reads `DEMO_PASSWORD` from the process environment or repo-root `.env` and fills the login form explicitly.
  - **Docs & Issue Comment Scrubbing:** `README.md`, `GITHUB_SETUP.md`, Codespaces/full-stack workflow, and existing GitHub issue comments were scrubbed of the old password. Codespaces generates a unique local `DEMO_PASSWORD` when creating `.env` and documents how to read it from `.env`; the temporary full-stack workflow generates a throwaway per-run password and never publishes it. Git history is not rewritten (no force-push), so old values remaining in historical commits are a documented manual TODO.
  - **Auth Rate Limiting:** Failed login and `POST /api/v1/pilgrim/session` attempts are limited per client (10 failures per 5-minute sliding window, `429 RATE_LIMITED` with `Retry-After`), reset on success. `X-Forwarded-For` is trusted only when the direct peer is `127.0.0.1`; otherwise the socket address is used.
- **Never:** Never commit `.env`, print/log the password, or reuse the old committed password.
- **Reasoning:** Removes a publicly known default credential from the real backend without breaking the clearly fake static demo, while limiting online guessing against the public login and watch-session endpoints.

### D-058 — Part 2: Full Watch Link Generation, Local QR & Status/Revoke/Regenerate
- **Date:** 2026-12-26
- **Status:** **Approved (implementation, 2026-12-26)**
- **Dependencies:** `D-052`, `D-054`, `D-057`
- **Decision:**
  - **Link Origin:** `POST /api/v1/watches/:id/access-code` now also returns `url` = `PUBLIC_BASE_URL` (optional, validated http/https, trailing slash stripped) + `/p/<code>`, falling back to the current request `Origin` header or request `Host` when `PUBLIC_BASE_URL` is unset. `.env.example` documents `PUBLIC_BASE_URL`; Playwright forces it empty so E2E exercises the current-origin fallback.
  - **Hash-Only Storage & One-Time Display:** The database continues to store only SHA-256(`code`). The raw code and full link are returned only in the issue/regenerate response. The UI shows the full link, Copy button, and a locally generated QR (bundled `qrcode` package, no external service) only at generation; status checks and later visits show issued-at metadata only. Revoke and Regenerate ask for confirmation.
  - **Visibility:** The Watch Link panel appears only for `operations_room_operator`, `system_admin`, and `hotel_inventory_staff` (same hotel; backend already enforces same-hotel and returns watch lists scoped to the hotel). It is rendered on the Handover screen (for the selected watch) and on the Hotel dashboard inventory tab; `hotel_operations_staff`, `group_supervisor`, and `ministry_viewer` never see it and receive `403` from the API.
  - **Static Demo:** The static GitHub Pages fake backend shows an honest note that watch-link generation requires the real backend instead of calling missing endpoints.
  - **E2E Evidence:** `frontend/e2e/watch-link.spec.ts` covers OPS minting on Handover, full link/copy/local QR at generation, clean-context `/p/<code>` and reload, reload hiding the link again, regenerate invalidating the old code and session, revoke ending access, and role/HIS-hotel visibility; added to the default `npm run test:e2e` suite.
- **Never:** Never show a stored/old link again from status, and never generate QR codes through a third-party network service.
- **Reasoning:** Gives staff a shareable public link and scannable QR without storing raw access codes or leaking them on later page loads.

---

## Requirements Traceability to `IDEA.docx` (Active, Superseded & Deferred)

| Item in `IDEA.docx` | Source | Disposition |
|---|---|---|
| Hotel-partner B2B SaaS / per-hotel tenancy & accommodation-linked operations | Parts 1.2, 2.2, 3.1, 5.4, 12 | **Active in Phase 1 (D-019, D-020, D-023, D-024, D-027, D-029, D-032)** — adaptive multi-hotel operations, 2 hotel roles + 5 independently toggleable per-hotel capability flags, checkout/reset Route Sync for `Hotel Inventory Staff`, strict cross-hotel isolation, two-step return/wipe with active-alert guards, kept-watch transfer test, immediate post-stay separation. Commercial pricing, ownership, and deposit terms remain **Open**. Extended for Feature 002 by **D-043** (sixth independent flag `cap_journey_operations`, default `0`, exclusive `HOS` allowlist, `HIS` approved-template provisioning). |
| Emergency flow, human-in-the-loop SOS, hotel dashboard & emergency room escalation | Parts 1.4, 2.2, 2.3 | **Active in Phase 1 (D-005, D-009, D-021, D-025, D-028, D-030, D-031)** — configurable Tier 1 (`Supervisor-only`, `Hotel-only`, `Co-Tier 1` with first-to-acknowledge lock), manual Tier 1 escalation & Tier 2 override, repeat-SOS dedupe, 3-min SOS escalation + 2-min re-flag, single 5-min default off-route escalation with dedupe & missing-Tier-1 fallback, 3 s long-press default, human-only closure. |
| RBAC, audit log, PDPL data minimisation, consent-gated medical data & cross-hotel security testing | Parts 2.2, 3.5, 4.1, 4.2, 9.6 | **Active in Phase 1 (D-006, D-008, D-010, D-015, D-016, D-020, D-022, D-024, D-026, D-028, D-029, D-033)** — 6 roles, capability-gated access, medical data restricted strictly to `Operations Room Operator` only, 90-day default synthetic retention, guarded irreversible PII/medical scrubbing with anonymous token, CSV audit-log export logged for `System Admin`, sensitive-data access audit logging, cross-hotel RBAC isolation testing. |
| Offline Makkah & Holy Sites dashboard map & simulation clock | Parts 3.3, 5.3, 9.2 | **Active in Phase 1 (D-007, D-013, D-034)** — real offline geographic map covering Haram, Mina, Arafat, and Muzdalifah down to street & building-footprint detail with constrained viewport / boundary indicator and 0 broken tiles; shared synchronized simulation clock controls (`1×`, `10×`, `60×`, pause, manual step). |
| Season rental, site subscription, gateway installation fees & TCO per pilgrim | Part 12.2–12.3 | **Open / Deferred commercial policy** — not yet decided; must accommodate both Hotel-Managed Inventory and optional Keep-the-Watch pricing (D-019). |
| Lost/stolen watch deposit or rental accountability | Part 5.2 | **Open commercial policy** (linked to D-019 returnable hotel-pool vs. Keep-the-Watch eligibility). |
| On-watch OpenStreetMap MBTiles / vector map tiles & "old map warning" | Parts 2.1, 3.3, 7.1 | **Superseded** by D-002 / D-004 (pre-loaded waypoint routes + outdated-route warning; real offline map lives on the dashboard per D-013); for Feature 002+, partially superseded by **D-042** (Dual-Mode Offline Watch Map, subject to Gate 2 & Gate 4 hardware/licensing validation per **D-049**). |
| On-screen SOS confirmation before sending | Part 5.2 | **Superseded** by D-009 (long press only, no extra confirmation step) |
| Egypt Personal Data Protection Law No. 151 of 2020 | Part 4.2 | **Excluded from Phase 1 baseline** per D-008 (Saudi PDPL governs; re-verify only if cross-border legal scope changes) |
| Physical hardware, custom PCB, enclosure, mechanical button, charging stations, maintenance, 20–30 pilot units | Parts 3.2, 5.2, 8, 11 | **Deferred** to Hardware Phase (D-002, D-003) |
| IMU dead reckoning, BLE beacons / Wi-Fi indoor positioning | Parts 2.1, 3.2, 5.1 | **Deferred** to Hardware Phase (D-002) |
| Real LoRaWAN RF, SX1262, gateways, ChirpStack RF integration, ADR, replay-attack RF testing | Parts 3.1–3.4, 5.1, 9.6 | **Deferred** to Hardware Phase (D-002, D-014); for Feature 002+, modeled as a transport-agnostic `Field IoT Channel` separate from `Hotel Provisioning Channel` (**D-048**), keeping radio selection open pending hardware and CST feasibility validation (**D-049**). |
| OTA firmware updates, rollback, canary rollout, Secure Boot, Secure Element | Parts 3.5, 5.1 | **Deferred** to Hardware Phase (D-002) |
| Remote disable command for lost/stolen watches | Part 5.2 | **Deferred** (not in Phase 1 command set per D-014) |
| Cellular fallback (LTE-M / NB-IoT) | Part 2.1 | **Deferred** to later phase (D-002) |
| Crowd prediction, Advanced ETA, Smart route recommendation, Anomaly detection | Parts 2.1, 3.3 | **Deferred** to later phase (D-002) |
| Live SMS / push / voice gateways & live Nusuk / RFID bracelet integration | Parts 2.3, 6.1 | **Deferred** (simulated / placeholder ID only in Phase 1 per D-012) |
| CST frequency approval, device certification, product liability insurance, shipping/air-freight logistics, trademark/patent | Parts 5.2–5.3, 8, 10.6, Appendix B | **Deferred** to Hardware / Pre-Pilot Phase (D-003) |
| Field testing (RSSI/SNR/PDR/RTK GPS), HIL/environmental tests (heat, drop, IP67, 10,000 presses, 72h soak), elderly usability trial (80%), external pen test, operational pilot (20–50 pilgrims) | Parts 8, 9.3–9.6, 9.8, 10.6, Appendix B | **Deferred** to Hardware / Pre-Pilot Phase (D-002, D-003); Phase 1 uses simulation acceptance criteria (D-010) |

---

## Open Questions

- **Watch ownership & commercial policies (unconfirmed per D-019):** Who legally owns hotel-pool watches (hotel-owned, platform-owned/leased, or Ministry-owned/allocated)? What are the final pricing, rental/package fees, deposit/loss-liability rules, and **Keep-the-Watch** eligibility criteria?
- **Keep-the-Watch post-transfer lifecycle (partially clarified by D-036; commercial terms still unconfirmed per D-019):** Phase 1 same-pilgrim operational continuity with zero hotel access is approved under **D-036**. Commercial connectivity subscriptions, warranty terms, firmware-update responsibility, legal ownership, pricing, deposits, and Keep-the-Watch eligibility criteria remain **Open**.
- **Watch reset & data-deletion boundary (D-019 + D-008 + D-024):** What exact personal data and credentials are wiped on watch return/reset vs. retained in encrypted server audit logs under PDPL (and who acts as data controller between the hotel, Ministry, and platform operator)?
- **Dashboard notification delivery details:** Exact simulated SMS/push/voice message templates and bilingual formatting (Arabic/English) in the notification log and CSV reports.
- **Map data source & licensing check:** Selection and license/attribution verification of the specific offline geographic dataset covering the Haram area, Mina, Arafat, and Muzdalifah (to be settled in specification/architecture, before demo packaging).
- **Hardware/real-data legal gates:** Legal review of Saudi PDPL implementing regulations, cross-border/in-Kingdom hosting requirements, liability limits, and CST rules prior to any real pilgrim data or hardware pilot.
- **Technical stack & architecture choices** (Phase 1 implementation details — resolved in `specs/001-phase1-simulation-platform/research.md`; physical Feature 002 radio/transport and embedded hardware choices remain open per **D-048** and **D-049**).
- **Scholarly approval authority & religious-content governance (D-044, D-045, D-047):** Which qualified religious authority will review, approve, sign, and maintain Umrah/Hajj rules, exceptions, and Arabic audio scripts? How will jurisprudential differences across schools of thought be handled if expanded later?
- **On-watch offline map performance & licensing (D-042, D-051):** Dataset source, licensing (e.g., ODbL vs. official Ministry GIS), geographic coverage across Haram/Mina/Arafat/Muzdalifah, compressed archive size, and physical watch rendering/thermal/battery performance remain unverified.
- **Hardware architecture, audio & experimental ASR (D-047, D-049):** Final choice between dual-processor (`MCU + App SoC`) and single-processor wearable SoC; battery endurance, thermal limits in Saudi heat (45–50 °C), speaker audibility in crowded Holy Sites noise (75–90 dB), indoor GNSS alternatives (BLE/IMU), and whether offline Arabic ASR is viable in noise.
- **Field IoT radio technology & CST approvals (D-048, D-051):** Selection between `LoRaWAN`, `LTE-M`, `NB-IoT`, or hybrid transport, gateway coverage across hotels and Holy Sites, and Saudi **CST** regulatory approvals.
- **PDPL classification of ritual & journey data (D-050):** Legal classification of ritual-state and assistant-interaction summaries under Saudi PDPL, distinction between operationally necessary and optional data collection, retention periods, and data-controller / processor split between hotels, the Ministry, and platform operators.
