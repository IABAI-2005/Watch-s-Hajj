# Feature Specification: Phase 1 Simulation Platform — Smart Pilgrim Watch

**Feature Branch**: `001-phase1-simulation-platform`

**Created**: 2026-12-22

**Status**: Draft

**Input**: Phase 1 software-only simulation platform derived from ratified [constitution.md](../../.specify/memory/constitution.md) (v1.0.0), [DECISIONS.md](../../DECISIONS.md) (D-001–D-034), [glossary.md](../../docs/glossary.md), and [IDEA.docx](../../IDEA.docx).

## Clarifications

### Session 2026-12-22

- Q: Once a Tier 1 responder acknowledges an SOS alert (locking ownership), how should Tier 2 intervention, manual Tier 1 escalation, and repeat SOS presses from the same pilgrim behave? → A: Tier 1 may manually escalate an acknowledged SOS to Tier 2 at any time; Operations Room Operator (Tier 2) may intervene/take over and close any active or acknowledged SOS with an audit-logged reason; repeat SOS presses while an SOS is already open append a timestamped follow-up event to the existing active incident rather than creating a duplicate incident.
- Q: How should the system handle an unacknowledged off-route alert after it escalates to Tier 2, repeated off-route deviations while an alert is still open, and cases where no configured Tier 1 responder is available? → A: Off-route escalates once to Tier 2 at the configured timeout (default 5 min) without 2-minute SOS-style repeat re-flagging; repeated deviations while an off-route alert is already open attach updated coordinates/events to the existing open alert rather than opening duplicates; if the configured Tier 1 responder is absent or lacks `route_compliance_off_route`, the alert routes immediately to Tier 2 (Operations Room Operator) with the fallback audit-logged.
- Q: How should Phase 1 enforce watch return/reset gating, active-alert preconditions, and testing of a subsequent user transfer on a kept watch? → A: Block Watch Return and Keep-the-Watch transfer while an open SOS or off-route alert exists; enforce a two-step return (Return moves watch to `Returned / Pending Reset` and immediately removes hotel PII view, then explicit Complete Clean & Wipe wipes the simulated watch and moves it to `Available`); expose a Phase 1 simulation action (`Simulate Subsequent User Transfer & Wipe`) on `Ownership Transferred / Kept` watches.
- Q: When manual deletion/anonymisation (or 90-day retention expiry) is executed on a synthetic pilgrim profile, how should it interact with historical tracks, audit logs, aggregate daily reports, and active watch assignments/alerts? → A: Block deletion/anonymisation while the pilgrim has an active watch assignment or open SOS/off-route alert; when executed, irreversibly scrub/anonymise all PII and medical fields (name, passport/ID, External Reference ID, blood type, chronic illnesses) and replace identity links with a non-reversible anonymous token while preserving pseudonymised historical tracks, alert counts, daily-report aggregates, and immutable audit entries.
- Q: How should the offline Makkah & Holy Sites dashboard map handle viewport bounds/detail, and what simulation clock controls should Phase 1 expose across the Virtual Watch UI and Scenario Simulator? → A: Offline map covers the Haram area, Mina, Arafat, and Muzdalifah from regional overview down to street and building-footprint detail with constrained viewport (or clear "outside offline coverage" indicator) so no broken tiles ever appear; expose shared simulation clock controls (`1×`, `10×`, `60×`, pause, and manual time-advance step) synchronized across the Virtual Watch UI and Scenario Simulator.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pilgrim Standalone Waypoint Guidance & Long-Press SOS (Priority: P1)

An elderly or low-literacy pilgrim uses the standalone **Virtual Watch UI** (powered by the shared watch logic core) to follow a pre-loaded **Waypoint Route** to an **Assembly Point** without a phone or internet connection. When the pilgrim deviates from the route, the watch detects the deviation after a confirmation delay; when the stored route is older than the configured threshold, the watch displays an **Outdated-Route Warning**. In an emergency, the pilgrim performs a long press on the SOS control with no extra confirmation step, receives immediate vibration and audio confirmation cues, and cannot cancel the alert from the watch. If offline, telemetry and SOS packets are stored locally and retried automatically upon reconnection with zero loss and zero duplicates.

**Why this priority**: Standalone accessible navigation and reliable distress signalling are the core value proposition and highest-safety invariant of Smart Pilgrim Watch (Constitution Principles I, II, VI; D-002, D-004, D-007, D-009, D-011, D-014, D-017).

**Independent Test**: Open the Virtual Watch UI, load a synthetic Waypoint Route, walk along and off the route, toggle offline mode, trigger a long-press SOS, reconnect, and verify guidance cues, outdated-route warning, deviation filtering (30 m / 60 s triggers vs. 5 s does not), immediate SOS feedback, non-cancellability, and deduplicated delivery upon reconnection.

**Acceptance Scenarios**:

1. **Given** a pilgrim has a pre-loaded Waypoint Route and no internet/phone connection, **When** simulated positioning advances along the route, **Then** the Virtual Watch UI renders directional arrows, visual symbols, vibration/sound indicators, and bilingual Arabic/English labels without displaying on-watch map tiles or relying on text alone.
2. **Given** a pilgrim moves 30 m off the active Waypoint Route for 5 seconds and returns, **When** the watch evaluates deviation, **Then** no off-route alert is generated.
3. **Given** a pilgrim remains 30 m off the active Waypoint Route for 60 continuous seconds, **When** the watch evaluates deviation, **Then** the watch enters the deviated state and emits an off-route alert packet.
4. **Given** a pilgrim's stored route exceeds the configured age/version threshold, **When** the watch is active, **Then** it displays an Outdated-Route Warning until cleared by Route Synchronization.
5. **Given** a pilgrim holds the SOS control for the configured long-press duration, **When** the press completes, **Then** an SOS Emergency Packet is queued/sent immediately with no additional confirmation step, the watch emits immediate vibration and audio confirmation feedback, and no pilgrim cancel control is offered.
6. **Given** the watch is disconnected when an SOS is triggered, **When** connectivity is restored after repeated retries, **Then** the SOS packet is delivered to the dashboard exactly once with no loss and no duplicates.

