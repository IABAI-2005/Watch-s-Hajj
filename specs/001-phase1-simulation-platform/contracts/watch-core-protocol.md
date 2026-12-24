# Shared Watch Core Protocol (`packages/watch-core`)

**Feature**: `001-phase1-simulation-platform` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

`packages/watch-core` is a **pure, zero-I/O TypeScript package** shared identically by the browser **Virtual Watch UI**, the automated **Scenario Simulator**, and the backend spatial/geometry checks (**D-007**, `FR-001`). It has zero network, DOM, or database dependencies.

---

## Core Data Types

```ts
export type DutyCycleMode = 'normal' | 'sos' | 'standby';

export type NavigationState =
  | 'idle'
  | 'navigating'
  | 'deviated_pending' // off-route >= 30 m, waiting for 60 s confirmation
  | 'deviated'         // confirmed off-route alert emitted
  | 'sleep';

export type PrimaryDisplayStatus =
  | 'sos_active'
  | 'deviated'
  | 'low_battery'
  | 'navigating'
  | 'idle'
  | 'sleep';

export type GuidanceDirection = 'forward' | 'left' | 'right' | 'turn_around' | 'arrived' | 'no_route';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface WaypointRoute {
  id: string;
  version: number;
  publishedAtSimMs: number;
  waypoints: Array<LatLon & { labelEn?: string; labelAr?: string }>;
}

export interface GuidanceCue {
  direction: GuidanceDirection;
  distanceToNextMeters: number;
  bearingDegrees: number;
  distanceFromRouteMeters: number;
  vibrate: boolean;
  soundCue: 'none' | 'turn' | 'arrived' | 'off_route' | 'sos_confirmed' | 'outdated_route';
  outdatedRouteWarning: boolean;
  symbolCode: string; // non-text-only visual indicator
}

/**
 * Strictly PII-FREE simulated LoRaWAN uplink payload (D-004, D-008, FR-008).
 * MUST NEVER contain name, passport/ID, externalRefId, or medical data.
 */
export interface LoRaPayload {
  watchId: string;
  clientEventId: string; // idempotency key for retry deduplication (SC-001)
  seq: number;
  stateEpoch: number;    // monotonic server-synced epoch protecting wiped state from stale browser storage
  simTimestampMs: number;
  lat: number;
  lon: number;
  batteryPct: number;
  connectionStatus: 'connected' | 'offline' | 'standby';
  routeStatus: 'on_route' | 'off_route' | 'outdated' | 'no_route';
  eventType: 'location' | 'sos' | 'off_route' | 'battery_low' | 'route_outdated' | 'command_ack';
  commandId?: string;    // populated for command_ack (correlates route_switch, duty_cycle, ping_status, route_sync, sos_closed)
  commandResult?: 'applied' | 'rejected';
}

/**
 * Downlink command envelope returned in UplinkResponse.pendingCommands.
 * Note: 'sos_closed' is an INTERNAL server-generated lifecycle notification emitted
 * strictly after authorized human closure (resolved / false_alarm) of an SOS alert.
 * It is NOT a pilgrim cancel and NOT a new operator command beyond D-014.
 */
export interface WatchCommand {
  id: string;
  type: 'route_switch' | 'duty_cycle' | 'ping_status' | 'route_sync' | 'sos_closed';
  route?: WaypointRoute;               // populated for route_sync only
  targetRouteId?: string;              // populated for route_switch
  dutyCycleMode?: DutyCycleMode;       // populated for duty_cycle
  alertId?: string;                    // populated for internal sos_closed only
  restoreDutyCycleMode?: DutyCycleMode; // populated for internal sos_closed only (defaults to 'normal')
  issuedSimMs: number;
}

export interface UplinkResponse {
  accepted: boolean;
  deduplicated: boolean;
  stateEpoch: number;
  pendingCommands: WatchCommand[];
  serverSyncHints?: {
    latestRouteVersion?: number | null;
  };
}

export interface WatchThresholds {
  sosLongPressMs: number;          // default 3000 (D-028)
  offRouteDistanceMeters: number;  // default 30 (D-010)
  offRouteConfirmMs: number;       // default 60000 (D-010)
  lowBatteryPct: number;           // default 20 (D-028)
  outdatedRouteMaxAgeMs: number;   // default 30 * 86400 * 1000 (D-028)
  dutyCycleNormalMs: number;       // default 5 * 60 * 1000 (D-028)
  dutyCycleSosMs: number;          // default 30 * 1000 (D-028)
  dutyCycleStandbyMs: number;      // default 60 * 60 * 1000 (D-028)
}

export interface WatchState {
  watchId: string;
  stateEpoch: number;               // monotonic server-synchronized epoch; incremented on assign/sync/wipe
  navigationState: NavigationState; // orthogonal navigation & route-deviation state
  sosActive: boolean;               // orthogonal SOS state (NEVER erased by lowBatteryActive or navigationState)
  activeSosAlertId: string | null;  // populated while server has confirmed an open SOS incident
  lowBatteryActive: boolean;        // orthogonal battery condition flag
  outdatedRouteWarning: boolean;    // orthogonal route-freshness flag (age check offline + version mismatch connected)
  latestKnownServerRouteVersion: number | null;
  position: LatLon;
  headingDegrees: number;
  batteryPct: number;
  isConnected: boolean;
  dutyCycleMode: DutyCycleMode;
  storedRoutes: WaypointRoute[];
  activeRouteId: string | null;
  syncedAtSimMs: number | null;
  offRouteSinceSimMs: number | null;
  sosPressStartedSimMs: number | null;
  sosTriggeredSimMs: number | null;
  nextUplinkDueSimMs: number;
  seq: number;
  offlineQueue: LoRaPayload[];      // persisted & retried until acked (no loss, no dupes)
  hasPilgrimData: boolean;          // cleared ONLY by wipeWatchData()
}
```

