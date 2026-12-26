import { describe, expect, it } from 'vitest';
import {
  decideNextInstruction,
  pointToRouteDistanceMeters,
  precomputeRouteTurnPoints,
  createInitialRitualState,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  type WaypointRoute
} from '../src/index.ts';

const SAMPLE_ROUTE: WaypointRoute = {
  id: 'R-TEST-1',
  version: 1,
  publishedAtSimMs: 1_000_000,
  waypoints: [
    { lat: 21.4225, lon: 39.8262, labelEn: 'Start', labelAr: 'البداية' },
    { lat: 21.4235, lon: 39.8262, labelEn: 'Corner', labelAr: 'منعطف' },
    { lat: 21.4235, lon: 39.8275, labelEn: 'End', labelAr: 'النهاية' }
  ]
};

describe('Decision Engine (watch-core)', () => {
  it('never reports poor accuracy for a good-accuracy fix on or near the route (distance = 2 m, accuracy = ±3 m)', () => {
    const now = 100_000;
    const out = decideNextInstruction({
      position: { lat: 21.42252, lon: 39.8262, accuracyMeters: 3, recordedAtMs: now - 1_000 },
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: precomputeRouteTurnPoints(SAMPLE_ROUTE),
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 85,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(out.warningKind).toBe('none');
    expect(out.warningAr).toBeNull();
    expect(out.navigationMode).toBe('route');
    expect(out.countdownSeconds).toBeNull();
    expect(out.recommendedSamplingMs).toBe(10_000);
  });

  it('triggers off-route warning strictly when (distance - accuracy) > 30 m for >= 60 s', () => {
    const now = 100_000;
    // ~45 m east of waypoint 0
    const offPos = { lat: 21.4225, lon: 39.82664, accuracyMeters: 3, recordedAtMs: now - 1_000 };

    const brief = decideNextInstruction({
      position: offPos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 5_000,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(brief.warningKind).toBe('none');

    const sustained = decideNextInstruction({
      position: offPos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 60_000,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(sustained.warningKind).toBe('off_route');
    expect(sustained.warningAr).toContain('انحراف عن المسار');
  });

  it('suppresses false off-route and shows "الموقع غير دقيق الآن" when accuracy is poor (±40 m)', () => {
    const now = 100_000;
    const out = decideNextInstruction({
      position: { lat: 21.4225, lon: 39.82654, accuracyMeters: 40, recordedAtMs: now - 1_000 },
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 120_000,
      batteryPct: 90,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(out.warningKind).toBe('poor_accuracy');
    expect(out.warningAr).toBe('الموقع غير دقيق الآن');
  });

  it('switches to straight-line direction mode when > 150 m from route or when no route exists', () => {
    const now = 100_000;
    // ~300 m east of sample route
    const farPos = { lat: 21.4225, lon: 39.8292, accuracyMeters: 5, recordedAtMs: now - 1_000 };
    const out = decideNextInstruction({
      position: farPos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: { lat: 21.4225, lon: 39.8282, labelAr: 'نقطة التجمع' },
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 70,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(out.navigationMode).toBe('straight_line_direction');
    expect(out.directionLabelAr).toContain('نقطة التجمع');
    expect(out.directionLabelAr).toContain('وليس مسار مشي');
    expect(out.directionBearingDeg).not.toBeNull();
  });

  it('precomputes turn points deterministically from approved route', () => {
    const turns = precomputeRouteTurnPoints(SAMPLE_ROUTE);
    expect(turns).toHaveLength(1);
    expect(turns[0].direction).toBe('right');
    expect(turns[0].index).toBe(1);
    expect(turns[0].distanceFromStartMeters).toBeGreaterThan(80);
  });

  it('shows countdown only when staff entered activity times and flags missing day script', () => {
    const now = 100_000;
    const withTime = decideNextInstruction({
      position: null,
      nowMs: now,
      route: null,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [{ labelAr: 'التجمع', labelEn: 'Assembly', startsAtMs: now + 90_000 }],
      offRouteDurationMs: 0,
      batteryPct: null,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: null
    });
    expect(withTime.countdownSeconds).toBe(90);

    const missing = decideNextInstruction({
      position: null,
      nowMs: now,
      route: null,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: true,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: null,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: null
    });
    expect(missing.warningKind).toBe('missing_day_script');
    expect(missing.countdownSeconds).toBeNull();
  });

  it('warns once at <= 20% battery, reduces sampling to 60 s (unless SOS), and never mutates ritual state', () => {
    const now = 100_000;
    const state = createInitialRitualState('J-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const snapshot = JSON.stringify(state);

    const low = decideNextInstruction({
      position: null,
      nowMs: now,
      route: null,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: state,
      ritualPackage: DRAFT_HAJJ_UMRAH_PACKAGE,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 20,
      lowBatteryAlreadyWarned: false,
      sosActive: false,
      lastSyncMs: now
    });
    expect(low.warningKind).toBe('low_battery');
    expect(low.triggerLowBatteryWarningOnce).toBe(true);
    expect(low.recommendedSamplingMs).toBe(60_000);
    expect(JSON.stringify(state)).toBe(snapshot);

    const lowWithSos = decideNextInstruction({
      position: null,
      nowMs: now,
      route: null,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: state,
      ritualPackage: DRAFT_HAJJ_UMRAH_PACKAGE,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 15,
      lowBatteryAlreadyWarned: true,
      sosActive: true,
      lastSyncMs: now
    });
    expect(lowWithSos.triggerLowBatteryWarningOnce).toBe(false);
    expect(lowWithSos.recommendedSamplingMs).toBe(10_000);
  });

  it.each([
    { label: '59,999 ms off-route stays none', durationMs: 59_999, expected: 'none' },
    { label: '60,000 ms off-route triggers off_route', durationMs: 60_000, expected: 'off_route' }
  ])('enforces exact off-route duration boundary: $label', ({ durationMs, expected }) => {
    const now = 100_000;
    const offPos = { lat: 21.4225, lon: 39.82664, accuracyMeters: 3, recordedAtMs: now - 1_000 };
    const out = decideNextInstruction({
      position: offPos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: durationMs,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(out.warningKind).toBe(expected);
  });

  it.each([
    { label: '30,000 ms age is fresh', ageMs: 30_000, expectedWarning: 'none', expectedMode: 'route' },
    { label: '30,001 ms age is stale', ageMs: 30_001, expectedWarning: 'stale_position', expectedMode: 'none' }
  ])('enforces exact 30 s stale-position boundary: $label', ({ ageMs, expectedWarning, expectedMode }) => {
    const now = 100_000;
    const out = decideNextInstruction({
      position: { lat: 21.4225, lon: 39.8262, accuracyMeters: 3, recordedAtMs: now - ageMs },
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(out.warningKind).toBe(expectedWarning);
    expect(out.navigationMode).toBe(expectedMode);
  });

  it('uses straight-line direction to assemblyPoint when no route is assigned and respects <= 150 m vs > 150 m', () => {
    const now = 100_000;
    // No route assigned, assemblyPoint present -> straight_line_direction
    const noRoute = decideNextInstruction({
      position: { lat: 21.4225, lon: 39.8262, accuracyMeters: 3, recordedAtMs: now - 1_000 },
      nowMs: now,
      route: null,
      turnPoints: [],
      assemblyPoint: { lat: 21.4225, lon: 39.8272, labelAr: 'نقطة التجمع' },
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(noRoute.navigationMode).toBe('straight_line_direction');
    expect(noRoute.directionLabelAr).toContain('وليس مسار مشي');

    // North of segment (21.4235, 39.8262..39.8275) by ~140 m -> stays in route mode
    const within150Pos = { lat: 21.42475, lon: 39.8268, accuracyMeters: 3, recordedAtMs: now - 1_000 };
    expect(pointToRouteDistanceMeters(within150Pos, SAMPLE_ROUTE)).toBeLessThanOrEqual(150);
    const within150 = decideNextInstruction({
      position: within150Pos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(within150.navigationMode).toBe('route');

    // North of segment by ~165 m -> switches to straight_line_direction
    const over150Pos = { lat: 21.425, lon: 39.8268, accuracyMeters: 3, recordedAtMs: now - 1_000 };
    expect(pointToRouteDistanceMeters(over150Pos, SAMPLE_ROUTE)).toBeGreaterThan(150);
    const over150 = decideNextInstruction({
      position: over150Pos,
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 0,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(over150.navigationMode).toBe('straight_line_direction');
  });

  it('distinguishes effective deviation <= 30 m vs > 30 m boundary for (distance - accuracy) > 30', () => {
    const now = 100_000;
    const pos = { lat: 21.4225, lon: 39.82586 };
    const dist = pointToRouteDistanceMeters(pos, SAMPLE_ROUTE);

    // accuracy = dist - 30 -> effective deviation === 30 m (NOT > 30 -> poor_accuracy)
    const boundary30 = decideNextInstruction({
      position: { ...pos, accuracyMeters: dist - 30, recordedAtMs: now - 1_000 },
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 65_000,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(boundary30.warningKind).toBe('poor_accuracy');

    // accuracy = dist - 31 -> effective deviation === 31 m (> 30 -> off_route)
    const over30 = decideNextInstruction({
      position: { ...pos, accuracyMeters: dist - 31, recordedAtMs: now - 1_000 },
      nowMs: now,
      route: SAMPLE_ROUTE,
      turnPoints: [],
      assemblyPoint: null,
      ritualState: null,
      ritualPackage: null,
      missingDayScript: false,
      activityTimes: [],
      offRouteDurationMs: 65_000,
      batteryPct: 80,
      lowBatteryAlreadyWarned: false,
      lastSyncMs: now
    });
    expect(over30.warningKind).toBe('off_route');
  });
});
