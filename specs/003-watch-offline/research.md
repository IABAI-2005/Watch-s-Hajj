# Phase 0 Research: 003-watch-offline — Offline-First Pilgrim Watch Experience

**Feature Branch**: `003-watch-offline`
**Date**: 2026-12-26
**Governance Baseline**: Constitution `v2.1.0`, `DECISIONS.md` (`D-001`–`D-056`), clarified `spec.md` (`2026-12-26` session)

---

### 1. Service Worker Placement & Cache Strategy (`FR-001`, `D-056`)
- **Decision**: Place the executable Service Worker at `frontend/public/sw.js` and replace `frontend/src/registerServiceWorker.ts` with a real registration, update, package-cache, and cache-wipe helper. Cache app shell assets and watch package assets; force all `/api/*` requests strictly **network-only** (never cached).
- **Rationale**: Vite copies `frontend/public/` verbatim to `dist/` at build time without needing new build plugins or NPM dependencies. Keeping `/api/*` network-only guarantees live RBAC/revocation checks and truthful offline status.
- **Alternatives considered**:
  - Workbox plugin (`vite-plugin-pwa`): rejected because it adds new NPM dependencies when native SW APIs cover the exact requirement.
  - Inline SW inside `src/`: rejected because browsers require a served JS script file outside the bundled app entry.

### 2. Persistent On-Device Storage (`watch-offline-v1`) & Retention (`FR-002`, `FR-003`, `D-056`)
- **Decision**: Use native browser `IndexedDB` (`watch-offline-v1`) with object stores: `package`, `progress`, `track`, `outbox` (keyed by `clientEventId`), and `meta`. Outbox replays FIFO with bounded backoff (`5 s → 60 s`) while the page is open. **Retention rule (`2026-12-26`):** discrete safety/operational outbox events (`SOS`, preset help, ritual confirmations) are **never** evicted before server ack or formal `D-050` handover; routine location track retains `≥ 24 h` of 10-second points where space permits and prunes oldest routine points first under storage pressure with an honest storage warning.
- **Rationale**: Native IndexedDB survives reloads, requires zero NPM dependencies, and prevents silent loss of critical distress events.
- **Alternatives considered**:
  - `localStorage`: rejected due to synchronous main-thread blocking and small (~5 MB) quotas unsuitable for packages and 24 h tracks.
  - Fixed FIFO cap dropping oldest outbox item (current `PilgrimPage.tsx` `MAX_QUEUE = 100`): rejected because it risks silently dropping an unacknowledged SOS.

### 3. Non-Destructive SQLite Rebuild of `field_iot_events` (`FR-014`, `D-055`)
- **Decision**: Perform an **idempotent, non-destructive transactional table rebuild** inside a synchronous `BEGIN IMMEDIATE` transaction in `applySchemaV3()`, guarded by checking `sqlite_master` SQL for `'pilgrim_lost'`. Copies 100% of existing rows, widens `event_type CHECK` from 5 to 9 values (5 Feature 002 + 4 preset help), adds `recorded_at_ms` and `gps_timestamp_ms`, verifies row counts match, swaps table, and recreates indexes. Explicitly approved by Product Owner on `2026-12-26`.
- **Rationale**: SQLite does not support `ALTER TABLE ... DROP/MODIFY CHECK`. Guarded transactional rebuild preserves 100% of existing Feature 002 data and stays safe across repeated restarts.
- **Alternatives considered**:
  - Creating a parallel `preset_help_events` table: rejected because `D-055` specifies transporting the four presets on the existing Field IoT Channel as `field_iot_events.event_type` values.

