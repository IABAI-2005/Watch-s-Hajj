# Smart Pilgrim Watch Constitution

## Core Principles

### I. Offline-First Standalone Navigation, Dual-Mode Mapping, Accessible Arabic Audio & Dual-Channel Connectivity

Critical watch navigation, ritual guidance, and distress signalling MUST operate standalone without requiring a pilgrim's smartphone or public internet connection.

**Feature 001 Protected Baseline (`001-phase1-simulation-platform`):** Feature 001 remains preserved as a software-only simulation baseline in which watch positioning (simulated GNSS) guides the pilgrim along pre-loaded **Waypoint Routes** with no on-watch map tiles, emitting an **Outdated-Route Warning** when the stored route exceeds its configured age (`30 days` default offline) or version-mismatch threshold (connected), and simulating a low-bandwidth LoRaWAN small-command set (`route switching`, `reporting interval / duty-cycle changes`, `ping / status requests`) plus separate **Route Synchronization** (`D-002`, `D-004`, `D-014`, `D-028`, `D-041`).

**Feature 002+ Dual-Mode Offline Watch Map (`D-042`):** For Feature 002 and beyond (partially superseding the `no on-watch map tiles` clause of `D-004`), the primary pilgrim watch interface MUST remain simple and accessible (large icons, clear directional arrows, short Arabic audio instructions, distinct haptic feedback, and current ritual status), while a **real geographic offline map** showing streets, buildings, landmarks, and the pilgrim's route MUST be available directly on the watch **on demand** without public internet access. Map renderers and GNSS MUST NOT remain unnecessarily active; battery consumption and thermal behavior MUST be optimized. Software simulation of offline watch map rendering MUST NOT be claimed as proven battery, thermal, memory, storage, or rendering performance on physical watch hardware (`D-042`, `D-049`).

**Accessible Offline Arabic Audio (`D-011`, `D-017`, `D-047`):** All user interfaces MUST support **Arabic (RTL)** and **English** alongside clear visual symbols, directional cues, vibration, and sound cues, and MUST NOT rely on text alone. Mandatory in Feature 002 (completely offline) are pre-recorded, professionally reviewed simple Modern Standard Arabic audio guidance stored locally on the watch, limited dynamic pronunciation for numbers/distances/validated values, large physical or touchscreen controls, distinct haptics, and six quick contextual interactions (*Where am I?*, *What is the next step?*, *Repeat the instructions*, *I completed this step*, *I am not sure*, *I need help*). Free-form **Offline Arabic ASR** remains an experimental capability and future hardware-feasibility gate, NOT a mandatory dependency for Feature 002. Controlled simulated voice-input workflows MUST NOT be presented as validated real-world Arabic ASR performance in crowded Holy Sites noise.

**Dual-Channel Connectivity Architecture (`D-048`):** Feature 002+ connectivity MUST functionally separate:
1. **`Hotel Provisioning Channel`** — used during watch assignment, preparation, checkout, and authorized maintenance to transfer large resources (offline maps, approved Arabic audio packs, signed ritual-rule packages, NLU resources, journey plans) via local transfer without public internet.
2. **`Field IoT Channel`** — transport-agnostic low-bandwidth channel used during the journey for compact operational messages, SOS events, telemetry, alerts, acknowledgements, and permitted commands, with local queuing, retry, deduplication, acknowledgement, and eventual synchronization.

Feature 002 MUST NOT prematurely commit to `LoRaWAN`, `LTE-M`, `NB-IoT`, or any other radio technology before hardware and regulatory (`CST`) validation, and is NOT required to implement every physical provisioning transport (USB, BLE, local Wi-Fi, etc.). Essential watch operations MUST continue offline even when both channels are unavailable.

*Rationale:* Elderly and low-literacy pilgrims cannot depend on mobile apps, cellular coverage, text-heavy maps, or internet-dependent voice in dense crowds, and low-power IoT radios cannot practically transfer large map, audio, or AI packages (`IDEA.docx` Part 1.4; `D-002`, `D-004`, `D-011`, `D-013`, `D-014`, `D-017`, `D-028`, `D-034`, `D-042`, `D-047`, `D-048`).

### II. Human-in-the-Loop SOS & Unambiguous Escalation Accountability