---

## Pure Core Functions (Public Contract)

- `tickWatch(state, simNowMs, thresholds): { state: WatchState; guidance: GuidanceCue; outbound: LoRaPayload[]; feedback: string[] }`
  - Evaluates all orthogonal dimensions independently so one condition never erases another:
    - `navigationState`: route deviation (`30 m` for `60 s` triggers `deviated`; `5 s` returns cleanly to `navigating`)
    - `lowBatteryActive`: `batteryPct <= thresholds.lowBatteryPct` (recovers cleanly without altering `sosActive` or `navigationState`)
    - `outdatedRouteWarning`: evaluates **offline age** (`simNowMs - (activeRoute.publishedAtSimMs ?? syncedAtSimMs) > thresholds.outdatedRouteMaxAgeMs`) AND **connected version mismatch** (`latestKnownServerRouteVersion !== null && activeRoute.version < latestKnownServerRouteVersion`)
    - `sosActive`: remains active across battery/deviation/reconnection transitions until cleared by server-generated `sos_closed`
  - Evaluates duty-cycle uplink schedule and offline queue flush when `isConnected === true`.
- `getPrimaryDisplayStatus(state: WatchState): PrimaryDisplayStatus`
  - Deterministic UI badge priority (`sos_active` > `deviated` > `low_battery` > `navigationState`) while all underlying flags remain concurrent and independently visible.
- `startSosPress(state, simNowMs)` / `releaseOrEvaluateSosPress(state, simNowMs, thresholds)`
  - Sets `sosActive = true`, `sosTriggeredSimMs = simNowMs`, and `dutyCycleMode = 'sos'` after holding `>= sosLongPressMs` (default `3000 ms`) with **no extra confirmation step** and **no pilgrim cancel function**; emits immediate `sos_confirmed` vibration + audio cue and enqueues/sends `LoRaPayload(eventType: 'sos')`. Repeat presses while `sosActive === true` emit a follow-up `sos` payload carrying a new `clientEventId` (server appends to the existing active incident per **D-030**).
- `applyCommand(state, command, simNowMs): { state: WatchState; ack: LoRaPayload }`
  - Handles `route_switch`, `duty_cycle`, `ping_status`, `route_sync` (clears `outdatedRouteWarning` by updating `storedRoutes`, `syncedAtSimMs`, and `latestKnownServerRouteVersion`), AND internal `sos_closed` (sets `sosActive = false`, clears `sosTriggeredSimMs`/`activeSosAlertId`, restores `dutyCycleMode` to `command.restoreDutyCycleMode ?? 'normal'`).
  - Always returns a deterministic PII-free `ack: LoRaPayload` (`eventType: 'command_ack'`, `commandId: command.id`, `commandResult: 'applied' | 'rejected'`, including live `batteryPct`, `connectionStatus`, and `routeStatus` for `ping_status`). If offline, `ack` is appended to `offlineQueue` and retried until delivered.
  - Note: No pilgrim-initiated cancel function exists anywhere in `packages/watch-core`.
- `applyServerSyncHints(state, hints: { latestRouteVersion?: number | null }): WatchState`
  - Updates `latestKnownServerRouteVersion` from `UplinkResponse.serverSyncHints` so connected watches detect route version mismatch without relying solely on offline route age.
- `wipeWatchData(state, nextStateEpoch: number): WatchState`
  - Clears `storedRoutes`, `activeRouteId`, `offlineQueue`, `syncedAtSimMs`, `latestKnownServerRouteVersion`, `sosActive = false`, `activeSosAlertId = null`, sets `hasPilgrimData = false`, resets `navigationState = 'idle'`, `dutyCycleMode = 'normal'`, and sets `stateEpoch = nextStateEpoch`. Called **strictly** on Watch Return `Complete Clean & Wipe` or `Simulate Subsequent User Transfer & Wipe` (**never** on same-pilgrim Keep-the-Watch transfer, which continues operating for the same pilgrim with zero hotel access per **D-024**, **D-032**, **D-036**).
- `pointToRouteDistanceMeters(point: LatLon, route: WaypointRoute): number`
  - Local equirectangular projection around Makkah latitude (`~21.4° N`), accurate to sub-metre scale over Holy Sites corridors.
- `SimulationClock`: `{ simNowMs, speedMultiplier: 1 | 10 | 60, isPaused, advanceBy(ms) }`
  - Deterministic virtual clock shared by Virtual Watch UI and Scenario Simulator (**D-034**); read-only for all authenticated roles, mutated strictly by `OPS` and `ADM` via `POST /simulation/clock` (**D-039**).
