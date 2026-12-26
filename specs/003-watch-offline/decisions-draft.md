# Decisions D-053 – D-056 (specs/003-watch-offline)

**Status: RATIFIED & SYNCHRONIZED (2026-12-26).**
The Product Owner formally approved `D-053` through `D-056`, Constitution amendment **v2.1.0**, and the idempotent non-destructive `field_iot_events` table rebuild. Canonical authoritative records are now maintained in [DECISIONS.md](../../DECISIONS.md) (`D-053`–`D-056`) and [.specify/memory/constitution.md](../../.specify/memory/constitution.md) (`v2.1.0`). This file is retained as the historical feature draft record.

---

### D-053 — Hotel Route Authoring & Activity Times by HOS with OPS Approval Gate (Draft)
- **Date (proposed):** 2026-12-25
- **Dependencies:** `D-019`, `D-020`, `D-023`, `D-043`, `D-045`, `D-046`, `D-051`
- **Decision:**
  - When `hotels.cap_journey_operations = 1`, `Hotel Operations Staff (HOS)` MAY author walking routes (waypoint lists) and enter non-religious activity times (e.g., "Departure to Mina — 05:30") **strictly for their own hotel** (`hotel_id = user.hotelId`).
  - Every route created or modified by `HOS` is forced to `is_approved = 0` and MUST remain invisible to pilgrim watches and ineligible for provisioning until an `Operations Room Operator (OPS)` or `System Admin (ADM)` explicitly approves it (`is_approved = 1`, recording `approved_by_user_id` and `approved_at`).
  - `ADM`-authored global/ministry routes (`hotel_id IS NULL`) retain their existing Feature 001 default (`is_approved = 1`) so all existing Feature 001/002 behavior and tests remain intact.
  - `Hotel Inventory Staff (HIS)` provisions **only approved routes** belonging to their own hotel or approved global routes (`hotel_id IS NULL`), and never authors or modifies routes.
  - **Existing Isolation Gap Fixed:** `GET /api/v1/routes` currently returns `routeRepo.listAll()` for `HIS` and blocks `HOS`. Under D-053, `HIS` and `HOS` MUST be scoped strictly to their own `hotel_id` plus approved global routes (`hotel_id IS NULL AND is_approved = 1`). `HOS` may also view its own hotel's pending (`is_approved = 0`) drafts. `OPS`/`ADM` retain full read visibility across all hotels for oversight and approval.
  - **Precomputed Turn Points:** When a route is approved and packaged, the server computes `turn_points_json` deterministically using `@spw/watch-core` geometry functions. No routing engine runs on the watch.
  - **Additive Schema:** `waypoint_routes` gains nullable `hotel_id`, `activity_times_json`, `turn_points_json`, `approved_by_user_id`, and `approved_at`. A new `hotel_packages` table stores versioned, SHA-256 checksummed per-hotel offline packages (map metadata, approved routes + turn points, audio manifest).
- **Never:** `HOS` never edits religious rules, ritual sequences, scholarly-approved content, or another hotel's routes or activity times. Route authoring or arrival at a waypoint never auto-completes a ritual step (`D-045`).
- **Conflict Resolution:** Feature 001 tests assume `waypoint_routes` inserts without `hotel_id` default to `is_approved = 1`. Keeping `hotel_id` nullable with `DEFAULT NULL` and `is_approved` defaulting to `1` only for `ADM` global inserts preserves 100% backward compatibility.

---