Every SOS alert MUST reach an authorized human responder and MUST be closed exclusively by explicit human action (including classifying accidental activations as **False Alarm**). Pilgrims MUST NOT be able to cancel an SOS from the watch once triggered. SOS MUST be triggered by **long press only** (`3 seconds` admin-configurable default per `D-028`), with **no additional confirmation step** before sending. Once triggered and sent, the watch MUST provide immediate vibration and audio confirmation feedback without introducing a confirmation step or cancellation option. Upon authorized human closure, the server sends an internal closure notification so the watch restores its normal duty cycle without enabling pilgrim cancellation.

When offline, watch telemetry and SOS events MUST be stored locally and retried until delivered, guaranteeing **no loss and no duplicates**. Repeat long-press SOS activations while an SOS incident is already open MUST append a timestamped follow-up event to the **existing active incident** rather than creating a duplicate (`D-030`).

Tier 1 SOS and off-route routing MUST be configurable per hotel/group agreement across `Supervisor-only`, `Hotel-only` (when the hotel holds the required capability flag), and `Co-Tier 1`. Responsibilities MUST NOT be automatically assigned to every hotel. In `Co-Tier 1`, eligibility MUST be evaluated **per alert type independently** (`cap_sos_response` for SOS; `cap_route_compliance_off_route` for off-route; active assigned `Group Supervisor` for the group) with zero spillover across alert types (`D-035`). If zero eligible Tier 1 recipients exist for an alert type, the system MUST apply **Immediate Tier 2 Fallback** to `Operations Room Operator` with an audit-logged reason (`D-031`, `D-035`). In `Co-Tier 1`, the **first human acknowledgement** MUST atomically establish a single accountable owner recorded in the audit log; unauthorized hotels or users MUST be blocked.

Tier 1 MAY manually escalate an acknowledged SOS to Tier 2 at any time, and `Operations Room Operator` (Tier 2) MAY intervene/take over and close any active or acknowledged SOS with an audit-logged reason (`D-030`). Unacknowledged SOS alerts MUST escalate to Tier 2 (**Ministry-Designated Operations Room**) after **3 minutes** and MUST be re-flagged every **2 minutes** until acknowledged (`D-005`, `D-009`). Unacknowledged **off-route alerts** MUST escalate **once** to Tier 2 after their own admin-configurable timeout (default **5 minutes**, distinct from the 3-minute SOS timer, without 2-minute SOS-style repeat re-flagging; `D-025`, `D-031`), deduplicate repeated excursions into the existing open alert, and require human acknowledgement and closure even if the pilgrim returns to the route (`D-009`, `D-015`). **Low-battery** (`20%` default) and **lost-connection** (`15 minutes` default) alerts MUST NOT escalate to Tier 2 and MAY auto-clear upon recovery or assignment end, provided every state transition is logged (`D-009`, `D-015`, `D-028`).

*Rationale:* Minimises friction for distressed pilgrims while guaranteeing unambiguous single-owner accountability, auditability, zero orphaned alerts, and a hard Ministry escalation backstop (`IDEA.docx` Parts 1.4, 2.3; `D-002`, `D-005`, `D-009`, `D-010`, `D-012`, `D-015`, `D-021`, `D-025`, `D-028`, `D-030`, `D-031`, `D-035`).

### III. Saudi PDPL Privacy by Design, Local-First Data Minimization & Strict Medical/Track Isolation

**Saudi PDPL** MUST serve as the privacy design baseline across all system components, enforcing data minimization, explicit consent and revocation workflows, purpose limitation, configurable retention policies (`90 days` synthetic default per `D-028`, evaluated dynamically against the shared simulation clock), and manual deletion/anonymisation actions.

**Wire Privacy & Terminology Honesty (`D-004`, `D-008`, `D-050`):** Network payloads on the `Field IoT Channel` (and simulated LoRaWAN uplinks in Feature 001) MUST NOT contain direct personal identity data (name, passport/ID, External Reference ID, or medical details); linkage between watch/device ID and pilgrim profile MUST occur strictly on the server. Compact event summaries that remain linkable to a pilgrim on the server MUST be treated as **pseudonymous-on-wire / server-identifiable personal data** — they MUST NOT be described as "anonymous" until formally anonymized under `D-033`. Personal identifiers MUST be encrypted at rest (`AES-256-GCM`) and protected in transit.