---

### User Story 2 - Two-Tier SOS & Off-Route Escalation with Single-Owner Accountability (Priority: P1)

Authorized human responders receive and handle SOS and off-route alerts under configurable Tier 1 routing (`Supervisor-only`, `Hotel-only` for SOS-enabled hotels, or `Co-Tier 1`). In `Co-Tier 1` mode, both authorized Tier 1 parties receive the alert, and the first human acknowledgement locks single accountable ownership in the audit log. Unacknowledged SOS alerts escalate automatically to Tier 2 (**Ministry-Designated Operations Room**) after 3 minutes and are re-flagged every 2 minutes until acknowledged. Every SOS and off-route alert must be closed by an explicit human action (including classifying accidental SOS alerts as **False Alarm**). All simulated SMS, push, and voice dispatches appear in the in-app **Notification Log**.

**Why this priority**: Human-in-the-loop response with unambiguous accountability and a hard 3-minute Ministry escalation backstop is a critical safety requirement (Constitution Principle II; D-005, D-009, D-010, D-012, D-015, D-021).

**Independent Test**: Run simulated SOS and off-route events across `Supervisor-only`, `Hotel-only`, and `Co-Tier 1` configurations; verify first-to-acknowledge ownership lock, unauthorized acknowledgement rejection, 3-minute Tier 2 escalation, 2-minute re-flagging, human-only closure (including False Alarm), off-route closure persistence after route return, and Notification Log entries.

**Acceptance Scenarios**:

1. **Given** an SOS is triggered while connected, **When** telemetry reaches the platform, **Then** the SOS appears on the authorized Tier 1 dashboard(s) within 30 seconds and simulated SMS/push/voice notifications are recorded in the Notification Log.
2. **Given** `Co-Tier 1` routing is configured for a pilgrim whose hotel is SOS-enabled and who has an assigned Group Supervisor, **When** an SOS is triggered, **Then** both authorized parties receive the alert, the first human to acknowledge becomes the sole recorded owner in the audit log, and unauthorized hotels or users are blocked from acknowledging or closing it.
3. **Given** an SOS alert remains unacknowledged for 3 minutes, **When** the escalation timer expires, **Then** the alert escalates automatically to Tier 2 (`Operations Room Operator`) and is re-flagged every 2 minutes until acknowledged.
4. **Given** an active SOS alert was triggered accidentally, **When** the accountable Tier 1 or Tier 2 responder closes it, **Then** it can be resolved as **False Alarm** with full audit logging of actor, timestamp, and reason.
5. **Given** an off-route alert is active and the pilgrim subsequently returns to the route, **When** the system processes the updated position, **Then** the off-route alert remains open until explicitly acknowledged and closed by an authorized human responder.
6. **Given** an off-route alert is active under its configured Tier 1 routing (`Supervisor-only`, `Hotel-only` for monitoring/off-route-enabled hotels, or `Co-Tier 1` with first-to-acknowledge ownership lock) and remains unacknowledged past its configurable escalation timeout (default **5 minutes**), **When** the timer expires, **Then** it escalates **once** to Tier 2 (`Operations Room Operator`) without 2-minute SOS-style repeat re-flagging; repeated deviations while the alert is open attach to the existing alert without creating duplicates; and if the configured Tier 1 responder is absent or lacks `route_compliance_off_route`, the alert routes immediately to Tier 2 with the fallback audit-logged.
7. **Given** a Tier 1 responder has acknowledged an SOS alert (locking ownership), **When** Tier 1 manually escalates or `Operations Room Operator` (Tier 2) intervenes to take over and close the SOS, **Then** the handoff/override succeeds with an audit-logged reason; any repeat long-press SOS while the SOS incident remains open appends a timestamped follow-up event to that existing incident instead of creating a duplicate incident.

---

### User Story 3 - Configurable Multi-Hotel Operations, Watch Inventory Lifecycle & Strict Isolation (Priority: P1)

Multiple synthetic hotels with different capability profiles (for example, *Inventory-only*, *Partially integrated / Monitoring-enabled*, and *SOS-enabled*) share one **Adaptive Modular Hotel Dashboard** built from shared components. `Hotel Inventory Staff` manage watch-to-hotel pools, temporary watch-to-pilgrim assignments, returns, clean/reset workflows, reassignment history, and optional **Keep-the-Watch** ownership transfers without ever inheriting monitoring, location, or SOS permissions. `Hotel Operations Staff` see only the monitoring or SOS modules explicitly enabled for their hotel, and **never** see medical data (even during active SOS). Strict cross-hotel isolation prevents any hotel from viewing another hotel's data. Returning a watch immediately separates the previous pilgrim's PII from the hotel view and wipes the simulated watch, whereas same-pilgrim Keep-the-Watch transfer ends hotel access/association without automatically wiping that pilgrim's own data.

**Why this priority**: The hybrid Ministry + multi-hotel operational model, lifecycle data separation, medical-data prohibition, and cross-hotel isolation are core architectural invariants (Constitution Principles III, IV, V; D-001 rev. D-019, D-020, D-022, D-023, D-024).

**Independent Test**: Sign in as `Hotel Inventory Staff` and `Hotel Operations Staff` across at least three synthetic hotels with different capability profiles; confirm adaptive module visibility, strict cross-hotel access denial, zero medical-field exposure even during active SOS, Watch Return wipe vs. same-pilgrim Keep-the-Watch non-wipe separation, and preserved original-pilgrim track ownership.

**Acceptance Scenarios**:

