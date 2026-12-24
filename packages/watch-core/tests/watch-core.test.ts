import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyServerSyncHints,
  DEFAULT_WATCH_THRESHOLDS,
  getPrimaryDisplayStatus,
  pointToRouteDistanceMeters,
  releaseOrEvaluateSosPress,
  SimulationClock,
  startSosPress,
  tickWatch,
  wipeWatchData,
  type WatchState,
  type WaypointRoute
} from '../src/index.ts';

const baseMs = Date.UTC(2026, 5, 1, 6, 0, 0);
const route: WaypointRoute = {
  id: 'R-1',
  version: 1,
  publishedAtSimMs: baseMs,
  waypoints: [
    { lat: 21.4225, lon: 39.8262 },
    { lat: 21.4240, lon: 39.8262 }
  ]
};

function makeState(overrides: Partial<WatchState> = {}): WatchState {
  return {
    watchId: 'W-0001',
    stateEpoch: 1,
    navigationState: 'navigating',
    sosActive: false,
    activeSosAlertId: null,
    lowBatteryActive: false,
    outdatedRouteWarning: false,
    latestKnownServerRouteVersion: 1,
    position: { lat: 21.4225, lon: 39.8262 },
    headingDegrees: 0,
    batteryPct: 90,
    isConnected: true,
    dutyCycleMode: 'normal',
    storedRoutes: [route],
    activeRouteId: route.id,
    syncedAtSimMs: baseMs,
    offRouteSinceSimMs: null,
    sosPressStartedSimMs: null,
    sosTriggeredSimMs: null,
    nextUplinkDueSimMs: baseMs + 5 * 60_000,
    seq: 0,
    offlineQueue: [],
    hasPilgrimData: true,
    ...overrides
  };
}