### D-054 — Watch Session Valid for the Hotel Stay, Revocable & Offline-Resilient (Draft; extends D-052)
- **Date (proposed):** 2026-12-25
- **Dependencies:** `D-024`, `D-036`, `D-050`, `D-052`
- **Decision:**
  - The watch-scoped pilgrim session introduced in `D-052` is anchored to the **active hotel stay** (`hotel_stays.status = 'active'`) rather than a fixed 12-hour wall-clock limit.
  - Because browser cookies/JWTs require bounded lifetimes for security, the session token uses a **sliding 24-hour TTL** that is silently refreshed on `GET /api/v1/pilgrim/me` (issuing a fresh cookie) while the hotel stay remains `active`, the watch remains `assigned`, and the `watch_access_codes` row is unrevoked.
  - For a `ownership_transferred_kept` watch (`D-036`, no active hotel stay), the session retains `D-052`'s **12-hour renewable TTL** while the watch access code remains unrevoked and `device_has_pilgrim_data = 1`.
  - The session is **immediately revocable at any time** by: (a) regenerating the watch access code (`D-052`), (b) explicit revocation via `POST /api/v1/watches/:id/access-code/revoke` (same roles/hotel scope as code issuance), (c) watch return/wipe, or (d) hotel stay ending (`ended_return`, `ended_keep_transfer`, `ended_checkout`).
  - **Offline Survival & No Silent Discard:** If the session expires or the server is unreachable while the watch is offline, the watch MUST keep operating locally (cached watch face, ritual progress, position track, and persistent outbox). **Existing Defect Fixed:** `PilgrimPage.tsx` (lines 313–317) currently clears `queueRef.current = []` on HTTP `401`/`403`. Under D-054, unsent outbox events MUST NEVER be silently discarded on session expiry or revocation; they remain stored in IndexedDB and are either flushed upon authorized reconnection or surfaced to staff for formal handover (`D-050`) during return.
  - Revocation is detected on the next server contact; while offline, the watch shows `"لا توجد بوابة — الرسائل محفوظة"` instead of claiming connectivity.
- **Never:** A watch session never acquires any of the 6 user roles, never accesses operator routes, and never exposes another watch's data.

---

### D-055 — Four Preset Help Message Event Types & Single 5-Minute Escalation (Draft)
- **Date (proposed):** 2026-12-25
- **Dependencies:** `D-030`, `D-031`, `D-035`, `D-045`, `D-048`, `D-050`
- **Decision:**
  - The watch `"مساعدة"` button exposes **exactly four** preset, non-free-text, spoken icon buttons transported over the existing Field IoT Channel (`POST /api/v1/field-iot/uplink`) as additive `field_iot_events.event_type` values:
    1. `pilgrim_lost` (`أنا تائه`) — opens a `journey_alerts` record (`type = 'guide_referral'`, `preset_help_type = 'pilgrim_lost'`, `escalation_timeout_minutes = 5`) routed to the hotel's configured Tier 1 recipients (respecting `D-031`/`D-035` per-alert eligibility and `hotel_id` isolation). Escalates **once** to `OPS` after **5 minutes** if unacknowledged (no 2-minute SOS-style repeat re-flagging).
    2. `pilgrim_exhausted` (`تعبت`) — same routing and single 5-minute escalation as `pilgrim_lost`.
    3. `pilgrim_need_help` (`أحتاج مساعدة`) — same routing and single 5-minute escalation as `pilgrim_lost`.
    4. `pilgrim_finished` (`انتهيت`) — **log-only**: stored in `field_iot_events` and shown in compact staff views; opens **no alert**, triggers **no escalation**, and completes **no ritual step** (`D-045`).
  - All four events are pseudonymous on the wire (no PII, no raw audio), idempotent by `(watch_id, client_event_id)`, and carry device `recordedAtMs` (plus optional `gpsTimestampMs`). Escalation timers run strictly from **server receipt** (`opened_sim_ms`), never from the device timestamp.
  - Existing Feature 002 `guide_referral` alerts (non-preset) retain their existing configurable **10-minute** default unchanged via `COALESCE(escalation_timeout_minutes, <setting>)`.
- **Conflict / Migration Note (Requires Explicit PO Approval):**
  - `field_iot_events` in `backend/src/db/schema-v2.sql` enforces a 5-value `CHECK` constraint on `event_type`. SQLite cannot alter a `CHECK` constraint in place.
  - Resolution: execute an **idempotent, non-destructive transactional table rebuild** (`BEGIN IMMEDIATE`) in `applySchemaV3()`, guarded by inspecting `sqlite_master` SQL so it runs at most once, copying 100% of existing rows, adding `recorded_at_ms` and `gps_timestamp_ms`, and preserving existing indexes and foreign keys.
- **Never:** No free-text messaging, no chat, no SMS or `sms:` links, and no automated religious completion or ruling.

---

