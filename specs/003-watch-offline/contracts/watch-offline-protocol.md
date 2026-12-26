# Watch Offline Protocol & Adapter Contracts: 003-watch-offline

**Feature Branch**: `003-watch-offline`
**Date**: 2026-12-26

---

## 1. Decision Engine (`packages/watch-core/src/decision-engine.ts`)

Pure TypeScript: zero browser APIs, zero I/O, zero network, zero AI calls. **Never** mutates `LocalRitualState` (`D-045`, `D-046`).

- **`TurnPoint`**: `{ index: number; lat: number; lon: number; bearingChangeDeg: number; direction: 'left' | 'right' | 'turn_around'; distanceFromStartMeters: number }`
- **`ActivityTimeWindow`**: `{ stageId?: string; labelAr: string; labelEn: string; startsAtMs: number; endsAtMs?: number }`
- **`DecisionEngineInputs`**:
  - `position: { lat: number; lon: number; accuracyMeters: number | null; recordedAtMs: number } | null`
  - `nowMs: number`
  - `route: WaypointRoute | null`
  - `turnPoints: readonly TurnPoint[]`
  - `assemblyPoint: { lat: number; lon: number; labelAr?: string; labelEn?: string } | null`
  - `ritualState: Readonly<LocalRitualState> | null`
  - `ritualPackage: Readonly<RitualContentPackage> | null`
  - `missingDayScript: boolean`
  - `activityTimes: readonly ActivityTimeWindow[]`
  - `offRouteDurationMs: number`
  - `batteryPct: number | null`
  - `lowBatteryAlreadyWarned: boolean`
  - `lastSyncMs: number | null`
- **`DecisionEngineOutput`**:
  - `instructionAr: string` / `instructionEn: string`
  - `warningKind: 'none' | 'off_route' | 'poor_accuracy' | 'low_battery' | 'missing_day_script' | 'stale_position'` — **Accuracy invariant**: `'poor_accuracy'` (`"الموقع غير دقيق الآن"`) fires **only** when accuracy is genuinely poor (`accuracyMeters === null || accuracyMeters > 30`, or `distance > 30 && (distance - accuracy) <= 30`), never for a good-accuracy fix on or near the approved route.
  - `warningAr: string | null` / `warningEn: string | null`
  - `countdownSeconds: number | null` (strictly `null` when no staff-entered `activityTimes` match)
  - `navigationMode: 'route' | 'straight_line_direction' | 'none'`
  - `directionBearingDeg: number | null`
  - `distanceMeters: number | null`
  - `directionLabelAr: string | null` / `directionLabelEn: string | null` (explicitly worded as direction, not walking path, when `navigationMode === 'straight_line_direction'`)
  - `nextTurnPoint: TurnPoint | null`
  - `triggerLowBatteryWarningOnce: boolean`
  - `recommendedSamplingMs: 10_000 | 60_000`
  - `allowedNextStageIds: string[]` (read-only via `ritual-engine.ts`)
- **`precomputeRouteTurnPoints(route: WaypointRoute): TurnPoint[]`** — Deterministic bearing-delta turn extractor executed server-side when an approved route is packaged.

## 2. Five Interchangeable Adapters (`frontend/src/watch/adapters/`)

1. **`GpsAdapter`**: `start(onFix, onError)`, `stop()`, `getPermissionState()` — returns `{ lat, lon, accuracy, recordedAtMs, gpsTimestampMs, simulated }`.
2. **`AudioAdapter`**: `unlockOnUserGesture()`, `playClip(cueKey)`, `speakNumber(value, locale)`, `listMissingScripts()`, `isArabicVoiceAvailable()`. Never claims a missing clip played.
3. **`StorageAdapter`**: `savePackage`, `loadPackage`, `saveProgress`, `loadProgress`, `appendTrack`, `loadTrack`, `pruneRoutineTrackIfNeeded`, `enqueueOutbox`, `listPendingOutbox`, `markAcked`, `deleteOutboxItem`, `getMeta`, `setMeta`, `wipeAll()` → `{ indexeddbWiped: boolean; cacheWiped: boolean; error?: string }`.
4. **`TransportAdapter`**: `sendTelemetry(payload)`, `sendFieldIoT(payload)`, `fetchPilgrimMe()`, `fetchHotelPackage()` — strictly same-origin gateway, zero public hosts.
5. **`BatteryAdapter`**: `read()`, `subscribe(cb)` — returns `{ supported: boolean; pct: number | null; charging: boolean | null }`. Unknown stays `null` (`"غير معروف"`).

## 3. Outbox Sync & Duty-Cycle Contract (`frontend/src/watch/outbox-sync.ts`)

- **Local recording interval**: `10_000 ms` normal; `60_000 ms` when `batteryPct <= 20 && !sosActive`; reverts immediately to `10_000 ms` on SOS or battery `> 20%`.
- **Network uplink duty cycle**: `5 min` normal, `30 s` during active SOS, `60 min` standby; **immediate** uplink for discrete events (`sos`, `off_route`, `battery_low`, `pilgrim_lost`, `pilgrim_exhausted`, `pilgrim_need_help`, `pilgrim_finished`).
- **Backoff**: FIFO replay while page is open, starting at `5 s`, doubling up to `60 s` cap, resetting on success.
- **Ack-before-delivered**: An event transitions `'pending' → 'acked'` **only** upon HTTP `200` server acknowledgement.
- **Session expiry/revocation (`401`/`403`)**: **Never** delete pending outbox items; halt automatic retries, show offline/auth-needed notice, preserve items for reconnection or `D-050` handover.
- **Stale epoch (`409 CONFLICT_STALE_EPOCH`)**: Refresh `GET /api/v1/pilgrim/me` epoch; keep unsent safety items preserved.

## 4. Service Worker Cache Contract (`frontend/public/sw.js`)

- **`install`**: Precache app shell (`'/'`, `'/index.html'`, built manifest assets when provided) and call `self.skipWaiting()`.
- **`activate`**: Delete old cache versions (`cacheName !== 'pilgrim-watch-v1'`) and call `self.clients.claim()`.
- **`fetch`**:
  - Non-same-origin requests: pass through (never cached; runtime audit asserts zero public hosts on `/p/<code>`).
  - `/api/*`: **network-only** (never cached, never served stale).
  - Navigation requests for `/p/*`: serve cached app shell fallback when offline.
  - Static same-origin assets: cache-first with network fallback.
- **Messages**: Supports `CACHE_PACKAGE` (pre-cache hotel package assets) and `CLEAR_CACHES` (used during verified return wipe).
