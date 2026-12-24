import { bearingDegrees, haversineMeters, pointToRouteDistanceMeters } from './geometry.ts';
import {
  DEFAULT_WATCH_THRESHOLDS,
  type DutyCycleMode,
  type GuidanceCue,
  type GuidanceDirection,
  type LoRaPayload,
  type PrimaryDisplayStatus,
  type WatchCommand,
  type WatchState,
  type WatchThresholds,
  type WaypointRoute
} from './types.ts';

function nextSeq(state: WatchState): number {
  return state.seq + 1;
}

function makeClientEventId(watchId: string, seq: number, eventType: LoRaPayload['eventType'], simNowMs: number): string {
  return `${watchId}-${seq}-${eventType}-${simNowMs}`;
}

function dutyIntervalMs(mode: DutyCycleMode, thresholds: WatchThresholds): number {
  if (mode === 'sos') return thresholds.dutyCycleSosMs;
  if (mode === 'standby') return thresholds.dutyCycleStandbyMs;
  return thresholds.dutyCycleNormalMs;
}

function computeRouteStatus(
  activeRoute: WaypointRoute | null,
  outdatedRouteWarning: boolean,
  navState: WatchState['navigationState']
): LoRaPayload['routeStatus'] {
  if (!activeRoute) return 'no_route';
  if (navState === 'deviated') return 'off_route';
  if (outdatedRouteWarning) return 'outdated';
  return 'on_route';
}

function computeDirection(headingDeg: number, targetBearingDeg: number): GuidanceDirection {
  const diff = (((targetBearingDeg - headingDeg) + 540) % 360) - 180;
  if (Math.abs(diff) <= 30) return 'forward';
  if (Math.abs(diff) >= 150) return 'turn_around';
  return diff > 0 ? 'right' : 'left';
}

export function getPrimaryDisplayStatus(state: WatchState): PrimaryDisplayStatus {
  if (state.sosActive) return 'sos_active';
  if (state.navigationState === 'deviated') return 'deviated';
  if (state.lowBatteryActive) return 'low_battery';
  if (state.navigationState === 'deviated_pending') return 'navigating';
  return state.navigationState;
}

function getActiveRoute(state: WatchState): WaypointRoute | null {
  if (!state.activeRouteId) return null;
  return state.storedRoutes.find((r) => r.id === state.activeRouteId) ?? null;
}

function enqueueOrEmit(
  state: WatchState,
  payload: LoRaPayload,
  outbound: LoRaPayload[]
): WatchState {
  if (state.isConnected) {
    outbound.push(payload);
    return state;
  }
  return {
    ...state,
    offlineQueue: [...state.offlineQueue, payload]
  };
}

