import { describe, expect, it } from 'vitest';
import {
  closeOnDemandMap,
  createInitialDualModeMapRuntime,
  DEFAULT_DUAL_MODE_MAP_IDLE_MS,
  DEFAULT_WATCH_THRESHOLDS,
  evaluateDualModeMapIdle,
  openOnDemandMap,
  recordMapInteraction,
  setWatchDualModeMap,
  wipeWatchDataV2,
  type WatchState
} from '../src/index.ts';

function makeBaseWatch(): WatchState {
  return {
    watchId: 'W-MAP-1',
    stateEpoch: 1,
    navigationState: 'navigating',
    sosActive: false,
    activeSosAlertId: null,
    lowBatteryActive: false,
    outdatedRouteWarning: false,
    latestKnownServerRouteVersion: 1,
    position: { lat: 21.4225, lon: 39.8262 },
    headingDegrees: 0,
    batteryPct: 80,
    isConnected: false,
    dutyCycleMode: 'normal',
    storedRoutes: [],
    activeRouteId: null,
    syncedAtSimMs: 1000,
    offRouteSinceSimMs: null,
    sosPressStartedSimMs: null,
    sosTriggeredSimMs: null,
    nextUplinkDueSimMs: 1000 + DEFAULT_WATCH_THRESHOLDS.dutyCycleNormalMs,
    seq: 1,
    offlineQueue: [],
    hasPilgrimData: true,
    journeyPlan: {
      journeyId: 'J-MAP-1',
      templateId: 'TPL-UMRAH-DRAFT',
      pathwayType: 'umrah',
      packageId: 'PKG-HAJJ-UMRAH-V1-DRAFT',
      contentVersion: '1.0.0-draft-synthetic',
      approvalStatus: 'draft_synthetic',
      prefLocale: 'ar',
      prefVolumePct: 80,
      prefDefaultVisualMode: 'high_contrast'
    },
    dualModeMapActive: 'primary'
  };
}

describe('Feature 002 US3 — Dual-Mode Offline Watch Map (T025, T027, FR-015–FR-017)', () => {
  it('defaults to simple primary mode with continuous map positioning paused', () => {
    const rt = createInitialDualModeMapRuntime();
    expect(rt.mode).toBe('primary');
    expect(rt.openedAtSimMs).toBeNull();
    expect(rt.lastInteractionSimMs).toBeNull();
    expect(rt.idleTimeoutMs).toBe(DEFAULT_DUAL_MODE_MAP_IDLE_MS);
    expect(rt.continuousMapPositioningActive).toBe(false);
  });

  it('activates on-demand map, extends idle timer on interaction, and auto-deactivates when idle', () => {
    const t0 = 100_000;
    const opened = openOnDemandMap(createInitialDualModeMapRuntime(), t0);
    expect(opened.mode).toBe('on_demand_map');
    expect(opened.continuousMapPositioningActive).toBe(true);
    expect(opened.openedAtSimMs).toBe(t0);
    expect(opened.lastInteractionSimMs).toBe(t0);

    // Still open before idle timeout
    const beforeIdle = evaluateDualModeMapIdle(opened, t0 + DEFAULT_DUAL_MODE_MAP_IDLE_MS - 1);
    expect(beforeIdle.mode).toBe('on_demand_map');
    expect(beforeIdle.continuousMapPositioningActive).toBe(true);

    // Interaction refreshes timer
    const interactedAt = t0 + 30_000;
    const refreshed = recordMapInteraction(beforeIdle, interactedAt);
    expect(refreshed.lastInteractionSimMs).toBe(interactedAt);
    const afterOriginalTimeout = evaluateDualModeMapIdle(refreshed, t0 + DEFAULT_DUAL_MODE_MAP_IDLE_MS + 1000);
    expect(afterOriginalTimeout.mode).toBe('on_demand_map');

    // Auto-deactivates at >= idleTimeoutMs since last interaction
    const expired = evaluateDualModeMapIdle(refreshed, interactedAt + DEFAULT_DUAL_MODE_MAP_IDLE_MS);
    expect(expired.mode).toBe('primary');
    expect(expired.continuousMapPositioningActive).toBe(false);
    expect(expired.openedAtSimMs).toBeNull();
    expect(expired.lastInteractionSimMs).toBeNull();
  });

  it('deactivates immediately on explicit close and stays distinct from visual accessibility preference', () => {
    const opened = openOnDemandMap(createInitialDualModeMapRuntime(), 50_000);
    const closed = closeOnDemandMap(opened);
    expect(closed.mode).toBe('primary');
    expect(closed.continuousMapPositioningActive).toBe(false);

    // Changing runtime map mode does NOT alter pilgrim_journeys.pref_default_visual_mode
    const watch = makeBaseWatch();
    const withMap = setWatchDualModeMap(watch, 'on_demand_map');
    expect(withMap.dualModeMapActive).toBe('on_demand_map');
    expect(withMap.journeyPlan?.prefDefaultVisualMode).toBe('high_contrast');

    const wiped = wipeWatchDataV2(withMap, 2);
    expect(wiped.dualModeMapActive).toBe('primary');
    expect(wiped.journeyPlan).toBeNull();
    expect(wiped.hasPilgrimData).toBe(false);
  });
});