1. **Given** an *Inventory-only* hotel, a *Monitoring-enabled* (or *Partially integrated*) hotel, and an *SOS-enabled* hotel are seeded in Phase 1, **When** staff log in to each hotel's dashboard, **Then** the inventory/lifecycle module is always visible while Monitoring and SOS modules appear and function only when enabled for that hotel.
2. **Given** a hotel has Monitoring and SOS capabilities enabled, **When** a `Hotel Inventory Staff` user logs in, **Then** they can perform inventory/lifecycle actions only and are denied access to live locations, route alerts, and SOS actions.
3. **Given** a pilgrim with consent-gated medical data has an active SOS at an SOS-enabled hotel, **When** any hotel account views the pilgrim or SOS alert, **Then** medical fields (`blood type`, `chronic illnesses`) are never exposed.
4. **Given** Hotel A and Hotel B both have watches and pilgrims, **When** any user from Hotel A attempts to access Hotel B's watches, pilgrims, routes, alerts, or operational records, **Then** access is strictly denied and logged.
5. **Given** a pilgrim returns a watch with no open SOS or off-route alert, **When** the two-step return-and-reset workflow runs, **Then** Return moves the watch to `Returned / Pending Reset` and immediately removes previous pilgrim personal data from the hotel's operational view, an explicit **Complete Clean & Wipe** action securely wipes all previous pilgrim personal data from the simulated watch and moves it to `Available`, the hotel retains only non-PII inventory/lifecycle metadata, and historical tracks remain linked strictly to the original pilgrim for authorized Ministry/audit roles. (Return is blocked while an open SOS or off-route alert exists.)
6. **Given** the current pilgrim permanently keeps a watch with no open SOS or off-route alert under the **Keep-the-Watch** status, **When** the ownership transfer completes, **Then** the watch exits the hotel's inventory and management boundary, the hotel's personal-data access and operational association immediately end (retaining only non-PII inventory/transfer metadata), the current pilgrim's personal data is **not** automatically wiped from the watch, and the Phase 1 simulation action **Simulate Subsequent User Transfer & Wipe** executes the secure user-change and data-wipe process when testing transfer to another person. (Transfer is blocked while an open SOS or off-route alert exists.)

---

### User Story 4 - Central Ministry Oversight, Offline Makkah Map & Routine Operations (Priority: P2)

`Operations Room Operator` maintains continuous platform-wide visibility across all hotels, groups, watches, and alerts regardless of each hotel's participation level, while `Group Supervisor` accesses and operates only within their assigned group(s). The dashboard displays a **real geographic map** of Makkah and the Holy Sites (actual streets, buildings, and landmarks — not schematic) covering the **Haram area, Mina, Arafat, and Muzdalifah**, running **fully offline** using locally stored, legally reusable map data with proper attribution. Users manage groups, assembly points, approved routes, accommodation records, and optional external reference IDs, view last-known locations with timestamps plus battery and connection status, handle auto-clearing low-battery and lost-connection alerts, and issue Phase 1 simulated watch commands and Route Synchronization actions.

**Why this priority**: Central oversight, real offline Holy Sites geography, and routine operational tools are required for a credible Ministry demonstration (Constitution Principles I, IV; D-002, D-006, D-012, D-013, D-014, D-015, D-024).

**Independent Test**: Disconnect external internet access, open the Ministry Operations and Group Supervisor dashboards, verify real offline map rendering across all four Holy Sites with attribution, confirm Group Supervisor cannot view unassigned groups, observe low-battery/lost-connection auto-clear logging, and execute all three Phase 1 simulated watch commands plus Route Sync.

**Acceptance Scenarios**:

1. **Given** the demo host has zero external internet access, **When** an authorized operator opens the dashboard, **Then** the map renders actual streets, buildings, and landmarks from regional overview down to **street and building-footprint detail** covering the Haram area, Mina, Arafat, and Muzdalifah from locally stored, legally reusable data with visible license attribution, synthetic pilgrim locations/routes/alerts, and a constrained viewport (or clear "outside offline coverage" indicator) with zero broken tiles.
2. **Given** a `Group Supervisor` is assigned to Group 1 only, **When** they view the dashboard or query operational records, **Then** they see and act only on Group 1 and have zero access to other groups.
3. **Given** a pilgrim's watch triggers a low-battery or lost-connection alert, **When** battery charges above the threshold or connectivity resumes, **Then** the alert does not escalate to Tier 2, auto-clears automatically upon recovery, and logs every state transition.
4. **Given** an authorized user triggers a simulated **route switch**, **reporting interval / duty-cycle change**, or **ping / status request**, **When** the simulated watch receives the command, **Then** the watch updates state and acknowledges via simulated telemetry without performing real radio transmissions.
5. **Given** a watch carries an Outdated-Route Warning, **When** a simulated **Route Synchronization** action runs, **Then** the approved Waypoint Route is loaded onto the watch and the warning clears.

---

### User Story 5 - Saudi PDPL Privacy Workflows, Audit Log, Daily Reports & 50-Pilgrim Scenario Simulation (Priority: P2)

Authorized administrators and Ministry stakeholders demonstrate **Saudi PDPL** readiness using synthetic data only: capturing and revoking explicit consent for optional medical fields, configuring retention policies, performing manual deletion/anonymisation actions, and inspecting a complete audit log covering safety actions and sensitive-data access. `System Admin` manages users, hotels, per-hotel capability profiles, watches, approved routes, and the audit log without inheriting SOS handling or medical-data access. `Ministry Viewer` views read-only aggregate daily reports across the platform with zero PII and exports them to CSV (PDF optional). The automated **Scenario Simulator** executes a 50-pilgrim scenario sharing the exact same watch logic core as the Virtual Watch UI, and every interface toggles seamlessly between **Arabic (RTL)** and **English**.

**Why this priority**: Completes Phase 1 governance, privacy, reporting, bilingual usability, and scale-verification acceptance criteria prior to the Ministry demonstration (Constitution Principles III, VI, VII; D-007, D-008, D-010, D-011, D-015, D-016, D-022, D-024).

**Independent Test**: Run consent/revocation and manual deletion/anonymisation flows on synthetic profiles; verify `System Admin` cannot handle SOS or view medical data; verify `Ministry Viewer` reports contain zero PII and export valid CSV; switch UI between Arabic (RTL) and English; run a 50-pilgrim Scenario Simulator test and verify zero data loss and complete audit entries.