export function tickWatch(
  inputState: WatchState,
  simNowMs: number,
  thresholds: WatchThresholds = DEFAULT_WATCH_THRESHOLDS
): { state: WatchState; guidance: GuidanceCue; outbound: LoRaPayload[]; feedback: string[] } {
  let state: WatchState = { ...inputState };
  const outbound: LoRaPayload[] = [];
  const feedback: string[] = [];

  // 1. Flush offline queue when connected (zero loss, stable clientEventId for server dedupe)
  if (state.isConnected && state.offlineQueue.length > 0) {
    outbound.push(...state.offlineQueue);
    state.offlineQueue = [];
    feedback.push('queue_flushed');
  }

  // 2. Orthogonal low-battery evaluation (NEVER overwrites sosActive or navigationState)
  const wasLowBattery = state.lowBatteryActive;
  state.lowBatteryActive = state.batteryPct <= thresholds.lowBatteryPct;
  if (!wasLowBattery && state.lowBatteryActive) {
    const seq = nextSeq(state);
    state.seq = seq;
    const activeRoute = getActiveRoute(state);
    const payload: LoRaPayload = {
      watchId: state.watchId,
      clientEventId: makeClientEventId(state.watchId, seq, 'battery_low', simNowMs),
      seq,
      stateEpoch: state.stateEpoch,
      simTimestampMs: simNowMs,
      lat: state.position.lat,
      lon: state.position.lon,
      batteryPct: state.batteryPct,
      connectionStatus: state.isConnected ? 'connected' : 'offline',
      routeStatus: computeRouteStatus(activeRoute, state.outdatedRouteWarning, state.navigationState),
      eventType: 'battery_low'
    };
    state = enqueueOrEmit(state, payload, outbound);
    feedback.push('low_battery');
  }

  // 3. Orthogonal outdated-route check: offline age AND connected server version mismatch
  const activeRoute = getActiveRoute(state);
  let outdated = false;
  if (activeRoute) {
    const ageAnchor = Math.min(activeRoute.publishedAtSimMs, state.syncedAtSimMs ?? activeRoute.publishedAtSimMs);
    const ageExceeded = simNowMs - ageAnchor > thresholds.outdatedRouteMaxAgeMs;
    const versionMismatch =
      state.latestKnownServerRouteVersion !== null && activeRoute.version < state.latestKnownServerRouteVersion;
    outdated = ageExceeded || versionMismatch;
  }
  const wasOutdated = state.outdatedRouteWarning;
  state.outdatedRouteWarning = outdated;
  if (!wasOutdated && outdated && activeRoute) {
    const seq = nextSeq(state);
    state.seq = seq;
    const payload: LoRaPayload = {
      watchId: state.watchId,
      clientEventId: makeClientEventId(state.watchId, seq, 'route_outdated', simNowMs),
      seq,
      stateEpoch: state.stateEpoch,
      simTimestampMs: simNowMs,
      lat: state.position.lat,
      lon: state.position.lon,
      batteryPct: state.batteryPct,
      connectionStatus: state.isConnected ? 'connected' : 'offline',
      routeStatus: 'outdated',
      eventType: 'route_outdated'
    };
    state = enqueueOrEmit(state, payload, outbound);
    feedback.push('outdated_route');
  }

  // 4. Orthogonal navigation & 30 m / 60 s vs. 5 s off-route confirmation filter
  let distanceFromRouteMeters = 0;
  let distanceToNextMeters = 0;
  let targetBearingDeg = state.headingDegrees;
  let direction: GuidanceDirection = 'no_route';
  let soundCue: GuidanceCue['soundCue'] = 'none';
  let vibrate = false;

  if (activeRoute && activeRoute.waypoints.length > 0) {
    distanceFromRouteMeters = pointToRouteDistanceMeters(state.position, activeRoute);
    const target = activeRoute.waypoints[activeRoute.waypoints.length - 1];
    distanceToNextMeters = haversineMeters(state.position, target);
    targetBearingDeg = bearingDegrees(state.position, target);

    if (distanceToNextMeters <= 15) {
      direction = 'arrived';
      soundCue = 'arrived';
      vibrate = true;
      state.navigationState = 'navigating';
      state.offRouteSinceSimMs = null;
    } else {
      direction = computeDirection(state.headingDegrees, targetBearingDeg);
      if (direction === 'left' || direction === 'right' || direction === 'turn_around') {
        soundCue = 'turn';
      }
      if (distanceFromRouteMeters >= thresholds.offRouteDistanceMeters) {
        if (state.offRouteSinceSimMs === null) {
          state.offRouteSinceSimMs = simNowMs;
          state.navigationState = 'deviated_pending';
        } else if (simNowMs - state.offRouteSinceSimMs >= thresholds.offRouteConfirmMs) {
          const alreadyDeviated = state.navigationState === 'deviated';
          state.navigationState = 'deviated';
          soundCue = 'off_route';
          vibrate = true;
          if (!alreadyDeviated) {
            const seq = nextSeq(state);
            state.seq = seq;
            const payload: LoRaPayload = {
              watchId: state.watchId,
              clientEventId: makeClientEventId(state.watchId, seq, 'off_route', simNowMs),
              seq,
              stateEpoch: state.stateEpoch,
              simTimestampMs: simNowMs,
              lat: state.position.lat,
              lon: state.position.lon,
              batteryPct: state.batteryPct,
              connectionStatus: state.isConnected ? 'connected' : 'offline',
              routeStatus: 'off_route',
              eventType: 'off_route'
            };
            state = enqueueOrEmit(state, payload, outbound);
            feedback.push('off_route_alert');
          }
        }
      } else {
        state.offRouteSinceSimMs = null;
        state.navigationState = 'navigating';
      }
    }
  } else {
    state.offRouteSinceSimMs = null;
    if (state.navigationState !== 'sleep') {
      state.navigationState = 'idle';
    }
  }

  if (state.outdatedRouteWarning && soundCue === 'none') {
    soundCue = 'outdated_route';
  }

  // 5. Scheduled duty-cycle telemetry uplink
  if (simNowMs >= state.nextUplinkDueSimMs) {
    const seq = nextSeq(state);
    state.seq = seq;
    const payload: LoRaPayload = {
      watchId: state.watchId,
      clientEventId: makeClientEventId(state.watchId, seq, 'location', simNowMs),
      seq,
      stateEpoch: state.stateEpoch,
      simTimestampMs: simNowMs,
      lat: state.position.lat,
      lon: state.position.lon,
      batteryPct: state.batteryPct,
      connectionStatus: state.isConnected ? 'connected' : state.dutyCycleMode === 'standby' ? 'standby' : 'offline',
      routeStatus: computeRouteStatus(activeRoute, state.outdatedRouteWarning, state.navigationState),
      eventType: 'location'
    };
    state = enqueueOrEmit(state, payload, outbound);
    state.nextUplinkDueSimMs = simNowMs + dutyIntervalMs(state.dutyCycleMode, thresholds);
  }

  const symbolCode = state.sosActive
    ? 'SOS'
    : state.navigationState === 'deviated'
      ? 'OFF_ROUTE'
      : state.outdatedRouteWarning
        ? 'OUTDATED'
        : direction.toUpperCase();

  return {
    state,
    guidance: {
      direction,
      distanceToNextMeters,
      bearingDegrees: targetBearingDeg,
      distanceFromRouteMeters,
      vibrate,
      soundCue,
      outdatedRouteWarning: state.outdatedRouteWarning,
      symbolCode
    },
    outbound,
    feedback
  };
}