**Local-First Ritual & Assistant Privacy (`D-050`):** Detailed ritual progression and assistant interaction history MUST remain local to the watch whenever possible. Raw pilgrim voice recordings MUST NOT be uploaded by default, and unrestricted conversations MUST NOT be collected or retained. Only compact operational summaries required for safety and authorized assistance (e.g., SOS, `guide_referral`, `ritual_sequence_conflict`) may be transmitted. Operationally necessary data collection MUST be clearly distinguished from optional data collection.

**Strict Medical-Data & Historical-Track Isolation (`D-022`, `D-026`, `D-037`, `D-038`):** Creating, reading, or updating consent-gated medical fields (`blood type`, `chronic illnesses`) is restricted **exclusively** to `Operations Room Operator` (`OPS`) when explicit consent exists (`consent_granted = 1`). `System Admin` (`ADM`) MAY manage consent status and revocation scrubbing only and MUST NEVER read, create, or update medical values. All hotel accounts (`HIS`, `HOS` — including during active SOS), `Group Supervisor` (`GS`), and `Ministry Viewer` (`MV`) MUST have zero access to medical values. Plaintext medical values MUST NEVER appear in notification logs, SSE streams, or `audit_logs.metadata_json` (including metadata visible to `ADM`). Detailed historical location tracks (`GET /pilgrims/:id/tracks`) are restricted **exclusively** to `OPS`, including pseudonymized records; `GS` receives active-group operational views only; `ADM`, `MV`, `HIS`, and `HOS` are denied (`D-038`).

**Guarded Anonymisation & Immutable Audit Log (`D-029`, `D-032`, `D-033`):** Manual deletion/anonymisation (and retention-expiry execution) MUST be blocked while a pilgrim has an active temporary watch assignment or an open `SOS` / `off_route` alert (`D-033`). When executed, all PII, External Reference IDs, and medical fields MUST be irreversibly scrubbed and replaced with a non-reversible anonymous token while preserving pseudonymized historical tracks, alert counts, daily-report aggregates, and immutable audit entries (for `ownership_transferred_kept` watches with no open alert, anonymisation clears `kept_by_pilgrim_id` per `D-036` so future uplinks are never re-associated with the anonymized identity). Every login, denial, safety/alert transition, lifecycle wipe, command/provisioning action, sensitive-data access, and `ADM` CSV audit-log export MUST be recorded in an append-only, database-enforced immutable **audit log** (`D-010`, `D-029`, `D-032`).

Features 001 and 002 MUST use **synthetic data only**. Formal Saudi **PDPL legal review** (including data-controller/processor split and legal classification of ritual/journey data) MUST be completed before any real pilgrim data is processed (`D-008`, `D-050`, `D-051`).

*Rationale:* Enforces least privilege and PDPL minimization across sensitive identity, medical, location, and religious-journey data while preventing hotel or admin overreach (`IDEA.docx` Parts 1.4, 3.5, 4.1–4.2; `D-008`, `D-010`, `D-015`, `D-016`, `D-022`, `D-026`, `D-028`, `D-029`, `D-033`, `D-037`, `D-038`, `D-050`).

### IV. Configurable Multi-Hotel RBAC, Strict Isolation & Continuous Ministry Oversight

The platform MUST serve both **hotels** and the **Saudi Ministry of Hajj and Umrah** within one configurable multi-hotel system without requiring separate software implementations per hotel (`D-001` rev. `D-019`, `D-023`).

**Exactly Six RBAC Roles (`D-006`, `D-020`, `D-040`):** RBAC MUST enforce strictly six distinct roles: `Group Supervisor` (`GS`), `Operations Room Operator` (`OPS`), `System Admin` (`ADM`), `Ministry Viewer` (`MV`), `Hotel Inventory Staff` (`HIS`), and `Hotel Operations Staff` (`HOS`). A seventh "Hotel Admin" role MUST NOT be introduced; `ADM` is a platform/Ministry administrator and never hotel staff.

**Independently Toggleable Per-Hotel Capability Flags (`D-027`, `D-043`):** On top of the always-on inventory/lifecycle baseline, capabilities MUST be configured independently per hotel using:
- Five Feature 001 flags (`D-027`): `cap_device_health`, `cap_live_location`, `cap_route_compliance_off_route`, `cap_sos_awareness_readonly`, and `cap_sos_response`.
- Sixth Feature 002 flag (`D-043`): **`cap_journey_operations`** (`DEFAULT 0` for all existing hotels, independent of the five existing flags, never granted to `HIS`, explicitly enabled per authorized hotel).