**Acceptance Scenarios**:

1. **Given** a synthetic pilgrim profile with no active watch assignment or open SOS/off-route alert, **When** consent is revoked or manual deletion/anonymisation (or 90-day retention expiry) is executed, **Then** all PII and medical fields (name, passport/ID, External Reference ID, blood type, chronic illnesses) are irreversibly scrubbed/anonymised and identity links are replaced with a non-reversible anonymous token while preserving pseudonymised historical tracks, alert counts, daily-report aggregates, and immutable audit entries. (Deletion/anonymisation is blocked while an active watch assignment or open SOS/off-route alert exists.)
2. **Given** a `System Admin` user attempts to acknowledge/close an SOS alert or view pilgrim medical fields, **When** the request is processed, **Then** access is denied and logged.
3. **Given** a `Ministry Viewer` opens Daily Reports, **When** viewing or exporting CSV, **Then** only aggregate operational metrics appear (e.g., active pilgrims, SOS count, average response time, escalations, off-route alerts, false alarms, low-battery/offline counts) with zero personal data.
4. **Given** the Scenario Simulator runs a 50-pilgrim scenario (using synchronized simulation clock controls: `1×`, `10×`, `60×`, pause, and manual time-advance step) including offline periods, retries, off-route events, and SOS alerts, **When** the simulation completes, **Then** zero telemetry or SOS records are lost or duplicated and every state/access event is present in the audit log.
5. **Given** any user switches the interface language to Arabic, **When** views re-render, **Then** layout and labels switch cleanly to Arabic (RTL) and back to English without loss of functionality.

### Edge Cases

- **Offline burst & duplicate delivery:** When a disconnected watch queues multiple telemetry updates plus an SOS and retries repeatedly on unstable connectivity, the server must ingest each event once with no loss and no duplicate SOS alerts.
- **Simultaneous `Co-Tier 1` acknowledgement race:** If a `Group Supervisor` and an authorized `Hotel Operations Staff` user attempt to acknowledge the same SOS simultaneously, exactly one acknowledgement wins the ownership lock and the second receives a clear already-claimed state; both attempts are audit-logged.
- **Unauthorized hotel or user SOS action:** An *Inventory-only* hotel, a *Monitoring-enabled* hotel without SOS capability, `Hotel Inventory Staff`, `System Admin`, `Ministry Viewer`, or a different hotel attempting to acknowledge/close an SOS must be blocked and logged.
- **Pilgrim returns to route before off-route closure:** The off-route alert must stay open until explicitly closed by an authorized human responder (returning to the route may be noted as context, never auto-closing the alert).
- **Watch Return vs. same-pilgrim Keep-the-Watch vs. subsequent transfer:** Returning a watch wipes the simulated device immediately; transferring ownership to the *same* pilgrim ends hotel access/association without wiping that pilgrim's data; later transferring that personally owned watch to a *different* person triggers a secure user-change and wipe process.
- **Hotel medical-data request during active SOS:** Even for an SOS-enabled hotel with active ownership lock on an SOS, any request for `blood type` or `chronic illnesses` must be blocked.
- **Flapping battery/connection alerts:** Repeated low-battery or lost-connection enter/recover transitions must auto-clear without escalating to Tier 2 and must log every individual transition.
- **Zero-network demo environment:** Opening the dashboard offline must still display the real Makkah/Holy Sites map and all synthetic operational overlays with zero broken tile requests or external service dependencies.
- **Simulated command delivered to offline watch:** Queued commands (route switch, duty-cycle change, ping/status) must track pending/delivered state cleanly rather than silently succeeding or disappearing.
- **Repeat SOS press during an open incident:** Additional long-press SOS activations while an SOS incident is still open append a timestamped follow-up event to the existing incident rather than creating a duplicate incident.
- **Repeated off-route excursions & missing Tier 1 fallback:** Repeated deviations while an off-route alert is open attach to the existing alert without creating duplicates; if the configured Tier 1 responder is absent or lacks `route_compliance_off_route`, the alert routes immediately to Tier 2 (`Operations Room Operator`) with the fallback audit-logged.
- **Active-alert / active-assignment guards:** Watch Return and Keep-the-Watch transfer are blocked while an open SOS or off-route alert exists; PDPL deletion/anonymisation is blocked while an active watch assignment or open SOS/off-route alert exists.
- **Offline map coverage boundary:** Panning or zooming beyond the bundled Makkah/Holy Sites coverage area is constrained or displays a clear "outside offline coverage" boundary indicator without showing broken tiles.

## Requirements *(mandatory)*

### Functional Requirements

