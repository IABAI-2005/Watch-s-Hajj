# Quickstart & Validation Guide: Phase 1 Simulation Platform

**Feature**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

This guide defines reproducible local setup and end-to-end validation steps for Phase 1 once implemented via `$speckit-tasks` and `$speckit-implement`.

---

## Prerequisites
- **Node.js 24 LTS** (confirmed locally: `v24.22.0`) — includes built-in `node:sqlite`, `node:crypto`, and native ESM support.
- **npm 11+** (confirmed locally: `11.19.1`).
- **No Docker, PostgreSQL, Redis, or cloud credentials required** (`D-016`).
- **Offline Makkah Map Archive (Runtime Directory — Pre-Demo Gate):** Local `.pmtiles` archive + `manifest.json` + style JSON + bundled Arabic/Latin glyphs + sprites + same-origin RTL text worker plugin placed in runtime **`data/map/`** (`MAP_DATA_DIR`, **outside** `frontend/public/`, gitignored — never committed or bundled by Vite), covering the **Haram area, Mina, Arafat, and Muzdalifah** from regional overview down to street & building-footprint detail.
  - **Dataset availability, exact bounding coordinates, building-footprint completeness, licensing, and attribution are UNVERIFIED** and must NOT be assumed cleared.
  - *Map Preparation & Validation Procedure (once a legally reusable source is selected):*
    1. Record source name, license, required attribution string, declared bounds, zoom range, and verification date inside `data/map/manifest.json` (read dynamically by `GET /api/v1/map/status`).
    2. Place `makkah.pmtiles`, `style.json`, `glyphs/`, `sprites/`, and `rtl-text.js` inside `data/map/` with zero external URLs in `style.json`.
    3. Run `npm run map:verify` to validate manifest integrity, required files, zero external URL references, and declared coverage of Haram, Mina, Arafat, and Muzdalifah.
    4. Run `npm run test:e2e:map-gate` in Playwright offline mode to verify authenticated HTTP `Range` (`206`) streaming, Arabic RTL labels, visible attribution, `0` external requests, and `0` broken tiles.

---

## Local Setup Commands (Post-Implementation)
```powershell
# 1. Install dependencies (monorepo workspaces: watch-core, backend, frontend)
npm install

# 2. Configure local demo secrets (AES-256-GCM field key + JWT secret; never committed)
Copy-Item .env.example .env

# 3. Initialize SQLite database & seed synthetic demo data
#    - 3 synthetic hotels with distinct capability profiles (D-023, D-027)
#    - 6 role demo logins (GS, OPS, ADM, MV, HIS, HOS)
#    - Synthetic groups, assembly points, approved routes across Haram/Mina/Arafat/Muzdalifah
#    - 50 synthetic pilgrims (optional consent-gated medical data) & watch pool
npm run db:seed

# 4. Run automated verification suites (Vitest unit + API/RBAC/isolation + standard Playwright E2E)
#    Note: Standard E2E uses an isolated test map fixture so tests run before legally verified map data is installed.
npm test
npm run test:e2e

# 4b. Pre-demo offline map verification gates (run once verified dataset + manifest.json are placed in data/map/)
npm run map:verify
npm run test:e2e:map-gate

# 5. Start the self-contained local demo server (single process serving API + SSE + map + SPA)
npm run dev
# Production-style single-process local demo:
npm run build
npm start
```

---

## End-to-End Validation Scenarios (Mapping to `SC-001`–`SC-010`)