*Inventory-only*, *Partially integrated*, *Monitoring-enabled*, and *SOS-enabled* remain illustrative profiles rather than fixed enums.

**Hotel Journey Governance & Exclusive `HOS` Allowlist (`D-020`, `D-029`, `D-043`):**
- `ADM` / `OPS` manage and publish approved Hajj/Umrah journey templates and scholarly-approved religious content packages.
- `HIS` remains strictly limited to watch-pool inventory, temporary assignment, return/reset, maintenance, Keep-the-Watch status, checkout/reset Route Sync (`D-029`), and (in Feature 002+) selecting an approved journey template, setting permitted non-religious preferences, and initiating `Hotel Provisioning Channel` sync (`D-043`). `HIS` MUST NEVER create/edit religious rules or approved sequences, and MUST NEVER inherit monitoring, location, ritual progression, assistant interactions, or SOS permissions.
- `HOS` exercises only the operational capabilities explicitly enabled for its assigned hotel. When `cap_journey_operations = 1` and strictly for currently staying guests (`hotel_stays.hotel_view_active = 1`), `HOS` is exclusively permitted to: (1) adjust assembly point/walking route within approved group routes, (2) update non-religious interface/guidance preferences (language, volume, default visual mode), (3) trigger `operational_sync`, and (4) view compact `guide_referral` / `ritual_sequence_conflict` summaries to coordinate/escalate with the assigned supervisor or `OPS`. `HOS` MUST NEVER modify ritual type, religious rules, exceptions, ritual completion state, or scholarly-approved content, and MUST NEVER access detailed ritual history, raw voice/assistant logs, detailed historical tracks (`D-038`), or medical values (`D-022`, `D-037`).

**Strict Cross-Hotel Isolation & Central Oversight (`D-006`, `D-015`, `D-024`, `D-038`):** No hotel account may access another hotel's watches, pilgrims, stays, routes, journeys, provisioning jobs, alerts, or operational records. `GS` accesses only assigned group(s), receiving only the minimum necessary journey and alert information for assigned operational responsibilities (`D-050`), without unrestricted historical tracks or direct watch commands (`D-029`, `D-038`). `OPS` retains continuous platform-wide operational oversight across all hotels, groups, watches, and alerts regardless of each hotel's participation level. `MV` remains read-only with aggregate reports and summary metrics only (**zero PII**). `ADM` manages hotels, capabilities, users, watches, templates/routes, settings, PDPL consent flags/anonymisation, and self-logged CSV audit exports without inheriting SOS handling, medical values, or detailed historical tracks.

*Rationale:* Enables heterogeneous hotel partnerships while preserving least privilege, strict separation of duties, religious-content integrity, tenant isolation, and unbroken national oversight (`D-001` rev. `D-019`, `D-006`, `D-015`, `D-020`, `D-022`, `D-023`, `D-024`, `D-027`, `D-029`, `D-035`, `D-038`, `D-040`, `D-043`).

### V. Watch Lifecycle Integrity, User-Change Separation & Mandatory Handoff

The data model and system architecture MUST explicitly distinguish (`D-019`, `D-024`):
1. Hotel-owned or hotel-managed inventory (without locking legal ownership to one commercial party before policy approval),
2. Watch-to-hotel assignment,
3. Temporary watch-to-pilgrim assignment (anchored to explicit active `hotel_stays`),
4. Watch return, cleaning/reset, maintenance, and reassignment history,
5. Permanent ownership transfer / **Keep-the-Watch** status (when applicable), and
6. Secure data separation and personal-data deletion when a watch changes users.

**Active-Alert Guards & Mandatory Handoff / Soft-Gate Disposition (`D-032`, `D-050`):**
- Existing strict **hard-block** guards preventing Watch Return and Keep-the-Watch while an open **`SOS`** or **`off_route`** alert exists remain **unchanged** (`D-032`).
- In Feature 002+, an unresolved **`guide_referral`** or **`ritual_sequence_conflict`** alert MUST **NEVER** be silently auto-closed as resolved merely because a hotel stay ended or the pilgrim checked out (`D-050`). Before Watch Return, the system MUST require an **explicit disposition** for each relevant open alert (*Resolved with assistance*, *Handed over to an authorized guide or `OPS`*, or *Unresolved and formally escalated to an authorized responsible party*), recording disposition, responsible actor, timestamp, and audit trail. A documented handoff permits Return + Complete Clean & Wipe even when the underlying issue remains unresolved, provided operational responsibility has been formally transferred.