#### Watch Logic Core & Dual Simulation
- **FR-001**: System MUST implement a single shared watch logic core powering both the interactive **Virtual Watch UI** and the automated **Scenario Simulator**, including synchronized **simulation clock controls** (`1×`, `10×`, `60×`, pause, and manual time-advance step), ensuring identical behaviour across demonstrations and automated runs. *(D-007; Constitution VI)*
- **FR-002**: Watch logic MUST simulate standalone GNSS positioning along pre-loaded **Waypoint Routes** with **no on-watch map tiles** and without requiring a smartphone or internet connection. *(D-004; Constitution I; IDEA Part 1.4, 2.1)*
- **FR-003**: Virtual Watch UI MUST display visual symbols, directional cues (forward, right, left, arrived), vibration indicators, and sound cue indicators alongside Arabic and English labels, and MUST NOT rely on text alone. *(D-011, D-017; Constitution I; IDEA Part 1.4, 2.1)*
- **FR-004**: Watch logic MUST emit an **Outdated-Route Warning** when the stored Waypoint Route exceeds the configured age/version freshness threshold, and MUST clear that warning upon successful **Route Synchronization**. *(D-002, D-004, D-014; Constitution I; IDEA Part 2.1)*
- **FR-005**: Watch logic MUST detect route deviation with confirmation filtering such that being **30 m off route for 60 seconds** triggers an off-route alert while **5 seconds** off route does not. *(D-002, D-010; Constitution VI; IDEA Part 2.1, 9.1)*
- **FR-006**: Watch logic MUST trigger SOS via **long press only** with **no additional confirmation step**, provide **immediate vibration and audio confirmation feedback** once triggered and sent, and offer **no pilgrim cancellation** control on the watch. *(D-009; Constitution II; IDEA Part 2.1, 2.3)*
- **FR-007**: Watch logic MUST queue telemetry and SOS packets locally while disconnected, retry transmission upon reconnection, and guarantee **no loss and no duplicates**. *(D-002, D-010; Constitution II, VI; IDEA Part 2.1, 2.3)*
- **FR-008**: Watch logic MUST report battery percentage and connection status with updates, and simulated LoRaWAN payloads MUST carry only telemetry, SOS packets, and small commands with **zero personal identity or medical data** inside the payload. *(D-002, D-004, D-008; Constitution I, III; IDEA Part 2.1, 3.4, 4.1)*
- **FR-009**: Phase 1 MUST simulate the small-command set comprising **route switching**, **reporting interval / duty-cycle changes**, and **ping / status requests**, plus a separate **Route Synchronization** action — without permanently restricting future-phase commands (such as deferred remote watch disable). *(D-014; Constitution I; IDEA Part 2.1, 3.4, 5.2)*
- **FR-010**: The **Scenario Simulator** MUST execute multi-pilgrim runs (including a **50-pilgrim scenario** with offline periods, retries, off-route events, and SOS alerts) without data loss. *(D-007, D-010; Constitution VI)*

#### Emergency Alerting, Escalation & Notifications
- **FR-011**: Connected SOS packets MUST appear on authorized responder dashboards within **30 seconds**, and SOS/alert dispatches MUST generate in-app simulated SMS, push, and voice records in a **Notification Log**. *(D-010, D-012; Constitution II, VI; IDEA Part 2.3, 9.4)*
- **FR-012**: Tier 1 SOS routing MUST be configurable per hotel/group agreement across **`Supervisor-only`**, **`Hotel-only`** (SOS-enabled hotels only), and **`Co-Tier 1`**, without automatically assigning SOS responsibility to every hotel. *(D-021; Constitution II; IDEA Part 2.3)*
- **FR-013**: In **`Co-Tier 1`** mode, both authorized Tier 1 parties MUST receive the SOS alert, and the **first human acknowledgement** MUST atomically establish a single accountable owner recorded in the audit log; unauthorized hotels or users MUST be prevented from acknowledging or closing SOS alerts. Repeat long-press SOS triggers while an SOS incident is already open MUST append a timestamped follow-up event to the **existing active incident** rather than creating a duplicate incident. *(D-021; Constitution II)*
- **FR-014**: Unacknowledged SOS alerts MUST escalate automatically to Tier 2 (`Operations Room Operator` / Ministry-Designated Operations Room) after **3 minutes** and MUST be **re-flagged every 2 minutes** until acknowledged. Additionally, Tier 1 MAY **manually escalate** an acknowledged SOS to Tier 2 at any time, and `Operations Room Operator` (Tier 2) MAY **intervene/take over and close** any active or acknowledged SOS with an audit-logged reason. *(D-005, D-009, D-021; Constitution II; IDEA Part 2.3)*
- **FR-015**: Every SOS alert MUST be closed exclusively by explicit human action (including classifying accidental activations as **False Alarm**), with full audit logging. *(D-009, D-021; Constitution II; IDEA Part 2.2, 2.3)*
- **FR-016**: Unacknowledged **off-route alerts** MUST escalate **once** to Tier 2 (`Operations Room Operator`) after an admin-configurable escalation timeout seeded to a **5-minute default** (distinct from the 3-minute SOS timer, **without** 2-minute SOS-style repeat re-flagging), MUST reuse the same configurable Tier 1 routing (`Supervisor-only`, `Hotel-only` for hotels with `route_compliance_off_route` enabled, or `Co-Tier 1` with atomic first-to-acknowledge ownership lock and unauthorized rejection) as SOS, and MUST require explicit human acknowledgement and closure even if the pilgrim returns to the route. Repeated deviations while an off-route alert is already open MUST attach updated coordinates/events to the **existing open alert** rather than creating duplicates. If the configured Tier 1 responder is absent or lacks `route_compliance_off_route`, the alert MUST route immediately to Tier 2 (`Operations Room Operator`) with the fallback audit-logged. *(D-009, D-015, D-021, D-025; Constitution II)*
- **FR-017**: **Low-battery** and **lost-connection** alerts MUST NOT escalate to Tier 2 and MAY auto-clear when the underlying condition recovers, with every state transition logged. *(D-009, D-015; Constitution II)*

#### Multi-Hotel RBAC, Capabilities & Oversight
- **FR-018**: System MUST enforce **6 distinct RBAC roles**: `Group Supervisor`, `Operations Room Operator`, `System Admin`, `Ministry Viewer`, `Hotel Inventory Staff`, and `Hotel Operations Staff`. *(D-006, D-020; Constitution IV; IDEA Part 2.2)*
- **FR-019**: Per-hotel operational capabilities (for example, *Inventory-only*, *Partially integrated*, *Monitoring-enabled*, or *SOS-enabled* profiles — illustrative examples, not a fixed final enum) MUST be configured independently per hotel using **5 independently toggleable Phase 1 capability flags** on top of the always-on inventory/lifecycle baseline:
  1. `device_health` — battery, connection, and sync status visibility
  2. `live_location` — live last-known location visibility for currently staying pilgrims
  3. `route_compliance_off_route` — active route compliance and off-route alert visibility/handling
  4. `sos_awareness_readonly` — read-only SOS awareness notification without acknowledgement/closure authority
  5. `sos_response` — Tier 1 SOS acknowledgement/closure authority when configured as `Hotel-only` or `Co-Tier 1` *(D-020, D-023, D-027; Constitution IV)*
