import { DEFAULT_WATCH_THRESHOLDS, type WatchState, type WaypointRoute } from './types.ts';
import { releaseOrEvaluateSosPress, startSosPress, tickWatch } from './state-machine.ts';
import type { LoRaPayload } from './types.ts';

export interface ScenarioRunResult {
  pilgrimCount: number;
  emittedPackets: LoRaPayload[];
  sosCount: number;
  offRouteCount: number;
  duplicateRetryCount: number;
  elapsedTickMs: number;
}

export function buildFiftyPilgrimScenario(baseSimMs: number): ScenarioRunResult {
  const startWall = performance.now();
  const emittedPackets: LoRaPayload[] = [];
  let sosCount = 0;
  let offRouteCount = 0;
  let duplicateRetryCount = 0;

  for (let i = 1; i <= 50; i++) {
    const watchId = `W-${String(i).padStart(4, '0')}`;
    const route: WaypointRoute = {
      id: `R-SCEN-${((i - 1) % 4) + 1}`,
      version: 1,
      publishedAtSimMs: baseSimMs,
      waypoints: [
        { lat: 21.4225, lon: 39.8262 },
        { lat: 21.4240, lon: 39.8262 }
      ]
    };

    let state: WatchState = {
      watchId,
      stateEpoch: 1,
      navigationState: 'navigating',
      sosActive: false,
      activeSosAlertId: null,
      lowBatteryActive: false,
      outdatedRouteWarning: false,
      latestKnownServerRouteVersion: 1,
      position: { lat: 21.4225, lon: 39.8262 },
      headingDegrees: 0,
      batteryPct: i % 10 === 0 ? 18 : 90,
      isConnected: i % 5 !== 0, // Every 5th pilgrim starts offline
      dutyCycleMode: 'normal',
      storedRoutes: [route],
      activeRouteId: route.id,
      syncedAtSimMs: baseSimMs,
      offRouteSinceSimMs: null,
      sosPressStartedSimMs: null,
      sosTriggeredSimMs: null,
      nextUplinkDueSimMs: baseSimMs,
      seq: 0,
      offlineQueue: [],
      hasPilgrimData: true
    };

    // Initial tick
    let tick = tickWatch(state, baseSimMs, DEFAULT_WATCH_THRESHOLDS);
    state = tick.state;
    emittedPackets.push(...tick.outbound);

    // Every 4th pilgrim deviates ~35m east (off route) for 65s
    if (i % 4 === 0) {
      state = { ...state, position: { lat: 21.4230, lon: 39.8266 } };
      tick = tickWatch(state, baseSimMs + 1000, DEFAULT_WATCH_THRESHOLDS);
      state = tick.state;
      emittedPackets.push(...tick.outbound);

      tick = tickWatch(state, baseSimMs + 66_000, DEFAULT_WATCH_THRESHOLDS);
      state = tick.state;
      emittedPackets.push(...tick.outbound);
      if (state.navigationState === 'deviated') offRouteCount++;
    }

    // Every 10th pilgrim triggers a 3s long-press SOS
    if (i % 10 === 0) {
      state = startSosPress(state, baseSimMs + 70_000);
      const sos = releaseOrEvaluateSosPress(state, baseSimMs + 73_500, DEFAULT_WATCH_THRESHOLDS);
      state = sos.state;
      emittedPackets.push(...sos.outbound);
      if (sos.triggered) sosCount++;
    }

    // Reconnect offline watches and flush queue
    if (!state.isConnected) {
      state = { ...state, isConnected: true };
      tick = tickWatch(state, baseSimMs + 90_000, DEFAULT_WATCH_THRESHOLDS);
      state = tick.state;
      emittedPackets.push(...tick.outbound);
      // Simulate duplicate retry of last packet for offline-recovery dedupe verification
      if (tick.outbound.length > 0) {
        emittedPackets.push({ ...tick.outbound[0] });
        duplicateRetryCount++;
      }
    }
  }

  return {
    pilgrimCount: 50,
    emittedPackets,
    sosCount,
    offRouteCount,
    duplicateRetryCount,
    elapsedTickMs: performance.now() - startWall
  };
}