**Watch Return and Reassignment (`D-019`, `D-024`, `D-032`, `D-050`):** Follows a two-step workflow: (1) Return transitions the watch to `Returned / Pending Reset`, immediately separates the previous pilgrim's PII from the hotel's operational view, and auto-clears assignment-specific `low_battery`/`lost_connection` alerts; (2) an explicit **Complete Clean & Wipe** action securely wipes all previous pilgrim personal data, routes, journey plans, ritual state, and local assistant interaction history from the simulated watch, increments `state_epoch` (protecting against stale browser state), and returns the watch to `Available`. Hotels retain only non-PII inventory/lifecycle metadata.

**Keep-the-Watch Ownership Transfer (`D-019`, `D-024`, `D-032`, `D-036`, `D-050`):** When the current pilgrim permanently keeps the watch, it exits the hotel's inventory and management boundary (`current_hotel_id = NULL`), immediately ending all hotel personal-data access and operational association (hotel visibility of any unresolved alert ends immediately while the unresolved alert record remains intact and available to authorized non-hotel responders `GS`/`OPS`) without silently discarding unresolved alert records. The system MUST **NOT** automatically wipe the current pilgrim's authorized personal/journey data merely because ownership transfers to that same pilgrim. Operational continuity may continue for the same pilgrim (`kept_by_pilgrim_id`) under approved consent and retention rules with zero previous-hotel visibility (`D-036`). Any **subsequent transfer to another person** MUST execute a full secure user-change and wipe process (verified in simulation via `Simulate Subsequent User Transfer & Wipe`).

Watch reassignment MUST preserve historical movement tracks and personal incident records strictly under the **original pilgrim's identity** (or `anonymized_token`), accessible exclusively to `OPS` (`D-015`, `D-024`, `D-038`).

*Rationale:* Prevents cross-pilgrim data leakage on reused watches, protects unresolved pilgrim guidance issues from disappearing at checkout, avoids destructively wiping a pilgrim's own device on same-person ownership transfer, and preserves audit integrity (`D-015`, `D-019`, `D-024`, `D-032`, `D-033`, `D-036`, `D-050`).

### VI. Shared Simulation Core, Measurable Verification & Honest Readiness Separation

Both the interactive **Virtual Watch UI** and the automated **Scenario Simulator** MUST be powered by a **single shared watch logic core** (`packages/watch-core`) synchronized via a shared **Simulation Clock** (`1×`, `10×`, `60×`, pause, manual step; read-only for authenticated roles, mutated strictly by `OPS` and `ADM` per `D-034`, `D-039`) so interactive demonstrations and automated runs cannot drift in behaviour (`D-007`).

**Automated Verification:** Mandatory automated verification suites MUST validate safety/SOS, ritual rules & bounded AI safety, privacy/PDPL, medical/track isolation, watch lifecycle wipe/handoff/separation, `6-role × capability` RBAC, cross-hotel isolation, offline/channel separation, audit-log immutability, and acceptance invariants before a feature is considered technically complete. Red-green test-first ordering is not mandated by this constitution.

**Feature 001 Protected Acceptance Criteria (`D-010`):**
- Every simulated SOS reaches the dashboard (including after offline periods) with no loss and no duplicates.
- Connected SOS appears within **30 seconds**; unacknowledged SOS escalates at **3 minutes** with **2-minute** re-flagging.
- **30 m off route for 60 seconds** triggers an off-route alert; **5 seconds** does not.
- A **50-pilgrim scenario** runs without data loss.
- Full `6-role × capability` RBAC and cross-hotel isolation tests pass across multiple synthetic hotel profiles with a complete immutable audit log.

**Feature 002 Four-Pillar Measurable Acceptance Criteria (`D-051`):**
1. **Feature 001 regression protection** (all existing relevant tests pass; any intentional change requires updated tests and an approved decision record).
2. **Ritual and assistant safety** (executable tests for Umrah, Hajj Tamattu/Qiran/Ifrad, variations, and exceptions; proving GPS alone never completes a ritual, uncertain/conflicting states trigger safe guidance or human escalation, `draft_synthetic` content cannot deploy as production-approved, and NLU cannot mutate ritual state or issue unsupported rulings — defined using **measurable safety tests, prohibited behaviors, and explicit acceptance thresholds**, never absolute "zero hallucinations" or "zero defects" claims).
3. **Integration, offline, and E2E verification** (hotel provisioning, offline watch operation, Arabic audio, dual-mode map simulation, RBAC/tenant isolation, provisioning vs. Field IoT channel separation, intermittent connectivity/retry/ack/dedupe, zero public internet requests).
4. **Hardware feasibility and external readiness** (documented hardware-neutral feasibility study plus the 5-gate External Readiness Register).