### D-056 — On-Device Storage, Device Timestamps, Duty-Cycle Sync & Honest Wipe-on-Return (Draft)
- **Date (proposed):** 2026-12-25
- **Dependencies:** `D-008`, `D-009`, `D-024`, `D-028`, `D-042`, `D-048`, `D-050`
- **Decision:**
  - **Offline Shell & Package:** A real Service Worker (`frontend/public/sw.js`, registered by `frontend/src/registerServiceWorker.ts`) caches the app shell and watch package assets so reloading `/p/<code>` without network boots the watch face. Requests to `/api/*` are strictly **network-only** and never cached by the service worker.
  - **IndexedDB Persistence (`watch-offline-v1`):** Holds `package`, `progress`, `track`, `outbox` (keyed by `clientEventId` for idempotency), and `meta`. Outbox replays in FIFO order with exponential/bounded backoff (`5 s` up to `60 s`) while the page is open.
  - **Truthful Timestamps:** Every uplinked event carries `recordedAtMs` (device wall clock) and optional `gpsTimestampMs` (`pos.timestamp` when supplied by GPS). The server stores `recorded_at_ms` and `gps_timestamp_ms` **alongside** its own receive timestamps (`sim_timestamp_ms` / `ingested_wall_at`) and **never overwrites** the device values. Alert escalation timers run from server receipt. A late-arriving SOS stores `device_pressed_at_ms` and `is_late_sos = 1` so staff clearly see both when it was pressed and when it was received.
  - **Sampling vs. Duty-Cycle Uplink:** Position is recorded **locally** in IndexedDB every **10 seconds**. Network uplinks occur strictly at the existing duty cycle (**5 min normal**, **30 s during SOS**, **60 min standby**) and **immediately** on discrete events (`sos`, `off_route`, `battery_low`, `pilgrim_lost`, `pilgrim_exhausted`, `pilgrim_need_help`, `pilgrim_finished`). Never upload every 10-second fix.
  - **Ack-Before-Delivered:** An outbox item is displayed as `"تم التسليم"` only after a server HTTP 200 acknowledgement. Until then, SOS displays `"محفوظة ولم تصل بعد"` and instructs the pilgrim to seek a nearby staff member.
  - **Honest Wipe on Return:** Extending `D-024`/`D-050`, watch return requires flushing or formally handing over unsent outbox events, then executing real browser `indexedDB.deleteDatabase('watch-offline-v1')` and `caches.delete(...)`, recording the wipe outcome in `watch_device_wipes`, and reporting `"تم المسح"` in the UI **only when deletion actually succeeded**.
- **Never:** Never fabricate delivery, battery, position, timestamps, audio, or wipe confirmation. Acknowledge in `WATCH-MODE.md` that browser storage is best-effort compared to hardware secure storage.

---

## Constitution Amendment (Draft — v2.0.0 → v2.1.0, requires Product Owner approval)

**Proposed Change:** Add the following clause under **Principle I (Offline-First & Field Resilience)** and register Feature 003 artifacts (`WATCH-MODE.md`, `ARCHITECTURE.md`) under Principle VII:

> **Watch-Shaped Offline Reference Page (`D-053`–`D-056`, Feature 003):** The `/p/<code>` pilgrim page is the **reference software implementation of the watch face**. It MUST operate offline-first (service-worker shell + IndexedDB package, progress, track, and outbox), MUST preserve device `recordedAtMs` (and optional `gpsTimestampMs`) on every uplink without server overwrite, MUST gate hotel-authored routes and activity times behind `OPS` approval, MUST restrict preset help messages to the four approved event types (`pilgrim_lost`, `pilgrim_exhausted`, `pilgrim_need_help`, `pilgrim_finished`) with their defined escalation, MUST never silently discard unsent events on session expiry, and MUST wipe on-device storage only as part of the formal return/handoff flow with honest reporting. It is strictly a web software reference: it MUST NOT claim to run on watch firmware, MUST NOT make public-host requests, and MUST NOT use SIM, SMS, cellular, NB-IoT, LoRa, or BLE mesh transports.

**Version Impact:** `MINOR` → **2.1.0** (additive governing clause; no existing principle weakened or redefined).

## Sync Impact Report (to be executed only after Product Owner approval)
- `DECISIONS.md`: append ratified `D-053` through `D-056`.
- `.specify/memory/constitution.md`: apply Principle I clause and bump to `v2.1.0`.
- `docs/glossary.md`: add **Decision Engine**, **recordedAtMs**, **gpsTimestampMs**, **hotel package**, **outbox**, **precomputed turn points**.
- `data/PRE-DEMO-GATES.md`: keep all 5 gates **OPEN / UNVERIFIED**; add note referencing Feature 003 storage/audio/runtime-audit boundaries.