export function startSosPress(state: WatchState, simNowMs: number): WatchState {
  return {
    ...state,
    sosPressStartedSimMs: simNowMs
  };
}

/**
 * Long-press-only SOS trigger with ZERO extra confirmation step and ZERO pilgrim cancel (D-009, D-030).
 * Repeat presses while sosActive === true emit a follow-up SOS payload with a new clientEventId.
 */
export function releaseOrEvaluateSosPress(
  inputState: WatchState,
  simNowMs: number,
  thresholds: WatchThresholds = DEFAULT_WATCH_THRESHOLDS
): {
  state: WatchState;
  triggered: boolean;
  outbound: LoRaPayload[];
  vibrate: boolean;
  soundCue: GuidanceCue['soundCue'];
} {
  if (inputState.sosPressStartedSimMs === null) {
    return { state: inputState, triggered: false, outbound: [], vibrate: false, soundCue: 'none' };
  }
  const heldMs = simNowMs - inputState.sosPressStartedSimMs;
  if (heldMs < thresholds.sosLongPressMs) {
    return {
      state: { ...inputState, sosPressStartedSimMs: null },
      triggered: false,
      outbound: [],
      vibrate: false,
      soundCue: 'none'
    };
  }

  const seq = nextSeq(inputState);
  let state: WatchState = {
    ...inputState,
    seq,
    sosActive: true,
    sosPressStartedSimMs: null,
    sosTriggeredSimMs: inputState.sosTriggeredSimMs ?? simNowMs,
    dutyCycleMode: 'sos',
    nextUplinkDueSimMs: simNowMs + thresholds.dutyCycleSosMs
  };

  const activeRoute = getActiveRoute(state);
  const payload: LoRaPayload = {
    watchId: state.watchId,
    clientEventId: makeClientEventId(state.watchId, seq, 'sos', simNowMs),
    seq,
    stateEpoch: state.stateEpoch,
    simTimestampMs: simNowMs,
    lat: state.position.lat,
    lon: state.position.lon,
    batteryPct: state.batteryPct,
    connectionStatus: state.isConnected ? 'connected' : 'offline',
    routeStatus: computeRouteStatus(activeRoute, state.outdatedRouteWarning, state.navigationState),
    eventType: 'sos'
  };

  const outbound: LoRaPayload[] = [];
  state = enqueueOrEmit(state, payload, outbound);
  return {
    state,
    triggered: true,
    outbound,
    vibrate: true,
    soundCue: 'sos_confirmed'
  };
}