**Honest Readiness Separation (`D-051`):** **Technical Completion** of software, simulation, tests, documentation, and feasibility deliverables MUST **NEVER** be represented as production readiness, religious approval, legal PDPL compliance certification, or proven physical hardware readiness while any external gate remains open.

*Rationale:* Enforces objective, repeatable engineering verification without blocking software progress or over-claiming unvalidated external readiness (`D-002`, `D-003`, `D-007`, `D-010`, `D-023`, `D-024`, `D-034`, `D-039`, `D-041`, `D-051`).

### VII. Phased Scope Discipline, Hardware-Neutral Feasibility & Full Traceability

Architecture, design, and planning decisions MUST prioritize **legal compliance, safety, low cost, and maintainable architecture** (`D-018`).

**Baseline Preservation (`D-041`):** Feature 001 (`specs/001-phase1-simulation-platform/`) MUST remain preserved as a protected historical baseline. New independent companion capabilities MUST be built incrementally as **Feature 002** (`specs/002-ai-ritual-companion/`), reusing existing infrastructure rather than rewriting completed work.

**Hardware-Neutral Feasibility Study (`D-049`):** Before committing to physical hardware procurement, firmware development, or manufacturing, Feature 002 MUST deliver a hardware-neutral feasibility study comparing at least a **dual-processor architecture** (low-power always-on MCU + wake-on-demand application processor) and a **single-processor wearable application architecture** (Embedded Linux or wearable-class SoC), establishing measurable engineering budgets and bench/field validation criteria for CPU/RAM, storage, map/audio/NLU package sizes, battery endurance, thermal behavior in Saudi environmental conditions, GNSS and indoor limitations, speaker audibility in crowded noise, microphone/ASR feasibility, display/haptics usability, IoT power/connectivity, and durability. The hardware architecture decision MUST remain **open** until validated evidence exists.

**Full Traceability & Open-Question Discipline (`D-018`, `D-019`):** Every feature and requirement from `IDEA.docx` MUST remain explicitly accounted for; nothing MAY be silently removed or downgraded. All superseded or deferred items and all unresolved commercial, legal, scholarly, map-licensing, hardware, and regulatory questions MUST remain explicitly documented until formally decided by the Product Owner.

*Rationale:* Prevents unapproved scope drift, premature hardware lock-in, and hidden assumptions across every SDD gate (`IDEA.docx` Part 1.4; `D-002`, `D-003`, `D-018`, `D-019`, `D-041`, `D-049`, `D-051`).

### VIII. Ritual Rules Governance, Non-GPS Verification & Bounded AI Safety

Feature 002+ ritual guidance MUST support **Umrah**, **Hajj Tamattu**, **Hajj Qiran**, and **Hajj Ifrad**, including principal stages, approved variations, and relevant approved exceptions/accommodations for elderly pilgrims and people requiring assistance (`D-044`). The rules architecture MUST be versioned, testable, and extensible.

**Deterministic Authority & Bounded AI (`D-046`):**
- The **deterministic `Ritual Rules Engine`** MUST be the **sole authority** for ritual progression, ritual state transitions, and determining which approved next steps are available.
- The **on-device NLU / retrieval layer** MAY interpret supported user intents and retrieve approved pre-authored responses injected with current journey context, but MUST **NEVER** independently modify ritual state, invent ritual rules, issue independent religious rulings, or override the Rules Engine.
- **Graceful Deterministic Fallback:** If the NLU/retrieval layer is unavailable or disabled, the watch MUST continue providing all essential functions through deterministic rules, large buttons, icons, Arabic audio guidance, and haptic feedback.