describe('packages/watch-core', () => {
  it('filters 30 m off-route for 5 s cleanly and triggers alert at 60 s', () => {
    // ~35 m east of corridor
    const deviatedPos = { lat: 21.4230, lon: 39.82655 };
    expect(pointToRouteDistanceMeters(deviatedPos, route)).toBeGreaterThanOrEqual(30);

    // Move off route for 5 s then return
    let s = makeState({ position: deviatedPos });
    const t0 = tickWatch(s, baseMs + 1000, DEFAULT_WATCH_THRESHOLDS);
    expect(t0.state.navigationState).toBe('deviated_pending');
    expect(t0.outbound.filter((p) => p.eventType === 'off_route')).toHaveLength(0);

    const t5 = tickWatch(t0.state, baseMs + 6000, DEFAULT_WATCH_THRESHOLDS);
    expect(t5.state.navigationState).toBe('deviated_pending');
    expect(t5.outbound.filter((p) => p.eventType === 'off_route')).toHaveLength(0);

    const back = tickWatch({ ...t5.state, position: { lat: 21.4230, lon: 39.8262 } }, baseMs + 7000);
    expect(back.state.navigationState).toBe('navigating');
    expect(back.state.offRouteSinceSimMs).toBeNull();

    // Stay off route for 60 continuous seconds -> triggers off_route alert
    const d0 = tickWatch(makeState({ position: deviatedPos }), baseMs + 10_000);
    const d60 = tickWatch(d0.state, baseMs + 70_000);
    expect(d60.state.navigationState).toBe('deviated');
    expect(d60.outbound.filter((p) => p.eventType === 'off_route')).toHaveLength(1);
  });

  it('triggers SOS on 3 s long press with no cancel and keeps orthogonal low-battery state', () => {
    let s = makeState({ batteryPct: 15 });
    const low = tickWatch(s, baseMs + 1000);
    expect(low.state.lowBatteryActive).toBe(true);
    expect(low.state.navigationState).toBe('navigating');

    // Short press (< 3s) does not trigger SOS
    s = startSosPress(low.state, baseMs + 2000);
    const short = releaseOrEvaluateSosPress(s, baseMs + 4000);
    expect(short.triggered).toBe(false);

    // 3 s long press triggers SOS immediately without erasing lowBatteryActive or navigationState
    s = startSosPress(short.state, baseMs + 5000);
    const long = releaseOrEvaluateSosPress(s, baseMs + 8000);
    expect(long.triggered).toBe(true);
    expect(long.vibrate).toBe(true);
    expect(long.soundCue).toBe('sos_confirmed');
    expect(long.state.sosActive).toBe(true);
    expect(long.state.lowBatteryActive).toBe(true);
    expect(long.state.navigationState).toBe('navigating');
    expect(long.state.dutyCycleMode).toBe('sos');
    expect(getPrimaryDisplayStatus(long.state)).toBe('sos_active');

    // Server-side human closure restores normal duty cycle via internal sos_closed command
    const closed = applyCommand(long.state, {
      id: 'CMD-CLOSE-1',
      type: 'sos_closed',
      restoreDutyCycleMode: 'normal',
      issuedSimMs: baseMs + 20_000
    }, baseMs + 20_000);
    expect(closed.state.sosActive).toBe(false);
    expect(closed.state.dutyCycleMode).toBe('normal');
    expect(closed.ack.eventType).toBe('command_ack');
    expect(closed.ack.commandId).toBe('CMD-CLOSE-1');
  });

  it('queues packets offline and flushes on reconnect with stable clientEventId', () => {
    let s = makeState({ isConnected: false });
    s = startSosPress(s, baseMs + 1000);
    const sos = releaseOrEvaluateSosPress(s, baseMs + 4500);
    expect(sos.outbound).toHaveLength(0);
    expect(sos.state.offlineQueue).toHaveLength(1);
    expect(sos.state.offlineQueue[0].eventType).toBe('sos');

    const flushed = tickWatch({ ...sos.state, isConnected: true }, baseMs + 10_000);
    expect(flushed.state.offlineQueue).toHaveLength(0);
    expect(flushed.outbound[0].clientEventId).toBe(sos.state.offlineQueue[0].clientEventId);
  });

  it('distinguishes offline route age warning from connected version mismatch and clears on route_sync', () => {
    const aged = tickWatch(makeState(), baseMs + 31 * 86_400_000);
    expect(aged.state.outdatedRouteWarning).toBe(true);

    const hinted = applyServerSyncHints(makeState(), { latestRouteVersion: 2 });
    const mismatch = tickWatch(hinted, baseMs + 1000);
    expect(mismatch.state.outdatedRouteWarning).toBe(true);

    const synced = applyCommand(mismatch.state, {
      id: 'CMD-SYNC',
      type: 'route_sync',
      route: { ...route, version: 2, publishedAtSimMs: baseMs + 2000 },
      issuedSimMs: baseMs + 2000
    }, baseMs + 2000);
    expect(synced.state.outdatedRouteWarning).toBe(false);
    expect(synced.ack.commandResult).toBe('applied');
  });

  it('wipes all pilgrim data only in wipeWatchData and bumps stateEpoch', () => {
    const dirty = makeState({ sosActive: true, offlineQueue: [] });
    const wiped = wipeWatchData(dirty, 5);
    expect(wiped.hasPilgrimData).toBe(false);
    expect(wiped.storedRoutes).toHaveLength(0);
    expect(wiped.sosActive).toBe(false);
    expect(wiped.stateEpoch).toBe(5);
  });

  it('advances deterministic SimulationClock accurately', () => {
    const clock = new SimulationClock({ simNowMs: baseMs, speedMultiplier: 60, isPaused: false });
    expect(clock.tickWallElapsed(1000)).toBe(baseMs + 60_000);
    clock.pause();
    expect(clock.tickWallElapsed(10_000)).toBe(baseMs + 60_000);
    expect(clock.advanceBy(5000)).toBe(baseMs + 65_000);
  });
});