export function applyServerSyncHints(
  state: WatchState,
  hints: { latestRouteVersion?: number | null } | undefined
): WatchState {
  if (!hints || hints.latestRouteVersion === undefined) return state;
  return {
    ...state,
    latestKnownServerRouteVersion: hints.latestRouteVersion
  };
}

export function applyCommand(
  inputState: WatchState,
  command: WatchCommand,
  simNowMs: number,
  thresholds: WatchThresholds = DEFAULT_WATCH_THRESHOLDS
): { state: WatchState; ack: LoRaPayload } {
  let state: WatchState = { ...inputState };
  let commandResult: 'applied' | 'rejected' = 'applied';

  switch (command.type) {
    case 'route_switch': {
      if (command.targetRouteId && state.storedRoutes.some((r) => r.id === command.targetRouteId)) {
        state.activeRouteId = command.targetRouteId;
        state.offRouteSinceSimMs = null;
        state.navigationState = 'navigating';
      } else {
        commandResult = 'rejected';
      }
      break;
    }
    case 'duty_cycle': {
      if (command.dutyCycleMode) {
        state.dutyCycleMode = command.dutyCycleMode;
        state.nextUplinkDueSimMs = simNowMs + dutyIntervalMs(command.dutyCycleMode, thresholds);
      } else {
        commandResult = 'rejected';
      }
      break;
    }
    case 'ping_status': {
      // No state mutation required; ack carries live battery/connection/routeStatus
      break;
    }
    case 'route_sync': {
      if (command.route) {
        const others = state.storedRoutes.filter((r) => r.id !== command.route!.id);
        state.storedRoutes = [...others, command.route];
        state.activeRouteId = command.route.id;
        state.syncedAtSimMs = simNowMs;
        state.outdatedRouteWarning = false;
        state.latestKnownServerRouteVersion = command.route.version;
        state.offRouteSinceSimMs = null;
        state.navigationState = 'navigating';
        state.hasPilgrimData = true;
      } else {
        commandResult = 'rejected';
      }
      break;
    }
    case 'sos_closed': {
      // Internal server-generated notification strictly after authorized human SOS closure
      state.sosActive = false;
      state.activeSosAlertId = null;
      state.sosTriggeredSimMs = null;
      state.dutyCycleMode = command.restoreDutyCycleMode ?? 'normal';
      state.nextUplinkDueSimMs = simNowMs + dutyIntervalMs(state.dutyCycleMode, thresholds);
      break;
    }
  }

  const seq = nextSeq(state);
  state.seq = seq;
  const activeRoute = getActiveRoute(state);
  const ack: LoRaPayload = {
    watchId: state.watchId,
    clientEventId: makeClientEventId(state.watchId, seq, 'command_ack', simNowMs),
    seq,
    stateEpoch: state.stateEpoch,
    simTimestampMs: simNowMs,
    lat: state.position.lat,
    lon: state.position.lon,
    batteryPct: state.batteryPct,
    connectionStatus: state.isConnected ? 'connected' : 'offline',
    routeStatus: computeRouteStatus(activeRoute, state.outdatedRouteWarning, state.navigationState),
    eventType: 'command_ack',
    commandId: command.id,
    commandResult
  };

  if (!state.isConnected) {
    state.offlineQueue = [...state.offlineQueue, ack];
  }

  return { state, ack };
}