**Conservative Contextual Verification (`D-045`):**
- GPS, geofencing, time, and available sensor readings MUST be used **only as contextual signals** to suggest the next step and detect possible inconsistencies or out-of-order movement.
- A ritual MUST **NEVER** be marked completed solely because of location, movement, elapsed time, or sensor readings.
- Pilgrims MUST explicitly confirm each step (*Completed*, *Not Completed*, or *Not Sure / Unsure*).
- When uncertainty or a possible sequence conflict occurs, the watch MUST explain the situation in simple Arabic, ask for confirmation when appropriate, offer access/referral to an authorized guide, and never issue an independent religious ruling.

**Traceable Scholarly Approval Gate (`D-044`, `D-051`):**
- Every ritual rule, exception, religious guidance text, and Arabic audio script MUST carry traceable approval metadata: **`content_version`**, **`approval_status`** (`draft_synthetic` vs. `scholarly_approved`), **`reviewer / approving authority`**, **`approved_at`**, and **`provenance`**.
- Synthetic or unverified content MUST remain explicitly marked as **`draft_synthetic`**, MUST be blocked from production deployment, and MUST NEVER be presented as approved religious guidance.
- Feature 002 software itself MUST NOT claim to provide qualified scholarly approval. The system MUST NEVER invent religious rulings or assume that a religious exception applies automatically; unresolved or disputed religious cases MUST be referred to an authorized religious guide.

*Rationale:* Protects pilgrims against religious errors, generative AI hallucinations, and GNSS multipath errors inside multi-level Holy Sites while keeping on-device intelligence deterministic, auditable, and wearable-feasible (`D-044`, `D-045`, `D-046`, `D-049`, `D-051`).

## Operational Boundaries, Offline Map & External Readiness Constraints

- **Feature 001 Protected Baseline:** Groups/assembly points, approved routes, last-known location/timestamp, battery/connection status, adaptive modular Hotel Dashboard across multiple synthetic hotel capability profiles (`D-023`), simulated SMS/push/voice Notification Log, optional External Reference ID (`D-012`), aggregate daily reports with CSV export (PDF optional), and self-contained local/demo-server hosting with zero mandatory cloud or live external integrations (`D-016`).
- **Software-Only Simulation Scope (Features 001 & 002):** Physical watch hardware/PCB/enclosure, embedded firmware, live IoT RF transmissions, live Nusuk/SMS/voice gateways, real pilgrim tracking, and Saudi field testing remain outside software simulation execution until required hardware validation, legal review, and regulatory approvals are completed (`D-002`, `D-003`, `D-012`, `D-041`).
- **Offline Real Geographic Map (`D-013`, `D-034`, `D-042`):** Dashboard maps (and on-demand Feature 002+ watch maps) MUST cover the **Haram area, Mina, Arafat, and Muzdalifah** from regional overview down to street and building-footprint detail using locally stored, legally reusable data with proper attribution and zero live online tile dependencies. In software simulation, runtime map archives stay outside `frontend/public/` and are served via authenticated byte-range requests; physical watch local map storage and rendering remain independently validated under Gate 2 and Gate 4. Dataset availability, exact coverage, licensing, and physical watch rendering performance remain **OPEN / UNVERIFIED**.
- **Five Mandatory External Readiness Gates (`D-051`; tracked in `data/PRE-DEMO-GATES.md`):**
  1. **Gate 1 — Scholarly Approval:** Qualified scholarly review and sign-off metadata for Umrah/Hajj rules, exceptions, assistant responses, and Arabic audio scripts/recordings (`D-044`, `D-045`, `D-047`).
  2. **Gate 2 — Offline Map Source, Licensing, Coverage & Watch Performance:** Legal reuse clearance, attribution, full 4-site coverage (`SC-008` / `T071`), and physical watch rendering validation (`D-013`, `D-042`).
  3. **Gate 3 — Saudi PDPL Legal Review:** Data-controller/processor split, legal classification of ritual/journey data, operationally necessary vs. optional collection, consent, and retention triggers (`D-008`, `D-050`).
  4. **Gate 4 — Hardware Laboratory & Field Validation:** Measured validation of CPU/RAM, storage, battery, Saudi thermal limits, GNSS/indoor limits, speaker audibility in crowds, optional mic/ASR, haptics/display, IoT power, and durability (`D-003`, `D-042`, `D-047`, `D-049`).
  5. **Gate 5 — Saudi Communications & Regulatory Approvals:** Including **CST** approvals/certification for the selected `Field IoT Channel` radio technology (`D-003`, `D-048`).