### 4. Stay-Anchored Sliding Watch Session & No Silent Discard (`FR-009`, `D-054`)
- **Decision**: Anchor watch session validity to `hotel_stays.status = 'active'` with a sliding `24-hour` HTTP-only JWT cookie refreshed silently by `GET /api/v1/pilgrim/me` (retaining `D-052`'s `12-hour` renewable TTL for `ownership_transferred_kept` watches). Add explicit `POST /api/v1/watches/:id/access-code/revoke`. Remove the defect in `PilgrimPage.tsx` (`queueRef.current = []` on `401`/`403`) so unsent outbox events survive expiry/revocation for authorized reconnection or `D-050` handover.
- **Rationale**: Elderly pilgrims cannot re-authenticate mid-journey, while immediate server-side revocation on stay end/return/regeneration satisfies security.
- **Alternatives considered**:
  - Non-expiring JWT: rejected as a security risk if a cookie leaks.
  - Clearing outbox on `401`/`403`: rejected because it violates "never silently discard unsent SOS/safety events".

### 5. Pure TypeScript Decision Engine (`FR-016`–`FR-018`, `D-045`, `D-046`, `D-053`, `D-056`)
- **Decision**: Replace `packages/watch-core/src/decision-engine.ts` with a pure, zero-I/O, zero-AI module exported from `packages/watch-core/src/index.ts`. Reuses `pointToRouteDistanceMeters`, `haversineMeters`, and `bearingDegrees` from `geometry.ts`, and read-only `getAllowedNextStages` / `evaluateContextualSignals` from `ritual-engine.ts`. Adds `precomputeRouteTurnPoints(route)` (called server-side when packaging approved routes). Implements:
  - Off-route warning strictly when `(distance − accuracy) > 30 m` continuously for `60 s`.
  - Poor accuracy → `"الموقع غير دقيق الآن"` instead of false off-route.
  - Straight-line direction mode when no approved route is assigned or distance `> 150 m` (`2026-12-26`), targeting nearest approved-route point (or assembly point if no route or closer), worded explicitly as a direction, not a path.
- **Rationale**: Guarantees deterministic, testable guidance with zero state mutation and zero routing computation on the watch.
- **Alternatives considered**:
  - On-watch routing engine (OSRM/Valhalla): rejected as incompatible with watch budgets and forbidden by the prompt.
  - Calling an LLM/Gemini from the watch: explicitly prohibited.

### 6. Offline Arabic Audio, Wake Lock & Hidden-Page Gap (`FR-019`, `FR-020`, `D-047`)
- **Decision**: Pre-recorded simple Modern Standard Arabic clips in `frontend/public/audio/` (explicitly labelled unapproved in prototype until Gate 1). Web Speech synthesis used **only** for variable numbers when an Arabic voice is present. When clips are missing, list exact scripts to record and show text only. Unlock audio on explicit staff tap at handover. Request Screen Wake Lock where supported. On `visibilitychange`, record hidden-to-visible intervals and display the tracking/speech gap honestly.
- **Rationale**: Prevents pretending audio played or background tracking stayed continuous on mobile browsers.
- **Alternatives considered**:
  - Full TTS for religious guidance: rejected (`D-047` requires professionally reviewed pre-recorded audio; Web Speech is only for variable numbers).

### 7. Five Interchangeable Adapters (`FR-023`)
- **Decision**: Isolate `GpsAdapter`, `AudioAdapter`, `StorageAdapter`, `TransportAdapter`, and `BatteryAdapter` under `frontend/src/watch/adapters/`. Simulated Makkah tracks in tests/demos plug into `GpsAdapter` and stay explicitly labelled as simulation.
- **Rationale**: Keeps `PilgrimPage.tsx` clean, testable, and future-ready for native/hardware shells.

### 8. Strategy for the 5 Antigravity-Created Draft Files
- `frontend/src/registerServiceWorker.ts`, `frontend/src/lib/watch-indexeddb.ts`, `frontend/src/lib/timestamp.ts`, `packages/watch-core/src/decision-engine.ts`: Antigravity-created draft files evaluated for **safe in-place replacement/integration** during Phase 1 (`T1.1`–`T1.3`) and Phase 2 (`T2.1`) — all four have zero callers and critical TypeScript/runtime/logic defects documented in the read-only audit.
- `frontend/e2e/phase1-watch-offline.spec.ts`: Antigravity-created draft E2E file with syntax/API errors (`vitest`/`react-dom/test-utils`/`page.context().offline()`); slated for safe replacement or removal before running Playwright E2E suites.