/**
 * Called STRICTLY on Watch Return Complete Clean & Wipe or Simulate Subsequent User Transfer & Wipe.
 * NEVER called on same-pilgrim Keep-the-Watch transfer (D-024, D-032, D-036).
 */
export function wipeWatchData(state: WatchState, nextStateEpoch: number): WatchState {
  return {
    ...state,
    stateEpoch: nextStateEpoch,
    navigationState: 'idle',
    sosActive: false,
    activeSosAlertId: null,
    outdatedRouteWarning: false,
    latestKnownServerRouteVersion: null,
    dutyCycleMode: 'normal',
    storedRoutes: [],
    activeRouteId: null,
    syncedAtSimMs: null,
    offRouteSinceSimMs: null,
    sosPressStartedSimMs: null,
    sosTriggeredSimMs: null,
    offlineQueue: [],
    hasPilgrimData: false
  };
}

import type {
  DualModeMapRuntime,
  DualModeMapState
} from './ritual-types.ts';

/**
 * Feature 002 extended secure watch wipe (D-050).
 * Clears Feature 001 personal/route data PLUS journeyPlan, ritualState,
 * assistantHistory, fieldIoTQueue, and resets dualModeMapActive to 'primary'.
 * NEVER called on same-pilgrim Keep-the-Watch transfer (D-036, D-050).
 */
export function wipeWatchDataV2(state: WatchState, nextStateEpoch: number): WatchState {
  return {
    ...wipeWatchData(state, nextStateEpoch),
    journeyPlan: null,
    ritualState: null,
    assistantHistory: [],
    fieldIoTQueue: [],
    dualModeMapActive: 'primary'
  };
}

export const DEFAULT_DUAL_MODE_MAP_IDLE_MS = 60_000;

/**
 * Creates the default simple primary watch display runtime state (FR-015, FR-017).
 * Distinct from pilgrim visual accessibility preference (`pref_default_visual_mode`).
 */
export function createInitialDualModeMapRuntime(
  idleTimeoutMs: number = DEFAULT_DUAL_MODE_MAP_IDLE_MS
): DualModeMapRuntime {
  return {
    mode: 'primary',
    openedAtSimMs: null,
    lastInteractionSimMs: null,
    idleTimeoutMs,
    continuousMapPositioningActive: false
  };
}

export function openOnDemandMap(runtime: Readonly<DualModeMapRuntime>, simNowMs: number): DualModeMapRuntime {
  return {
    ...runtime,
    mode: 'on_demand_map',
    openedAtSimMs: simNowMs,
    lastInteractionSimMs: simNowMs,
    continuousMapPositioningActive: true
  };
}

export function recordMapInteraction(runtime: Readonly<DualModeMapRuntime>, simNowMs: number): DualModeMapRuntime {
  if (runtime.mode !== 'on_demand_map') return { ...runtime };
  return {
    ...runtime,
    lastInteractionSimMs: simNowMs
  };
}

export function closeOnDemandMap(runtime: Readonly<DualModeMapRuntime>): DualModeMapRuntime {
  return {
    ...runtime,
    mode: 'primary',
    openedAtSimMs: null,
    lastInteractionSimMs: null,
    continuousMapPositioningActive: false
  };
}

export function evaluateDualModeMapIdle(
  runtime: Readonly<DualModeMapRuntime>,
  simNowMs: number
): DualModeMapRuntime {
  if (runtime.mode !== 'on_demand_map' || runtime.lastInteractionSimMs === null) {
    return { ...runtime };
  }
  if (simNowMs - runtime.lastInteractionSimMs >= runtime.idleTimeoutMs) {
    return closeOnDemandMap(runtime);
  }
  return { ...runtime };
}

export function setWatchDualModeMap(state: WatchState, mode: DualModeMapState): WatchState {
  return {
    ...state,
    dualModeMapActive: mode
  };
}
