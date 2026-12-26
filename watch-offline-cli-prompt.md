# Task: make `/p/<code>` behave as the pilgrim's watch, offline-first

Repository: https://github.com/IABAI-2005/Watch-s-Hajj (reviewed at commit 73124af). Reply to me in Arabic. Keep code, identifiers and commit messages in English.

## 0. Before any code
1. Read `.specify/memory/constitution.md`, `DECISIONS.md`, `specs/001*`, `specs/002*`, `data/PRE-DEMO-GATES.md`, `PilgrimPage.tsx`, `VirtualWatchPage.tsx` and `packages/watch-core`.
2. Run `npm ci`, `npm run build`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run test:e2e:002` (Node 24+). Record the baseline. Report anything already failing; do not hide it.
3. Verify the "known gaps" below in the code. If one is wrong, say so.
4. Following the repo's Spec Kit flow, create `specs/003-watch-offline/` (spec, plan, tasks) and draft:
   - D-053: route authoring by hotel staff (below) + the matching constitution amendment.
   - D-054: watch session lasts for the hotel stay, revocable (extends D-052's 12 h).
   - D-055: four preset message event types and their escalation.
   - D-056: on-device storage, device timestamps, wipe on return.
5. **STOP ONCE.** Show me all drafts, any conflict you found, and every new dependency, in one approval request. After I reply "approved", continue through all phases without further questions.

Stop again only before: merging to `main` (it publishes GitHub Pages), deleting data, a destructive migration, spending money, or a change that contradicts an approved decision.

## Known gaps to verify
- No service worker or IndexedDB; the uplink queue is in memory.
- The server overwrites watch uplink timestamps with its simulation clock.
- `/p/<code>` has no voice and no route guidance; related logic lives in `VirtualWatchPage.tsx`.
- `waypoint_routes` has no `hotel_id`; only `system_admin` creates routes; there is no route drawing UI.

## Fixed constraints
- The page is the reference implementation of the watch. The real watch has **no SIM**; no SMS, no `sms:` links, no NB-IoT. LoRa hardware comes later, so this code will not run on a microcontroller as is.
- The "gateway" here is the hotel/camp server reached over local Wi-Fi, standing in for the field channel. Keep it transport-neutral (D-048) and payloads small, with no personal data.
- Keep the six roles. Keep `hotel_id` isolation and Ministry oversight. HIS never gets location, SOS or ritual history.
- Rituals are never auto-completed (D-045). Religious content stays `draft_synthetic` until a qualified scholar approves it (D-044).
- Feature 001 and 002 tests must keep passing. Never weaken a test to make it pass.
- Never fake data, delivery, battery, position or approval. Call the logic "Decision Engine", never "AI". No Gemini or other external call from the watch page.
- Geolocation and service workers need HTTPS or localhost.

## Phase 1: works offline, keeps the truth
- Service worker caches the app shell and the watch package; a reload with no network opens the watch.
- IndexedDB holds package, progress, track and outbox. Replay in order, idempotent by `clientEventId`, with backoff (5 s up to 60 s) while the page is open.
- Every event keeps `recordedAtMs` (device, plus GPS time if available). The server stores it next to its own receive time and never overwrites it. Escalation timers run from receipt. A late SOS is flagged with the time it was pressed.
- Record position locally every 10 s. Uplink at the existing duty cycle (5 min normal, 30 s during SOS, 60 min standby) and immediately on events. Do not upload every 10 s point.
- Show as delivered only after a server acknowledgement.
- SOS: 3 s hold, no confirmation, no pilgrim cancel. Visible alarm, tone, vibration. Until acknowledged show "محفوظة ولم تصل بعد" and tell the pilgrim to seek a staff member. Repeat presses join the open incident (D-030).
- Watch session valid for the stay and revocable. Offline data keeps working if the session expires; unsent events are never discarded silently.

## Phase 2: watch face, voice, guidance
- A watch screen, not a dashboard: square layout safe inside a circle, scaled to the phone, Arabic RTL (English kept), simple Modern Standard Arabic.
- Face: time, ritual stage, next action, countdown, battery (or "غير معروف"), SOS, "متصل بالبوابة" or "لا توجد بوابة — الرسائل محفوظة", and "آخر تحديث للموقع قبل N ثانية". Stale positions are never shown as live.
- Day view: all stages in order, current highlighted, finished ones kept. Confirmation buttons: تم / لم يتم / لست متأكداً. Plus repeat.
- Tap the face: "Where am I?" and "What is next?".
- "مساعدة" button opens four spoken icon buttons: أنا تائه / تعبت / أحتاج مساعدة / انتهيت. The first three raise an alert to the hotel's configured Tier 1, escalating once to OPS after 5 min if unacknowledged. "انتهيت" is logged only and completes no ritual.
- Countdown only for activity times entered by hotel staff. No time entered means no countdown. A missing day script is announced; never improvise.
- Decision Engine in `watch-core`, pure TypeScript, unit-tested. Inputs: position, route, stage, elapsed time, battery, last sync. Output: next instruction and warning. It composes the existing ritual engine and never changes ritual state.
- Off route: only when (distance − GPS accuracy) > 30 m for 60 s. Poor accuracy says "الموقع غير دقيق الآن".
- Turn points are computed from the approved route when the package is built. No routing engine on the watch. Far from any route: arrow and straight-line distance to the nearest route point or assembly point, clearly worded as a direction, not a path.
- Audio: pre-recorded files (D-047), labelled unapproved in the prototype. Web Speech only for variable numbers when an Arabic voice exists. If files are missing, list the scripts to record and show text; do not pretend.
- Speak on stage change and off route. Unlock audio with a tap at handover. Use Wake Lock where supported. After the page was hidden, show the gap; never claim it tracked or spoke.
- Offline map on demand only (D-042), using the existing `data/map/makkah.pmtiles`. Attribution stays visible.
- Low battery (20%): warn once, reduce sampling, keep SOS.
- Put GPS, audio, storage, transport and battery behind adapters.

## Phase 3: hotel routes, package, handover
- HOS with `cap_journey_operations = 1` draws routes and enters activity times for its own hotel only. OPS approves. Only approved routes reach watches. HIS provisions.
- One hotel package (map, routes, audio, versioned and checksummed) plus a small per-pilgrim file (plan, room/camp, assembly point).
- Handover screen for staff: package complete, GPS permission, sound test, airplane-mode reload test, then "جاهزة".
- Return: flush or formally hand over unsent events (D-050), then wipe IndexedDB and caches. A wipe is reported only when it actually ran.
- Isolation tests proving one hotel cannot read another's routes, packages, pilgrims or alerts.
- Track replay in a staff view on the device; server history stays OPS only (D-038).

## Testing and docs
- Add unit, API and Playwright tests for: offline reload, outbox order and dedup, original timestamps, ack before "delivered", SOS offline then online, off-route with good and poor accuracy, missing script, hotel isolation, wipe.
- GPS in tests and demo uses simulated tracks inside Makkah, labelled as simulation. Field testing in Saudi Arabia is not done by you.
- Run a runtime audit: the watch page makes no request to any public host.
- `WATCH-MODE.md`: table (action / server reachable / local Wi-Fi only / nothing), and "How a message leaves the device": what exists now, what needs native code or hardware (LoRa, BLE mesh), with range and cost only where you can cite a source. State that a web page cannot do LoRa or BLE mesh.
- `ARCHITECTURE.md`: gateways where pilgrims stand (camps, hotels), store-and-forward in transit, and that city-wide live coverage needs per-device radio plus gateway coverage, not implemented.
- `PROGRESS.md`: one line per item: done, or skipped and why.

## Git
Work on branch `003-watch-offline`, small commits, push the branch after each phase. No force-push, no history rewrite. Next phase starts only when the current one's tests pass. Then ask me before merging to `main`.

## Approvals you cannot give
Scholarly approval, map and licensing verification, PDPL legal review, hardware validation and CST approval are external. Keep them OPEN in `PRE-DEMO-GATES.md`.

## Final report
Commit hashes, the watch page path, commands run with results, what you could not verify, and three things I should click to check it myself.