- **Deferred & Open Items:** Commercial policies (`D-019`: legal watch ownership, pricing, season rentals, deposits, Keep-the-Watch eligibility, warranty, connectivity subscriptions), final bilingual notification copy (`CHK012`), IMU/BLE indoor positioning, OTA/Secure Boot/Secure Element, remote watch disable, cellular fallback, crowd prediction, advanced ETA, smart route recommendation, anomaly detection, charging stations, maintenance centers, logistics, insurance, and IP registrations remain deferred or open in `DECISIONS.md`.

## Verification Gates, Hardware Feasibility & Artifact Alignment

- **Evaluation Sequence:** Outputs MUST be evaluated by the project team first, followed by a demonstration to the Saudi Ministry of Hajj and Umrah (`D-010`).
- **Mandatory Automated Verification:** Feature 001 regression coverage (SOS delivery/dedupe/offline retry, <=30 s connected latency, 3-min/2-min SOS escalation, 5-min single off-route escalation, `Co-Tier 1` lock & `D-035` per-alert-type eligibility, 30 m/60 s vs. 5 s off-route filter, 50-pilgrim lossless simulation, `6-role × 5-flag` RBAC, cross-hotel isolation, medical/track isolation, Return wipe vs. Keep-the-Watch separation, audit immutability) MUST stay green alongside Feature 002's four-pillar suite (Umrah/Tamattu/Qiran/Ifrad & exception rules, non-GPS confirmation, `draft_synthetic` production block, bounded NLU safety thresholds, `cap_journey_operations` allowlist/denylist, mandatory handoff / soft-gate disposition, dual-channel separation, offline Arabic audio, zero-internet E2E, and hardware feasibility deliverable) (`D-010`, `D-020`–`D-051`).
- **Artifact Alignment:** All downstream specifications, plans, tasks, checklists, and reviews MUST use canonical terminology from `docs/glossary.md`, maintain decision traceability against `DECISIONS.md` (`D-001`–`D-051`), preserve Feature 001 baseline artifacts untouched, and keep all open external gates synchronized with `data/PRE-DEMO-GATES.md`.

## Governance

- **Authority & Companion References:** This constitution supersedes ad-hoc practices across all Spec-Driven Development gates (`speckit-specify`, `speckit-clarify`, `speckit-plan`, `speckit-tasks`, `speckit-analyze`, `speckit-implement`). This constitution and `DECISIONS.md` (`D-001`–`D-051`, `IDEA.docx` traceability table, and Open Questions) are **both authoritative project records within their respective scopes**; `docs/glossary.md` is the authoritative companion reference for canonical terminology; `data/PRE-DEMO-GATES.md` is the authoritative register for open external readiness gates. Neither this constitution nor `DECISIONS.md` automatically overrides the other when an inconsistency is discovered; any conflict MUST be flagged and referred to the Product Owner for explicit review and approval before modifying either record. `IDEA.docx` remains the original requirements source; where it conflicts with approved records, the approved records govern.
- **Amendment Procedure:** Amendments MUST receive **explicit Product Owner approval**, document rationale, update `Last Amended` in ISO `YYYY-MM-DD` format, include a temporary Sync Impact Report for review, and synchronize `DECISIONS.md` whenever an approved decision is added, revised, or superseded.
- **Versioning Policy (Semantic Versioning):**
  - `0.x.y` (Pre-ratification draft): Applied prior to formal ratification of `1.0.0` on `2026-12-22`.
  - `MAJOR` (`X.0.0`): Backward-incompatible removal or redefinition of a core principle or governance boundary (e.g., `2.0.0` redefining Principle I for Feature 002+ dual-mode watch maps and transport-agnostic dual channels, and adding Principle VIII).
  - `MINOR` (`x.Y.0`): New principle/section added or materially expanded governing rules without backward-incompatible redefinition.
  - `PATCH` (`x.y.Z`): Clarifications, wording refinements, or non-semantic fixes.
- **Compliance Review Expectations:** Every specification, plan, task breakdown, checklist, and review MUST verify compliance with Principles I–VIII, confirm no open questions or external readiness gates were silently finalized, confirm Feature 001 remains protected against regression, and confirm no `IDEA.docx` requirements were silently dropped.

**Version**: 2.0.0 (Formally Ratified: 2026-12-23) | **Originally Ratified (v1.0.0)**: 2026-12-22 | **Last Amended**: 2026-12-23