| Scenario | How to Validate | Expected Outcome | Criteria |
|---|---|---|---|
| **1. Standalone Watch, Orthogonal State & Deviation Filter** | Open `/watch` (signed in as `OPS`/`ADM`), disconnect toggle ON, walk route, step `30 m` off route for `5 s` → return; then `30 m` off route for `60 s`; drop battery `<= 20%` while SOS/navigating | Arrows/symbols/vibration/sound cues + Arabic/English labels; `5 s` emits **0** alerts; `60 s` emits **1** off-route alert; `lowBatteryActive` does **not** erase `sosActive` or `navigationState`; outdated-route age warning (offline) and version-mismatch warning (connected hint) clear on Route Sync | `SC-004`, `SC-009` |
| **2. Offline SOS, Retry Dedupe & Server Closure** | Toggle `/watch` offline, hold SOS **3 s**, verify immediate vibration/audio cue and **no cancel control**, trigger repeat press, reconnect; close SOS as authorized responder | Exactly **1** active SOS incident appears with follow-up event attached; **0** lost, **0** duplicates; server queues internal `sos_closed` downlink which clears watch `sosActive` and restores normal duty cycle (zero pilgrim cancel) | `SC-001` |
| **3. Connected SOS Latency, Co-Tier 1 Lock & Escalation** | Trigger connected SOS under `Co-Tier 1`; confirm `< 30 s` arrival; attempt concurrent ack from `GS` and `HOS`; leave second SOS unacknowledged under `60×` clock | First ack wins atomic synchronous `BEGIN IMMEDIATE` lock (`409 Conflict` to loser, both logged); unacknowledged SOS escalates to Tier 2 at **3 min** and re-flags every **2 min**; Tier 2 takeover and `False Alarm` closure logged | `SC-002`, `SC-003`, `SC-006` |
| **4. Off-Route Escalation, Partial `Co-Tier 1` & Fallback** | Leave off-route alert unacknowledged under `60×` clock; return pilgrim to route; test `Co-Tier 1` hotel with `cap_sos_response=1` & `cap_route_compliance_off_route=0`; disable both Tier 1 responders and trigger another | Escalates **once** at **5 min** (no 2-min re-flag); stays open after returning to route until human closure; hotel receives SOS **only** and NOT off-route (`D-035`); zero eligible Tier 1 routes immediately to Tier 2 with fallback logged | `FR-016`, `D-031`, `D-035` |
| **5. Adaptive Hotel Dashboard, RBAC, `cap_device_health`, Medical Write/Read & Clock Control** | Log in as `HIS` and `HOS` across all 3 seeded hotels; verify `cap_device_health = 0` hides health fields on `GET /watches` & `low_battery`/`lost_connection` on `GET /alerts`; test `OPS` `PUT`/`GET /pilgrims/:id/medical` vs. `ADM` consent toggle only; test `POST /simulation/clock` as `GS`/`HOS`/`HIS`/`MV`; try cross-hotel URL & `GET /notifications` | Inventory always visible; Monitoring/SOS tabs appear only when enabled; strictly 6 roles with no 7th Hotel Admin role (`D-040`); `HIS` never sees location/SOS; cross-hotel returns `403`; **0** medical fields exposed to hotels, `GS`, `ADM`, `MV`, or `notification_logs`; `OPS` creates/reads/updates medical values only when consented (audit-logged); `ADM` toggles/revokes consent only (`403` on medical values, `D-037`); `POST /simulation/clock` returns `403` for non-`OPS`/`ADM` (`D-039`) | `SC-006` |
| **6. Hotel Stays, Watch Return Wipe, Maintenance, `state_epoch`, Kept-Watch Continuity & Historical Tracks** | Verify `HIS` sees active `hotel_stays` guest *before* watch assignment; test cross-hotel assignment (`403`); flag/clear maintenance; try returning watch with open SOS (`409`); close SOS, run Return (`Returned / Pending Reset`) → verify hotel PII vanishes & assignment-specific battery/connection alerts auto-clear → run `Complete Clean & Wipe` (`Available`, `hasPilgrimData=false`, bumped `state_epoch` rejects stale browser `localStorage`). On second watch, run `Keep-the-Watch` → send telemetry uplink as same pilgrim → verify zero previous-hotel access (`D-036`) → run `Simulate Subsequent User Transfer & Wipe`; test `GET /pilgrims/:id/tracks` across all 6 roles | Exact match to `D-024`, `D-032`, `D-036`, `D-038`; stale `localStorage` cannot overwrite wipe (`409 CONFLICT_STALE_EPOCH`); `HIS` route-sync blocked outside checkout/reset; kept watch continues operating for same pilgrim with zero previous-hotel visibility; original pilgrim tracks accessible **strictly** to `OPS` (`403` for `GS`, `ADM`, `MV`, `HIS`, `HOS`) | `SC-007` |
| **7. Watch Commands Loop, 50-Pilgrim Scenario & Audit Immutability** | Queue `route_switch`, `duty_cycle`, `ping_status`, and `route_sync` while `/watch` is offline, reconnect, inspect `GET /watches/:id/commands`; launch **50-pilgrim** preset; test `UPDATE`/`DELETE` on `audit_logs` in SQLite; run `ADM` CSV audit-log export | Commands transition `queued → delivered → acknowledged` via `command_ack` (`commandId`); **0** lost telemetry/SOS records; DB triggers reject `audit_logs` modification; `ADM` export logged inside `audit_logs`; `MV` daily report CSV has **0** PII fields | `SC-005`, `SC-010` |
| **8. Offline Makkah Map & Arabic RTL (`SC-008` Gate)** | After placing verified dataset + `manifest.json` in `data/map/`, run `npm run map:verify` and `npm run test:e2e:map-gate` (browser network aborted); pan across Haram, Mina, Arafat, Muzdalifah and to edge; toggle `ar` ↔ `en` | Real streets/buildings/landmarks rendered via authenticated HTTP `Range` (`206`) with visible license attribution from `manifest.json`, **0** online tile requests, **0** broken tiles, clean RTL mirroring | `SC-008`, `SC-009` |
| **9. PDPL Dynamic Retention & Anonymisation Guard** | Advance simulation clock past `pdpl_retention_days` (default 90 days) and query `GET /pdpl/retention-candidates`; attempt anonymizing pilgrim with active temporary watch assignment or open `sos`/`off_route` alert (including on a kept watch) (`409`); close alert and anonymize a pilgrim owning an `ownership_transferred_kept` watch with no open alert; verify future uplinks from that watch | Retention candidates respond dynamically to clock & setting changes; active temporary assignments and open alerts still block (`409`); kept watch without open alert does **not** block anonymisation or retention expiry — PII/medical/`external_ref_id` scrubbed to `NULL`, `anonymized_token` assigned, `kept_by_pilgrim_id` cleared to `NULL`, watch stays offline outside hotel inventory with zero hotel access, future telemetry is not linked to the anonymized identity, and pseudonymised tracks, daily aggregates, and immutable audit entries are preserved | `D-033`, `D-036`, `SC-010` |

See [rest-api.md](contracts/rest-api.md) for endpoint contracts and [data-model.md](data-model.md) for schema details.
