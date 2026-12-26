# Feature Specification: Offline-First Pilgrim Watch Experience

**Feature Branch**: `003-watch-offline`

**Created**: 2026-12-25

**Status**: Clarified & Governance Ratified (2026-12-26) — Ready for Implementation Gate

**Input**: User description: "Specify all three phases of @docs/watch-offline-cli-prompt.md (located at repository root as `watch-offline-cli-prompt.md`) in specs/003-watch-offline on branch 003-watch-offline, with testable acceptance criteria."

## Clarifications

### Session 2026-12-26

- Q: What exact thresholds define a stale location fix and a late-arriving SOS? → A: A location fix older than 30 seconds is stale and must not be displayed as live (matching existing watch freshness baseline); an SOS received more than 60 seconds after its device capture time (or queued while offline before delivery) is flagged as late with its pressed-at time while escalation runs from server receipt (aligning with D-010's 30-second connected delivery target).
- Q: When battery reaches 20% or below, what is the reduced local position sampling interval? → A: Local position recording slows from 10 seconds to 60 seconds while battery is at or below 20%, reverting to 10 seconds if SOS activates or battery recovers above 20%; SOS remains fully operational.
- Q: When does far-from-route guidance switch to a straight-line direction arrow, and which target does it point to? → A: Straight-line direction mode activates when no approved route is assigned or when the pilgrim is more than 150 meters from the assigned approved route; it points to the nearest point on the approved route (or the assigned assembly point when no route exists or when the assembly point is closer), always explicitly labelled as a straight-line direction and not a walking path.
- Q: How should on-device outbox and track capacity behave during extended offline periods so critical safety events are never lost? → A: Discrete safety and operational outbox events (SOS, preset help messages, ritual confirmations) are never evicted before server acknowledgement or formal return handover (D-050); local routine location track storage retains at least 24 hours of 10-second points and under storage pressure prunes only the oldest routine track points first while warning the user honestly if storage fills.
- Q: Which of the six roles may access the staff handover screen versus on-device track replay without violating HIS isolation (D-020, D-043) and OPS-only server track history (D-038)? → A: Staff handover verification is permitted for HIS, HOS (own hotel), OPS, and ADM using readiness checks only (permission status, package completeness, sound test, offline reload) without exposing location history, SOS, or ritual history to HIS; on-device track replay is restricted to OPS, GS (active assigned group), and HOS (own hotel, active stay, with live-location capability enabled), explicitly denying HIS while keeping server-side historical tracks strictly OPS-only (D-038).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Offline Watch Operation, Persistent Outbox, Truthful Timestamps & Reliable SOS (Priority: P1)

As a pilgrim carrying the reference watch page during Hajj or Umrah in areas with intermittent or absent connectivity, I want the watch to keep opening after a reload with no network, preserve all my recorded events and original timestamps until acknowledged by the local hotel/camp gateway, and let me trigger a reliable distress signal at any time so that no critical event or time record is ever lost or falsified.

**Why this priority**: Surviving connectivity loss and guaranteeing truthful, lossless emergency delivery is the foundational safety purpose of an offline-first pilgrimage companion.

**Independent Test**: Open the watch page once while connected to the local gateway, disconnect the network, reload the page, record movement and trigger SOS while offline, reconnect, and verify that queued events replay in order once each with original device capture times preserved alongside server receipt times, escalation starts at receipt, and delivery is shown only after acknowledgement.

**Acceptance Scenarios**:

1. **Given** a pilgrim has opened the watch page `/p/<code>` while connected so the offline application cache and watch package are stored on the device, **When** connectivity is dropped and the page is reloaded, **Then** the watch face opens cleanly from the device cache without network errors and displays `"لا توجد بوابة — الرسائل محفوظة"`.
2. **Given** the watch is offline with unsent events saved in persistent on-device storage, **When** connectivity to the local gateway returns while the page is open, **Then** queued events replay in original chronological order with bounded retry backoff (`5 s` increasing up to `60 s`), each carrying a unique event identifier so duplicate transmissions are recorded only once.
3. **Given** any location event, help message, or SOS is created on the watch, **When** the local gateway receives it, **Then** the original device capture time (plus location-fix time when available) is stored alongside the server receipt time and never overwritten, and alert escalation timers begin strictly from server receipt time.
4. **Given** a pilgrim moves while the watch is active, **When** 10 seconds elapse between fixes, **Then** the watch records the position locally in on-device storage without transmitting every 10-second fix, transmitting instead on the configured duty cycle (`5 min` normal, `30 s` during SOS, `60 min` standby) and immediately upon discrete events.
5. **Given** an event is saved in the outbox, **When** the local gateway has not yet returned an explicit acknowledgement, **Then** the watch never shows the event as delivered.
6. **Given** a pilgrim presses and holds the SOS control for `3 seconds`, **When** SOS activates, **Then** it triggers immediately without any extra confirmation dialog and offers no pilgrim cancellation option, activates a visible alarm, audible tone, and vibration (where supported), and — until acknowledged by the gateway — displays `"محفوظة ولم تصل بعد"` with an explicit instruction to seek a nearby staff member.
7. **Given** an SOS triggered offline reaches the gateway late, **When** staff view the alert, **Then** the alert is flagged as late and shows the original time the pilgrim pressed SOS alongside the gateway receipt time.
8. **Given** an SOS incident is already open for the watch, **When** the pilgrim holds SOS for `3 seconds` again, **Then** the repeat press is recorded as a follow-up event attached to the existing open incident rather than creating a duplicate alert (`D-030`).

---

### User Story 2 - Stay-Duration Revocable Watch Session & Offline Continuity (Priority: P1)

As an elderly pilgrim and hotel operations staff member, I want the watch session linked to the pilgrim's active hotel stay so the pilgrim never has to re-authenticate mid-journey, while allowing staff to revoke access immediately at return or security incident without ever silently discarding unsent safety events stored on the device.

**Why this priority**: Elderly pilgrims cannot manage logins during rituals, yet security requires immediate revocation and safety requires never throwing away an unsent SOS.

**Independent Test**: Issue a watch access code for an active hotel stay, open `/p/<code>`, verify access remains valid during the stay and is rejected after explicit revocation or stay closure, and verify that unsent events queued while offline remain safely preserved when session expiry or revocation occurs.

**Acceptance Scenarios**:

1. **Given** a pilgrim has an active hotel stay and a valid watch access code, **When** the pilgrim continues using the watch across the duration of the stay, **Then** the watch session remains usable without requiring manual re-login.
2. **Given** an authorized staff member regenerates the access code, explicitly revokes it, processes watch return, or ends the hotel stay, **When** the watch next contacts the local gateway, **Then** server access is denied and recorded in the audit log.
3. **Given** the watch session expires or is revoked while the device is offline with unsent events in persistent on-device storage, **When** the pilgrim remains offline or reconnects before handover, **Then** local watch data continues working and unsent events are never silently discarded; they remain preserved for authorized reconnection or formal handover (`D-050`).

---

### User Story 3 - Watch-Shaped Arabic Face, Ritual Day View & On-Demand Guidance (Priority: P1)

As a pilgrim (especially elderly or low-literacy), I want a simple, watch-shaped Arabic screen — not a crowded dashboard — that shows my current time, ritual stage, next action, connectivity, battery, and location freshness, lets me check my full day in order, and requires my explicit confirmation for every ritual step.

**Why this priority**: Pilgrims need glanceable, calm, accessible guidance in simple Modern Standard Arabic without confusing dashboards or accidental automatic ritual completion.

**Independent Test**: Open `/p/<code>` on a phone-sized viewport in Arabic RTL (and switch to English), confirm all required watch-face elements render inside a circular bezel-safe square layout, tap the face for `"أين أنا؟"` and `"ما الخطوة التالية؟"`, open the day view, and confirm steps manually with `"تم"`, `"لم يتم"`, and `"لست متأكداً"`.

**Acceptance Scenarios**:

1. **Given** the watch page opens on a phone screen, **When** rendered in Arabic (RTL primary) or English, **Then** the interface presents a square layout safe inside a circular watch frame scaled to the phone, using simple Modern Standard Arabic and large touch targets rather than a dashboard layout.
2. **Given** the watch face is visible, **When** the pilgrim glances at the screen, **Then** it displays the current time, current ritual stage, next action, countdown (only if hotel staff entered an activity time), battery level (or `"غير معروف"` when unavailable), SOS button, gateway status (`"متصل بالبوابة"` or `"لا توجد بوابة — الرسائل محفوظة"`), and `"آخر تحديث للموقع قبل N ثانية"`.
3. **Given** the last recorded location is older than the freshness window, **When** the watch renders position status, **Then** it never presents the stale position as live and shows only the elapsed time since the last update.
4. **Given** the pilgrim opens the day view, **When** viewing the assigned pilgrimage day, **Then** all ritual stages appear in sequence with the current stage highlighted, finished stages remain visible with their recorded confirmation status, and controls provide `"تم"`, `"لم يتم"`, `"لست متأكداً"`, and repeat guidance.
5. **Given** the pilgrim taps the watch face, **When** requesting quick orientation, **Then** the watch presents and announces `"أين أنا؟"` (Where am I?) and `"ما الخطوة التالية؟"` (What is next?).
6. **Given** hotel staff have not entered an activity time for the current stage, **When** the watch renders the face, **Then** no countdown is displayed.
7. **Given** the script for the current pilgrimage day is missing from the watch package, **When** the pilgrim opens guidance for that day, **Then** the watch explicitly announces that the day script is missing and never improvises religious guidance.

---

### User Story 4 - Four Preset Spoken Help Messages & Single-Step Escalation (Priority: P2)

As a distressed or tired pilgrim who cannot type free text, I want a single `"مساعدة"` button with four large spoken icon options so I can immediately notify staff that I am lost, exhausted, or need help — or log that I finished an activity without falsely completing a ritual.

**Why this priority**: Elderly pilgrims under crowd stress need one-tap spoken presets rather than typing or chat, with predictable escalation accountability.

**Independent Test**: Open `"مساعدة"` on `/p/<code>`, tap each of the four options, verify that the first three open alerts routed to the hotel's configured Tier 1 recipients and escalate once to the Operations Room after `5 minutes` if unacknowledged, and verify that `"انتهيت"` is logged only with no alert and no ritual completion.

**Acceptance Scenarios**:

1. **Given** the pilgrim taps `"مساعدة"`, **When** the help sheet opens, **Then** it presents exactly four spoken icon buttons: `"أنا تائه"`, `"تعبت"`, `"أحتاج مساعدة"`, and `"انتهيت"`, with no free-text input.
2. **Given** the pilgrim taps `"أنا تائه"`, `"تعبت"`, or `"أحتاج مساعدة"`, **When** the message reaches the local gateway, **Then** it opens an alert routed to the hotel's configured eligible Tier 1 recipients (respecting per-alert-type eligibility and hotel isolation) and escalates **once** to the Operations Room (`OPS`) after `5 minutes` if unacknowledged, with no repeated 2-minute re-flagging.
3. **Given** the pilgrim taps `"انتهيت"`, **When** the event reaches the local gateway, **Then** it is logged for compact staff visibility only, opens no alert, triggers no escalation, and marks no ritual step complete (`D-045`).
4. **Given** any of the four help messages is transmitted, **When** sent over the field channel, **Then** it carries zero direct personal identity data, uses a unique identifier for duplicate prevention, and preserves the original device capture time.

---

### User Story 5 - Deterministic Decision Engine, Accuracy-Aware Off-Route, Accessible Offline Audio, On-Demand Map & Low-Battery Policy (Priority: P2)

As a pilgrim walking through Makkah and the Holy Sites, I want accurate, conservative guidance that avoids false off-route alarms when location precision is poor, uses clear pre-recorded Arabic audio with honest fallbacks, offers an offline map only when I ask for it, and conserves battery when running low while keeping SOS ready.

**Why this priority**: False alarms cause panic in crowds, fabricated audio or tracking destroys trust, and always-on maps or high sampling rates drain battery when pilgrims need safety most.

**Independent Test**: Run simulated tracks inside Makkah (explicitly labelled as simulation) through the Decision Engine with good (`±3 m`) and poor (`±40 m`) accuracy, missing audio clips, backgrounded page gaps, on-demand map toggle, and battery dropping to `20%`, confirming every threshold and honest message matches expectations.

**Acceptance Scenarios**:

1. **Given** the deterministic Decision Engine evaluates current position, accuracy, approved route, ritual stage, elapsed time, battery, and last sync, **When** it produces the next instruction and any warning, **Then** it never mutates ritual completion state and makes zero calls to external services or generative models.
2. **Given** the pilgrim is `35 m` away from the approved route for `60 seconds` with GPS accuracy `±3 m`, **When** the Decision Engine evaluates off-route status, **Then** it raises an off-route warning and announces it aloud because `(distance − accuracy) > 30 m` for `60 seconds`.
3. **Given** the pilgrim is `35 m` away from the approved route with poor GPS accuracy `±40 m`, **When** the Decision Engine evaluates off-route status, **Then** it does **not** raise a false off-route warning and instead shows `"الموقع غير دقيق الآن"`.
4. **Given** an approved route is packaged for a hotel, **When** the package is generated, **Then** turn points are precomputed ahead of time so no routing calculation runs on the watch; when the pilgrim is far from any route, the watch shows a directional arrow and straight-line distance to the nearest route point or assembly point explicitly worded as a direction, not a walking path.
5. **Given** pre-recorded Arabic audio clips are present (explicitly labelled unapproved in prototype until scholarly approval), **When** the ritual stage changes or an off-route warning occurs, **Then** the watch plays the relevant clip and uses device speech synthesis **only** for variable numbers when an Arabic voice is available; when audio clips are missing, it lists the exact scripts to record and shows the text instead of pretending audio played.
6. **Given** the watch page was hidden or backgrounded and later returns to the foreground, **When** the pilgrim views the watch, **Then** it explicitly displays the tracking and speech gap and never claims it tracked or spoke while hidden; screen keep-awake is requested where supported while active.
7. **Given** the pilgrim wants to inspect surroundings, **When** the pilgrim explicitly requests the map, **Then** the real offline geographic map of Makkah opens on demand with attribution visible, and stays inactive/unloaded otherwise (`D-042`).
8. **Given** the device battery level reaches `20%` or below, **When** the watch detects low battery, **Then** it warns the pilgrim **once**, reduces local position sampling frequency to save power, and keeps SOS fully functional.
9. **Given** the watch interacts with location, audio, on-device storage, gateway transport, or battery reading, **When** any capability is invoked or substituted during testing, **Then** each capability operates through an isolated interchangeable boundary.

---

### User Story 6 - Hotel Route Authoring, OPS Approval, Offline Packages, Staff Handover, Honest Return Wipe & On-Device Track Replay (Priority: P2)

As hotel operations staff (`HOS`), Ministry Operations Room (`OPS`), and hotel inventory staff (`HIS`), I want hotels to prepare their own routes and activity times behind Ministry approval, issue complete verified watch packages at handover, review local device tracks during support, isolate every hotel strictly from others, and wipe returned watches honestly after handing over any unsent events.

**Why this priority**: Real pilgrimage logistics depend on the hotel preparing camp-specific paths with Ministry oversight, reliable handover checks, privacy-safe reuse of returned watches, and zero cross-hotel data leakage.

**Independent Test**: Sign in as Hotel A `HOS` (with journey-operations enabled), draw a route and enter an activity time, verify Hotel B cannot view it and watches cannot receive it until `OPS` approves it, verify `HIS` can provision the approved route and package, complete the staff handover checklist to `"جاهزة"`, inspect on-device track replay, then return a watch with unsent events and verify honest wipe reporting.

**Acceptance Scenarios**:

1. **Given** `HOS` belongs to a hotel with the journey-operations capability enabled, **When** `HOS` draws a walking route and enters non-religious activity times for its own hotel, **Then** the route is saved as unapproved and cannot reach any watch or be provisioned by `HIS` until `OPS` (or `ADM`) approves it.
2. **Given** `OPS` approves a hotel route, **When** the hotel package is built, **Then** one versioned, integrity-verified hotel package is produced (containing the offline map reference, approved routes with precomputed turn points, and audio pack manifest) plus a compact per-pilgrim file (plan, room/camp, and assembly point).
3. **Given** staff open the handover screen before giving a watch to a pilgrim, **When** staff verify (a) package completeness, (b) location permission granted, (c) sound test passed (unlocking audio with an explicit tap), and (d) airplane-mode reload test passed, **Then** the watch can be marked `"جاهزة"`.
4. **Given** staff initiate watch return while unsent events exist in persistent on-device storage, **When** return proceeds, **Then** unsent events are first flushed to the gateway or formally handed over (`D-050`), on-device storage and cached files are wiped, and the UI reports wipe completion **only** when the wipe actually ran and succeeded.
5. **Given** Hotel A has routes, packages, pilgrims, and alerts, **When** any account from Hotel B attempts to read, edit, or receive alerts belonging to Hotel A, **Then** access is denied and recorded in the audit log; `HIS` never gains access to pilgrim location, SOS, or ritual history.
6. **Given** authorized staff inspect a watch during support, **When** opening the on-device track replay view, **Then** it replays the locally stored track from that device only, while server-side historical location tracks remain restricted exclusively to `OPS` (`D-038`).

---

### Edge Cases

- **Network drops mid-SOS submission**: Event remains queued in persistent on-device storage, watch shows `"محفوظة ولم تصل بعد"` with instruction to seek nearby staff, retries when connectivity returns, and deduplicates by unique event identifier so no duplicate alert is created.
- **Session expires or is revoked while offline with queued events**: Watch keeps operating locally, displays offline gateway status, never silently discards queued events, and surfaces them for authorized reconnection or formal handover (`D-050`).
- **Stale location fix**: When no fresh fix has arrived within the `30-second` freshness window, the watch stops presenting coordinates as live and shows only `"آخر تحديث للموقع قبل N ثانية"`.
- **Extended offline storage pressure**: During prolonged disconnection, discrete safety and operational outbox events (`SOS`, preset help messages, ritual confirmations) are never evicted; only the oldest routine location track points are pruned first (after keeping at least `24 hours` of 10-second points where space permits), and an honest storage-full warning is shown.
- **Poor GPS accuracy near a route boundary**: When accuracy exceeds offset so `(distance − accuracy) ≤ 30 m`, off-route warning is suppressed and `"الموقع غير دقيق الآن"` is shown.
- **Brief excursion (< 60 s)**: Stepping `35 m` off-route for less than `60 seconds` does not trigger an off-route alert.
- **Page hidden/backgrounded**: Upon returning to foreground, any elapsed gap where tracking or speech could not run is explicitly displayed; continuous operation is never falsely claimed.
- **Missing day script or missing activity time**: Missing day script is announced explicitly without improvisation; missing activity time hides the countdown.
- **Missing audio clips or missing Arabic speech voice**: Missing clips list exact scripts to record and display readable text; missing Arabic speech voice suppresses speech synthesis and falls back to text only.
- **Unknown or unsupported battery reading**: Battery displays `"غير معروف"` and never shows a fabricated percentage.
- **Low battery (`≤ 20%`)**: Low-battery warning fires once (does not spam every update), sampling slows down, and SOS stays fully operational.
- **Storage wipe fails or is skipped**: UI must not report `"تم المسح"`; it must show that wiping did not complete and preserve an honest record.
- **Non-secure context**: When location or offline caching is unavailable due to missing HTTPS/localhost context, the watch states the limitation honestly rather than faking functionality.
- **External/public-host request attempt**: Any request leaving `/p/<code>` to a host outside the same-origin local gateway fails the runtime privacy audit.

## Requirements *(mandatory)*

### Functional Requirements

#### Phase 1 — Offline Reliability, Truthful Timing & Emergency Flow
- **FR-001**: System MUST cache the watch page shell and assigned watch package on the device so reloading `/p/<code>` without network connectivity still opens the watch cleanly.
- **FR-002**: System MUST store the watch package, ritual progress, recorded location track, and unsent event outbox persistently on the device across page reloads, never relying on temporary in-memory queues. Discrete safety and operational outbox events (`SOS`, preset help messages, ritual confirmations) MUST NEVER be silently evicted before explicit server acknowledgement or formal return handover (`D-050`); routine local location track storage MUST retain at least `24 hours` of 10-second points where space permits and, under storage pressure, prune only the oldest routine track points first while warning the user honestly if storage fills.
- **FR-003**: System MUST replay queued outbox events in chronological order, deduplicate by a unique client event identifier, and retry with bounded backoff from `5 seconds` up to `60 seconds` while the page is open.
- **FR-004**: Every transmitted event MUST carry its original device capture time (plus location-fix time when provided by the device). The server MUST store device times alongside its own receipt time and MUST NEVER overwrite device times.
- **FR-005**: Server alert escalation timers MUST run strictly from server receipt time, and any SOS arriving more than `60 seconds` after its device capture time (or queued while offline before delivery) MUST be flagged as late with the original time it was pressed.
- **FR-006**: Watch MUST record location locally every `10 seconds` and MUST NOT upload every 10-second fix; network uploads MUST follow the existing duty cycle (`5 minutes` normal, `30 seconds` during SOS, `60 minutes` standby) plus immediate upload on discrete events.
- **FR-007**: Watch MUST show an event or message as delivered only after receiving explicit server acknowledgement.
- **FR-008**: SOS MUST require a `3-second` hold with no extra confirmation and no pilgrim cancel option, trigger visible alarm, audible tone, and vibration (where supported), display `"محفوظة ولم تصل بعد"` and instruct the pilgrim to seek a nearby staff member until acknowledged, and attach repeat presses to the open SOS incident (`D-030`).
- **FR-009**: Watch session MUST remain valid for the duration of the active hotel stay (extending `D-052`), be revocable at any time (code regeneration, explicit revocation, watch return, stay end), continue functioning locally if expired while offline, and MUST NEVER silently discard unsent outbox events.

#### Phase 2 — Watch Experience, Guidance, Audio & Decision Engine
- **FR-010**: The watch page MUST render as a square layout safe inside a circular watch frame scaled to phone screens, Arabic RTL primary with English retained, in simple Modern Standard Arabic, and NOT as a dashboard.
- **FR-011**: The watch face MUST display current time, ritual stage, next action, countdown (only when entered by hotel staff), battery level (or `"غير معروف"`), SOS control, gateway status (`"متصل بالبوابة"` or `"لا توجد بوابة — الرسائل محفوظة"`), and `"آخر تحديث للموقع قبل N ثانية"`, treating any fix older than `30 seconds` as stale and never presenting stale positions as live.
- **FR-012**: A day view MUST display all ritual stages in order, highlight the current stage, keep finished stages visible, and provide explicit confirmation controls (`"تم"`, `"لم يتم"`, `"لست متأكداً"`) plus repeat; rituals MUST NEVER be auto-completed (`D-045`).
- **FR-013**: Tapping the watch face MUST answer `"أين أنا؟"` and `"ما الخطوة التالية؟"`.
- **FR-014**: A `"مساعدة"` button MUST open four spoken icon buttons: `"أنا تائه"`, `"تعبت"`, `"أحتاج مساعدة"`, and `"انتهيت"`. The first three MUST raise an alert to the hotel's configured eligible Tier 1 recipients and escalate once to `OPS` after `5 minutes` if unacknowledged; `"انتهيت"` MUST be logged only with no alert and no ritual completion.
- **FR-015**: Countdowns MUST appear only for non-religious activity times entered by hotel staff; when no time is entered no countdown is shown. Missing day scripts MUST be explicitly announced and never improvised.
- **FR-016**: Guidance MUST be powered by a deterministic **Decision Engine** (never called "AI", zero external model calls) taking position, accuracy, approved route, stage, elapsed time, battery, and last sync, outputting next instruction and warnings without ever mutating ritual state.
- **FR-017**: Off-route warning MUST trigger only when `(distance from route − GPS accuracy) > 30 m` continuously for `60 seconds`. Poor accuracy MUST display `"الموقع غير دقيق الآن"` instead of falsely triggering off-route.
- **FR-018**: Route turn points MUST be precomputed when the hotel package is built (no routing engine on the watch). When no approved route is assigned or the pilgrim is more than `150 meters` from the assigned approved route, the watch MUST show a directional arrow and straight-line distance to the nearest approved-route point (or the assigned assembly point when no route exists or when the assembly point is closer), explicitly worded as a straight-line direction and not a walking path.
- **FR-019**: Audio guidance MUST use pre-recorded Arabic clips (`D-047`, explicitly labelled unapproved in prototype until scholarly approval) and device speech synthesis only for variable numbers when an Arabic voice exists. Missing audio clips MUST list the exact scripts to record and display readable text without pretending audio played.
- **FR-020**: Audio MUST play on stage change and off-route alerts, be unlocked with an explicit tap during handover, request screen keep-awake where supported, and disclose tracking/speech gaps after the page was hidden.
- **FR-021**: The real offline geographic map of Makkah MUST open on demand only (`D-042`) with visible attribution.
- **FR-022**: At `20%` battery or lower, the watch MUST warn once, reduce local position sampling from `10 seconds` to `60 seconds` (reverting to `10 seconds` if SOS activates or battery recovers above `20%`), and keep SOS fully functional.
- **FR-023**: Location, audio, on-device storage, gateway transport, and battery access MUST be isolated behind interchangeable device-capability boundaries.

#### Phase 3 — Hotel Operations, Packages, Handover, Wipe, Privacy & Documentation
- **FR-024**: `HOS` with the journey-operations capability enabled MUST be able to draw walking routes and enter non-religious activity times strictly for its own hotel as unapproved drafts. `OPS` (or `ADM`) MUST approve routes before they reach any watch. `HIS` MUST provision only approved routes for its own hotel (or approved global routes).
- **FR-025**: System MUST produce one versioned, integrity-verified hotel package (offline map, approved routes with precomputed turn points, audio pack manifest) plus a compact per-pilgrim file (plan, room/camp, assembly point).
- **FR-026**: A staff handover screen (accessible to `HIS`, `HOS` for own hotel, `OPS`, and `ADM`) MUST verify package completeness, location permission granted, sound test passed (including audio unlock), and airplane-mode reload test passed before marking the watch `"جاهزة"`. Handover readiness checks MUST NOT expose location history, SOS history, or ritual history to `HIS`.
- **FR-027**: On watch return, unsent events MUST be flushed or formally handed over (`D-050`), then on-device storage and cached files MUST be wiped. Wipe completion MUST be reported only when deletion actually ran and succeeded.
- **FR-028**: Strict cross-hotel isolation MUST prevent any hotel from reading, editing, or receiving alerts for another hotel's routes, packages, pilgrims, or alerts; `HIS` MUST NEVER access location, SOS, or ritual history.
- **FR-029**: On-device staff replay of the locally stored location track MUST be restricted to `OPS`, `GS` (active assigned group), and `HOS` (own hotel, active stay, with live-location capability enabled), explicitly denying `HIS`; server-side historical location tracks MUST remain restricted exclusively to `OPS` (`D-038`).

#### Cross-Cutting Safety, Privacy, Testing & Documentation
- **FR-030**: The watch reference page MUST NOT include SIM, SMS, `sms:` links, NB-IoT, LoRa, or BLE mesh functionality, MUST remain transport-neutral (`D-048`), and MUST keep payloads compact and free of direct personal identity data.
- **FR-031**: The watch page MUST make zero network requests to any public host during runtime.
- **FR-032**: All six existing roles MUST remain unchanged, religious content MUST stay marked `draft_synthetic` until qualified scholarly approval (`D-044`), and simulated location tracks used in tests/demos MUST be inside Makkah and explicitly labelled as simulation.
- **FR-033**: Automated unit, service, and end-to-end tests MUST cover: offline reload, outbox ordering and deduplication, preserved original timestamps, acknowledgement before delivered, SOS offline-to-online, off-route with good and poor accuracy, missing script/audio listing, cross-hotel isolation, honest return wipe, and zero public-host requests, while all existing Feature 001 and Feature 002 tests continue passing unchanged.
- **FR-034**: Project documentation MUST include: `WATCH-MODE.md` (action availability table across server-reachable / local Wi-Fi only / nothing, plus "How a message leaves the device" explaining current capabilities vs. native/hardware requirements, with range and cost for native/hardware options such as LoRa and BLE mesh included **only** where a reliable, citable source is available — never inventing figures or citations — and stating explicitly that a web page cannot perform LoRa or BLE mesh), `ARCHITECTURE.md` (gateways at camps/hotels, store-and-forward in transit, and clear statement that city-wide live coverage requires per-device radio plus gateway coverage not yet implemented), and `PROGRESS.md` (one line per item: done, or skipped and why).

### Key Entities

- **Watch Session**: A revocable, watch-scoped session bound to a single watch and active hotel stay, distinct from the six operator user roles, granting access only to that watch's own state and event submission.
- **Watch Outbox Event**: A compact, personally non-identifying record queued persistently on the device with a unique event identifier, event type, payload, device capture time, optional location-fix time, and acknowledgement state.
- **Hotel Walking Route**: A hotel-scoped (or global) walking path containing ordered waypoints, optional non-religious activity times entered by `HOS`, precomputed turn points generated upon approval, and an explicit approval state controlled by `OPS`/`ADM`.
- **Hotel Package**: A single versioned, integrity-verified offline bundle per hotel containing the offline map reference, approved routes with precomputed turn points, and audio pack metadata.
- **Per-Pilgrim Plan File**: A compact assignment file containing the pilgrim's approved journey plan, room/camp details, and assigned assembly point.
- **Preset Help Event**: One of four fixed, non-free-text help actions (`أنا تائه`, `تعبت`, `أحتاج مساعدة`, `انتهيت`) with defined escalation or log-only semantics.
- **Handover Verification Record**: A staff checklist record confirming package completeness, location permission, sound test/unlock, and airplane-mode reload check prior to issuing a watch (`"جاهزة"`).
- **Device Wipe Record**: An honest audit record of whether unsent events were flushed or formally handed over and whether on-device storage and cached files were actually wiped on return.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Reloading `/p/<code>` with network disconnected succeeds from cache in `100%` of offline-reload test runs and displays `"لا توجد بوابة — الرسائل محفوظة"`.
- **SC-002**: `100%` of events queued while offline replay in FIFO order with zero loss and zero duplicates after reconnection, with retry backoff bounded between `5 s` and `60 s`.
- **SC-003**: `100%` of transmitted events preserve their original device capture time (and location-fix time when available) alongside server receipt time without overwrite; `100%` of alert escalation timers run from server receipt time.
- **SC-004**: `0%` of unacknowledged events are ever shown as delivered; `100%` of offline SOS activations display `"محفوظة ولم تصل بعد"` and staff-seeking guidance until acknowledged, and `100%` of SOS alerts received more than `60 seconds` after device capture time (or queued while offline before delivery) are flagged as late with pressed-at time.
- **SC-005**: Position updates are recorded locally every `10 seconds` normally (and every `60 seconds` while battery is `≤ 20%` without active SOS), while routine uplinks respect the `5 min / 30 s / 60 min` duty cycle (never flooding every 10-second fix).
- **SC-006**: Off-route detection triggers in `100%` of sustained (`≥ 60 s`) good-accuracy (`±3 m`, `35 m` offset) test cases and `0%` of poor-accuracy (`±40 m`, `35 m` offset) or brief (`< 60 s`) test cases.
- **SC-007**: `100%` of `"أنا تائه"`, `"تعبت"`, and `"أحتاج مساعدة"` events notify eligible Tier 1 recipients and escalate exactly once to `OPS` after `5 minutes` unacknowledged; `0%` of `"انتهيت"` events open an alert or complete a ritual.
- **SC-008**: `100%` of unapproved `HOS` draft routes remain invisible to watches and unprovisionable by `HIS` until `OPS`/`ADM` approves them.
- **SC-009**: `100%` of cross-hotel access attempts across routes, packages, pilgrims, and alerts are denied and audited.
- **SC-010**: `100%` of return-wipe tests report `"تم المسح"` only after storage and caches are actually wiped and unsent events are flushed or formally handed over.
- **SC-011**: Runtime network audit records `0` requests from `/p/<code>` to any public host outside the same-origin local gateway.
- **SC-012**: `100%` of pre-existing Feature 001 and Feature 002 automated tests continue passing unchanged.
- **SC-013**: Required documentation (`WATCH-MODE.md`, `ARCHITECTURE.md`, `PROGRESS.md`) is complete and explicitly reflects current web limitations (no LoRa/BLE mesh in a browser, no city-wide live coverage without radio and gateways).
- **SC-014**: All five external readiness gates (scholarly approval, map/licensing, PDPL legal review, hardware validation, CST regulatory approval) remain explicitly marked **OPEN / UNVERIFIED**.

## Assumptions

- The reference prompt file is located at the repository root (`watch-offline-cli-prompt.md`); `docs/watch-offline-cli-prompt.md` does not exist in this repository.
- This specification governs a software reference implementation of the watch running on a pilgrim's phone browser via `/p/<code>` over a local hotel/camp gateway; it is not firmware for a microcontroller and does not perform real LoRa, BLE mesh, SMS, or cellular communication.
- All location tracks used in automated tests and demonstrations are simulated inside Makkah and explicitly labelled as simulation; real-world field testing in Saudi Arabia is outside software execution scope.
- Browser-based offline storage, geolocation, audio unlock, and screen keep-awake operate on best-effort basis and require HTTPS or localhost.
- All religious guidance content remains `draft_synthetic` until qualified scholarly approval is obtained externally.
- Governance decisions `D-053`–`D-056` (and Constitution `v2.1.0`, including the non-destructive `field_iot_events` rebuild) were formally ratified by the Product Owner on `2026-12-26` and recorded in `DECISIONS.md` and `.specify/memory/constitution.md`.
- All five external readiness gates recorded in `data/PRE-DEMO-GATES.md` remain **OPEN / UNVERIFIED** and are not closed by this feature.