- **FR-020**: `Hotel Inventory Staff` MUST be restricted to watch-pool inventory and lifecycle operations and MUST NEVER inherit monitoring, location, or SOS permissions from hotel capability flags. `Hotel Operations Staff` MUST exercise only the operational capabilities explicitly enabled for their hotel. *(D-020, D-022; Constitution IV)*
- **FR-021**: System MUST enforce **strict cross-hotel isolation**: no hotel user may access another hotel's watches, pilgrims, routes, alerts, or operational records. *(D-024; Constitution IV; IDEA Part 2.2, 9.6)*
- **FR-022**: `Group Supervisor` MUST access and operate only within their assigned group(s) with no platform-wide or cross-group access; `Operations Room Operator` MUST retain continuous platform-wide operational oversight across all hotels, groups, watches, and alerts regardless of hotel tier; `Ministry Viewer` MUST have read-only access to aggregate reports and summary metrics with **zero PII**; `System Admin` MUST manage users, hotels, capability profiles, watches, approved routes, and view/export the audit log (as **CSV**, with every audit-log export itself recorded in the audit log) without inheriting SOS handling or medical-data access. Simulated watch commands (`route switching`, `reporting interval / duty-cycle changes`, `ping / status requests`) and **Route Synchronization** may be triggered by `Operations Room Operator` and `System Admin` only; `Hotel Inventory Staff` may trigger **Route Synchronization** strictly during checkout/reset for watches within their own hotel pool, and `Group Supervisor` does not directly issue watch commands. *(D-006, D-014, D-015, D-020, D-022, D-024, D-029; Constitution IV)*
- **FR-023**: Phase 1 MUST provide one **Adaptive Modular Hotel Dashboard** using shared components where inventory/lifecycle management is always available, while Monitoring and SOS modules appear and function only when enabled for that hotel; the demo MUST seed multiple synthetic hotels with distinct capability profiles. *(D-023; Constitution IV, Phase 1 Boundaries)*

#### Watch Inventory Lifecycle & Post-Stay Separation
- **FR-024**: System data model MUST explicitly distinguish: (1) hotel-owned or hotel-managed inventory, (2) watch-to-hotel assignment, (3) temporary watch-to-pilgrim assignment, (4) watch return, cleaning/reset, and reassignment history, (5) permanent ownership transfer / **Keep-the-Watch** status, and (6) secure data separation and personal-data deletion when a watch changes users. *(D-019; Constitution V)*
- **FR-025**: **Watch Return and Reassignment** MUST be blocked while an open SOS or off-route alert exists for the watch. When permitted, return follows a **two-step workflow**: (1) Return moves the watch to `Returned / Pending Reset` and immediately separates the previous pilgrim's personal data from the hotel's operational view; (2) an explicit **Complete Clean & Wipe** action **securely wipes all previous pilgrim personal data from the simulated watch** and moves the watch to `Available`. The hotel MUST retain only non-PII inventory and lifecycle metadata (e.g., watch ID, checkout/return/reset timestamps, device status/condition — illustrative examples, not an exhaustive schema). *(D-019, D-024; Constitution V)*
- **FR-026**: **Keep-the-Watch Ownership Transfer (same pilgrim)** MUST be blocked while an open SOS or off-route alert exists for the watch. When completed, the watch exits the hotel's inventory and management boundary and the hotel's personal-data access and operational association immediately end (retaining only non-PII inventory/transfer metadata). The system MUST **NOT** automatically wipe the current pilgrim's personal data from the watch merely because ownership transfers to that same pilgrim. Continued storage MUST remain subject to consent, privacy, retention, and deletion requirements; a **subsequent transfer to another person** MUST trigger a secure user-change and data-wipe process, and Phase 1 MUST expose a **Simulate Subsequent User Transfer & Wipe** action on `Ownership Transferred / Kept` watches to verify this flow. *(D-019, D-024; Constitution V)*
- **FR-027**: Watch reassignment MUST preserve historical movement tracks and personal incident records strictly under the **original pilgrim's identity**, accessible only to authorized Ministry/audit roles. *(D-015, D-024; Constitution V)*

#### Core Operations, Offline Map, Privacy & Reporting
- **FR-028**: Phase 1 MUST support management of pilgrim **groups and assembly points**, **approved routes**, accommodation information (hotel, room, camp, tent), optional **External Reference ID** (reserved for future Nusuk/RFID linkage), and routine display of **last-known location with timestamp**, **battery status**, and **connection status**. *(D-002, D-012; Phase 1 Boundaries; IDEA Part 2.2)*
- **FR-029**: Dashboard MUST render a **real geographic map** of Makkah and the Holy Sites (actual streets, buildings, and landmarks — not schematic) from regional overview down to **street and building-footprint detail**, covering the **Haram area, Mina, Arafat, and Muzdalifah**, running **fully offline** using locally stored, legally reusable map data with licensing/attribution compliance, zero live online tile dependencies, and a constrained viewport (or clear "outside offline coverage" boundary indicator) so no broken tiles ever appear. *(D-013; Phase 1 Boundaries; IDEA Part 3.3, 5.3)*
- **FR-030**: System MUST implement **Saudi PDPL** design workflows using **synthetic data only**: encrypted PII at rest and protected in transit, explicit consent and revocation for optional medical fields (`blood type`, `chronic illnesses`), configurable retention policies, and manual deletion/anonymisation actions. Manual deletion/anonymisation (and retention-expiry execution) MUST be **blocked** while the pilgrim has an active watch assignment or open SOS/off-route alert; when executed, it MUST **irreversibly scrub/anonymise all PII and medical fields** (name, passport/ID, External Reference ID, blood type, chronic illnesses) and replace identity links with a **non-reversible anonymous token** while preserving pseudonymised historical tracks, alert counts, daily-report aggregates, and immutable audit entries. Phase 1 MUST seed the following admin-configurable default simulation thresholds (supporting an accelerated simulation clock for demos and automated tests):
  - SOS long-press duration: **3 seconds**
  - Low-battery alert threshold: **20%**
  - Lost-connection alert threshold: **15 minutes** (3× normal reporting interval)
  - Outdated-route warning threshold: **30 days** (or route version mismatch)
  - Duty-cycle reporting intervals: **5 minutes (normal) / 30 seconds (SOS) / 60 minutes (standby)**
  - Synthetic PDPL retention default: **90 days** *(D-002, D-008, D-009, D-014, D-016, D-028; Constitution III)*
- **FR-031**: Medical fields (`blood type`, `chronic illnesses`) MUST **NEVER** be exposed through hotel accounts (including during active SOS incidents) and are restricted strictly to **`Operations Room Operator` only** (Ministry Operations Room), subject to explicit consent and Saudi PDPL; `Group Supervisor`, `System Admin`, `Ministry Viewer`, and all hotel accounts are excluded. Every access to sensitive personal or medical data MUST be audit-logged. *(D-008, D-022, D-026; Constitution III)*
- **FR-032**: System MUST maintain a complete **audit log** recording every change, login/access-denied event, sensitive-data view, command/sync action, watch lifecycle/wipe event, alert state transition, and SOS acknowledgement/escalation/closure. *(D-002, D-010, D-015, D-021, D-022; Constitution III, VI; IDEA Part 2.2, 3.5)*
- **FR-033**: System MUST produce **Daily Reports** containing aggregate operational metrics with **CSV export** (PDF export optional if it does not delay core functionality), accessible without PII to `Ministry Viewer`. *(D-006, D-016; Phase 1 Boundaries; IDEA Part 2.2)*
- **FR-034**: All Phase 1 user interfaces (dashboard, Virtual Watch UI, reports) MUST support **Arabic (RTL)** and **English**. *(D-011, D-017; Constitution I)*
- **FR-035**: Phase 1 MUST run locally or on a self-contained demo server with no mandatory cloud hosting and no live external integrations. *(D-012, D-016; Phase 1 Boundaries)*

#### Deferred & Out-of-Scope Requirements (Preserved for `IDEA.docx` Traceability — D-018)

| `IDEA.docx` Topic | Source | Phase 1 Disposition |
|---|---|---|
| Physical watch hardware, PCB, IP67 enclosure, mechanical SOS button, 20–30 pilot units | Parts 3.2, 8, 11 | **Deferred** to Hardware Phase (D-002, D-003) |
| IMU dead reckoning, BLE beacons / Wi-Fi indoor positioning | Parts 2.1, 3.2, 5.1 | **Deferred** to Hardware Phase (D-002) |
| Real LoRaWAN RF, SX1262, gateways, ChirpStack RF integration, ADR, RF replay testing | Parts 3.1–3.4, 5.1, 9.6 | **Deferred** to Hardware Phase (D-002, D-014) |
| OTA firmware updates, rollback, canary rollout, Secure Boot, Secure Element | Parts 3.5, 5.1 | **Deferred** to Hardware Phase (D-002) |
| Remote watch disable command for lost/stolen watches | Part 5.2 | **Deferred** beyond Phase 1 command set (D-014) |
| Cellular fallback (LTE-M / NB-IoT) | Part 2.1 | **Deferred** to later phase (D-002) |
| Crowd prediction, advanced ETA, smart route recommendation, anomaly detection | Parts 2.1, 3.3 | **Deferred** to later phase (D-002) |
| Live SMS/push/voice gateways & live Nusuk / official RFID bracelet integrations | Parts 2.3, 6.1 | **Deferred** (simulated / optional External Reference ID in Phase 1 per D-012) |
| CST frequency approval, device certification, external pen test | Parts 5.3, 8, 9.6, 10.6, Appendix B | **Deferred** to Hardware / Pre-Pilot Phase (D-003) |
| Field tests (RSSI/SNR/PDR/RTK GPS), HIL/environmental/soak/10k-press tests, elderly usability trial (80%), 20–50 pilgrim pilot | Parts 8, 9.3–9.8, 10.6, Appendix B | **Deferred** to Hardware / Pre-Pilot Phase (D-002, D-003) |
| Charging stations, maintenance centers, shipping/air-freight logistics, product liability insurance, trademark/patent registration | Parts 5.2–5.3, Appendix B | **Deferred** operational/legal topics (Constitution VII) |
| Watch legal ownership, commercial pricing, season rental, site subscription, gateway fees, TCO, deposits, Keep-the-Watch eligibility & post-transfer connectivity/warranty | Parts 5.2, 12.2–12.3 | **Open / Unresolved** commercial policies (D-019) |
| On-watch map tiles & "old map warning" | Parts 2.1, 3.3, 7.1 | **Superseded** by Waypoint Routes + Outdated-Route Warning (D-004); real offline map lives on dashboard (D-013) |
| Extra SOS confirmation step before sending | Part 5.2 | **Superseded** by long-press-only trigger + human closure (D-009) |
| Egypt Personal Data Protection Law No. 151 of 2020 | Part 4.2 | **Excluded from Phase 1 baseline** (Saudi PDPL governs per D-008) |

### Key Entities *(include if feature involves data)*

- **Hotel & Hotel Capability Profile**: Participating hotel entity with isolated data boundary, independent per-hotel capability flags, and configurable Tier 1 SOS routing preference (`Supervisor-only`, `Hotel-only`, `Co-Tier 1`).
- **User Account & Role Assignment**: Platform user linked to one of the 6 RBAC roles, scoped to assigned group(s) (`Group Supervisor`), a single hotel (`Hotel Inventory Staff`, `Hotel Operations Staff`), or platform-wide (`Operations Room Operator`, `System Admin`, `Ministry Viewer`).
- **Pilgrim Profile (Synthetic)**: Encrypted personal identifier(s), accommodation record (hotel, room, camp, tent), group assignment, optional External Reference ID (Nusuk/RFID placeholder), consent record(s), and optional consent-gated medical fields (`blood type`, `chronic illnesses`).
- **Pilgrim Group & Assembly Point**: Operational group linking pilgrims, assigned `Group Supervisor`(s), approved Waypoint Route(s), and designated Assembly Point(s).
- **Watch Inventory Record**: Physical/simulated watch identity, pool status (`Available`, `Assigned`, `Returned / Pending Reset`, `Maintenance`, `Ownership Transferred / Kept`), battery/connection state, duty-cycle mode, and stored route version.
- **Watch-to-Hotel Assignment**: Records which hotel manages a watch within its pool (distinct from legal ownership policy, which remains open).
- **Temporary Watch-to-Pilgrim Assignment**: Time-bounded link issuing a pool watch to a staying pilgrim, binding telemetry, location tracks, and incidents to the original pilgrim's identity.
- **Watch Lifecycle & Ownership-Transfer Event**: Records return, cleaning/reset, secure device-wipe events (on Watch Return or subsequent user change), reassignment history, and permanent same-pilgrim **Keep-the-Watch** transfer out of the hotel boundary.
- **Waypoint Route & Route Sync Record**: Approved sequence of geographic waypoints with version/freshness metadata and per-watch synchronization log clearing Outdated-Route Warnings.
- **Telemetry Packet (PII-Free)**: Watch ID, coordinates, timestamp, battery percentage, connection/route status, and event flags — containing no personal identity or medical data.
- **Alert & SOS Incident**: Typed alert (`SOS`, `Off-Route`, `Low-Battery`, `Lost-Connection`), lifecycle state (`Active`, `Acknowledged`, `Escalated`, `Resolved`, `False Alarm`, `Auto-Cleared`), Tier 1 ownership lock record (actor + timestamp), escalation/re-flag history, and closure note.
- **Notification Log Entry**: Record of simulated SMS, push, or voice dispatch linked to an alert or escalation.
- **PDPL Consent, Retention & Deletion Record**: Explicit consent/revocation log for optional medical fields, configurable retention policy settings, and manual deletion/anonymisation execution record.
- **Audit Log Entry**: Immutable record of user actions, role/access denials, sensitive-data reads, lifecycle wipes, simulated commands, and alert transitions.
- **Daily Report Snapshot**: Aggregate operational metrics by date (no PII for `Ministry Viewer`) supporting CSV export.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: **100%** of simulated SOS alerts reach authorized dashboard responder views — including after offline periods and repeated retries — with **0 lost alerts** and **0 duplicate SOS incidents**.
- **SC-002**: When a simulated watch is connected, an SOS alert appears on authorized responder dashboards in **≤ 30 seconds**.
- **SC-003**: Unacknowledged SOS alerts escalate automatically to Tier 2 (`Ministry Operations Room`) at **3 minutes** and re-flag every **2 minutes** until acknowledged.
- **SC-004**: Moving **30 m off route for 60 continuous seconds** triggers an off-route alert in 100% of test cases, while **5 seconds** off route triggers **0** false off-route alerts.
- **SC-005**: A **50-pilgrim** automated Scenario Simulator run completes with **0 lost telemetry or SOS records**.
- **SC-006**: **100%** of automated RBAC (`6 roles × 5 per-hotel capability flags`), strict cross-hotel isolation, medical-data prohibition (0 medical fields exposed to hotel accounts, `Group Supervisor`, `System Admin`, or `Ministry Viewer` — even during active SOS), and `Co-Tier 1` ownership-lock tests pass across at least 3 synthetic hotel capability profiles.
- **SC-007**: Watch Return & Reassignment (blocked during open SOS/off-route alerts) enforces the two-step return/wipe flow (`Returned / Pending Reset` → `Complete Clean & Wipe` → `Available`), clearing **100%** of previous pilgrim PII from the hotel's operational view and simulated watch while retaining non-PII metadata and original-pilgrim tracks; same-pilgrim Keep-the-Watch transfer (blocked during open SOS/off-route alerts) ends **100%** of hotel access/association without automatically wiping that pilgrim's data, and `Simulate Subsequent User Transfer & Wipe` securely wipes the watch for a subsequent owner.
- **SC-008**: Dashboard renders a real geographic map of Makkah and the Holy Sites (Haram area, Mina, Arafat, Muzdalifah) from regional overview down to **street and building-footprint detail** with **0 live online tile requests**, **0 broken tiles** (constrained viewport or clear "outside offline coverage" indicator), and valid license attribution during an offline demo run.
- **SC-009**: All Phase 1 user interfaces operate in both **Arabic (RTL)** and **English**, and the Virtual Watch UI communicates directional guidance and SOS feedback without relying on text alone.
- **SC-010**: Audit log captures **100%** of sensitive-data reads, SOS/alert state transitions, RBAC denials, lifecycle wipes/transfers, and administrative changes; `Ministry Viewer` daily report CSV exports contain **0 PII fields**.

## Assumptions

- **Synthetic Data Only**: Phase 1 operates exclusively on synthetic pilgrim, hotel, group, route, and medical data; formal legal review is required before any real pilgrim data is processed (D-008).
- **Local / Self-Contained Demo**: Phase 1 runs locally or on a self-contained demo server with no mandatory cloud hosting and zero live external integrations (D-012, D-016).
- **Evaluation Sequence**: Phase 1 outputs are evaluated by the project team first, followed by a demonstration to the Saudi Ministry of Hajj and Umrah (D-010).
- **Specification Clarifications Recorded**: All five specification clarifications (`FR-016`, `FR-019`, `FR-022`, `FR-030`, `FR-031`) are finalized and recorded in [DECISIONS.md](../../DECISIONS.md) as **D-025 through D-029**.
- **Unresolved Decisions Kept Open**: Legal watch ownership, pricing/rental/deposit/TCO policies, Keep-the-Watch eligibility and post-transfer lifecycle, PDPL data-controller split, exact reset/server-retention boundaries, notification templates, offline map dataset choice, and technology-stack selections remain explicitly open in [DECISIONS.md](../../DECISIONS.md) and are NOT decided in this specification.
