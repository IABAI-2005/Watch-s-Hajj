/**
 * Feature 003 — Deterministic Decision Engine (watch-core).
 * Pure TypeScript: zero browser APIs, zero I/O, zero network, zero AI calls.
 * Composes `geometry.ts` and read-only `ritual-engine.ts`; NEVER mutates ritual state.
 *
 * Canonical references: D-045, D-046, D-053, D-056, FR-015–FR-018, FR-022.
 */

import { bearingDegrees, haversineMeters, pointToRouteDistanceMeters } from './geometry.ts';
import { getAllowedNextStages } from './ritual-engine.ts';
import type { LocalRitualState, RitualContentPackage } from './ritual-types.ts';
import {
  DEFAULT_WATCH_THRESHOLDS,
  type ActivityTimeWindow,
  type LatLon,
  type TurnPoint,
  type WaypointRoute
} from './types.ts';

export const STALE_FIX_THRESHOLD_MS = 30_000;
export const POOR_ACCURACY_THRESHOLD_METERS = 30;
export const STRAIGHT_LINE_MODE_DISTANCE_METERS = 150;
export const NORMAL_LOCAL_SAMPLING_MS = 10_000;
export const LOW_BATTERY_LOCAL_SAMPLING_MS = 60_000;

export interface DecisionPosition extends LatLon {
  accuracyMeters: number | null;
  recordedAtMs: number;
}

export interface DecisionEngineInputs {
  position: DecisionPosition | null;
  nowMs: number;
  route: WaypointRoute | null;
  turnPoints: readonly TurnPoint[];
  assemblyPoint: (LatLon & { labelAr?: string; labelEn?: string }) | null;
  ritualState: Readonly<LocalRitualState> | null;
  ritualPackage: Readonly<RitualContentPackage> | null;
  missingDayScript: boolean;
  activityTimes: readonly ActivityTimeWindow[];
  offRouteDurationMs: number;
  batteryPct: number | null;
  lowBatteryAlreadyWarned: boolean;
  sosActive?: boolean;
  lastSyncMs: number | null;
}

export type DecisionWarningKind =
  | 'none'
  | 'off_route'
  | 'poor_accuracy'
  | 'low_battery'
  | 'missing_day_script'
  | 'stale_position';

export interface DecisionEngineOutput {
  instructionAr: string;
  instructionEn: string;
  warningKind: DecisionWarningKind;
  warningAr: string | null;
  warningEn: string | null;
  countdownSeconds: number | null;
  navigationMode: 'route' | 'straight_line_direction' | 'none';
  directionBearingDeg: number | null;
  distanceMeters: number | null;
  directionLabelAr: string | null;
  directionLabelEn: string | null;
  nextTurnPoint: TurnPoint | null;
  triggerLowBatteryWarningOnce: boolean;
  recommendedSamplingMs: 10_000 | 60_000;
  allowedNextStageIds: string[];
}

function normalizeSignedAngleDeg(delta: number): number {
  let a = ((delta + 540) % 360) - 180;
  if (a < -180) a += 360;
  return a;
}

/**
 * Deterministically precompute significant turn points from an approved route.
 * Called server-side when packaging approved routes so no routing engine runs on the watch.
 */
export function precomputeRouteTurnPoints(
  route: WaypointRoute,
  minTurnAngleDeg = 25
): TurnPoint[] {
  const wps = route.waypoints;
  if (wps.length < 3) return [];

  const turnPoints: TurnPoint[] = [];
  let cumulativeMeters = 0;

  for (let i = 1; i < wps.length - 1; i++) {
    cumulativeMeters += haversineMeters(wps[i - 1], wps[i]);
    const inBearing = bearingDegrees(wps[i - 1], wps[i]);
    const outBearing = bearingDegrees(wps[i], wps[i + 1]);
    const delta = normalizeSignedAngleDeg(outBearing - inBearing);
    const absDelta = Math.abs(delta);

    if (absDelta >= minTurnAngleDeg) {
      let direction: TurnPoint['direction'];
      if (absDelta >= 135) {
        direction = 'turn_around';
      } else if (delta > 0) {
        direction = 'right';
      } else {
        direction = 'left';
      }
      turnPoints.push({
        index: i,
        lat: wps[i].lat,
        lon: wps[i].lon,
        bearingChangeDeg: Math.round(delta * 10) / 10,
        direction,
        distanceFromStartMeters: Math.round(cumulativeMeters)
      });
    }
  }

  return turnPoints;
}

function findNearestPoint(
  pos: LatLon,
  points: readonly LatLon[]
): { point: LatLon; distanceMeters: number } | null {
  if (points.length === 0) return null;
  let best = points[0];
  let bestDist = haversineMeters(pos, best);
  for (let i = 1; i < points.length; i++) {
    const d = haversineMeters(pos, points[i]);
    if (d < bestDist) {
      best = points[i];
      bestDist = d;
    }
  }
  return { point: best, distanceMeters: bestDist };
}

function resolveCountdownSeconds(
  activityTimes: readonly ActivityTimeWindow[],
  currentStageId: string | null,
  nowMs: number
): number | null {
  if (activityTimes.length === 0) return null;

  const matching = currentStageId
    ? activityTimes.find((t) => t.stageId === currentStageId)
    : undefined;
  const candidate =
    matching ??
    activityTimes
      .filter((t) => t.startsAtMs >= nowMs || (t.endsAtMs !== undefined && t.endsAtMs >= nowMs))
      .sort((a, b) => a.startsAtMs - b.startsAtMs)[0];

  if (!candidate) return null;
  const targetMs = candidate.startsAtMs >= nowMs ? candidate.startsAtMs : (candidate.endsAtMs ?? candidate.startsAtMs);
  return Math.max(0, Math.round((targetMs - nowMs) / 1000));
}

function findNextTurnPoint(
  pos: LatLon,
  turnPoints: readonly TurnPoint[]
): TurnPoint | null {
  if (turnPoints.length === 0) return null;
  let nearest: TurnPoint | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const tp of turnPoints) {
    const d = haversineMeters(pos, tp);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = tp;
    }
  }
  return nearest;
}

/**
 * Pure Decision Engine evaluation.
 * Composes geometry and read-only ritual-engine helpers without mutating any input.
 */
export function decideNextInstruction(inputs: DecisionEngineInputs): DecisionEngineOutput {
  const {
    position,
    nowMs,
    route,
    turnPoints,
    assemblyPoint,
    ritualState,
    ritualPackage,
    missingDayScript,
    activityTimes,
    offRouteDurationMs,
    batteryPct,
    lowBatteryAlreadyWarned,
    sosActive = false
  } = inputs;

  const allowedNextStageIds =
    ritualState && ritualPackage
      ? getAllowedNextStages(ritualState, ritualPackage).map((s) => s.stageId)
      : [];

  const isLowBattery = batteryPct !== null && batteryPct <= DEFAULT_WATCH_THRESHOLDS.lowBatteryPct;
  const triggerLowBatteryWarningOnce = isLowBattery && !lowBatteryAlreadyWarned;
  const recommendedSamplingMs: 10_000 | 60_000 =
    isLowBattery && !sosActive ? LOW_BATTERY_LOCAL_SAMPLING_MS : NORMAL_LOCAL_SAMPLING_MS;

  const countdownSeconds = resolveCountdownSeconds(
    activityTimes,
    ritualState?.currentStageId ?? null,
    nowMs
  );

  // Position staleness check (30 s window)
  const isStale = position !== null && nowMs - position.recordedAtMs > STALE_FIX_THRESHOLD_MS;

  // Navigation mode & route distance
  let navigationMode: DecisionEngineOutput['navigationMode'] = 'none';
  let directionBearingDeg: number | null = null;
  let distanceMeters: number | null = null;
  let directionLabelAr: string | null = null;
  let directionLabelEn: string | null = null;
  let nextTurnPoint: TurnPoint | null = null;
  let routeDistanceMeters: number | null = null;

  if (position && !isStale) {
    const hasRoute = route !== null && route.waypoints.length > 0;
    if (hasRoute) {
      routeDistanceMeters = pointToRouteDistanceMeters(position, route);
      distanceMeters = Math.round(routeDistanceMeters);
      if (routeDistanceMeters <= STRAIGHT_LINE_MODE_DISTANCE_METERS) {
        navigationMode = 'route';
        nextTurnPoint = findNextTurnPoint(position, turnPoints);
        if (nextTurnPoint) {
          directionBearingDeg = Math.round(bearingDegrees(position, nextTurnPoint));
        } else {
          const nearest = findNearestPoint(position, route.waypoints);
          if (nearest) {
            directionBearingDeg = Math.round(bearingDegrees(position, nearest.point));
          }
        }
      }
    }

    // Far from any approved route (> 150 m) or no route assigned: straight-line direction mode
    if (!hasRoute || (routeDistanceMeters !== null && routeDistanceMeters > STRAIGHT_LINE_MODE_DISTANCE_METERS)) {
      const nearestRoute = hasRoute ? findNearestPoint(position, route.waypoints) : null;
      const assemblyDist = assemblyPoint ? haversineMeters(position, assemblyPoint) : Number.POSITIVE_INFINITY;

      let target: LatLon | null = null;
      let targetDist: number | null = null;
      let isAssemblyTarget = false;

      if (nearestRoute && assemblyPoint) {
        if (assemblyDist < nearestRoute.distanceMeters) {
          target = assemblyPoint;
          targetDist = assemblyDist;
          isAssemblyTarget = true;
        } else {
          target = nearestRoute.point;
          targetDist = nearestRoute.distanceMeters;
        }
      } else if (nearestRoute) {
        target = nearestRoute.point;
        targetDist = nearestRoute.distanceMeters;
      } else if (assemblyPoint) {
        target = assemblyPoint;
        targetDist = assemblyDist;
        isAssemblyTarget = true;
      }

      if (target && targetDist !== null) {
        navigationMode = 'straight_line_direction';
        const rounded = Math.round(targetDist);
        distanceMeters = rounded;
        directionBearingDeg = Math.round(bearingDegrees(position, target));
        directionLabelAr = isAssemblyTarget
          ? `اتجاه مباشر نحو نقطة التجمع (${rounded} م) — اتجاه وليس مسار مشي`
          : `اتجاه مباشر نحو أقرب نقطة على المسار (${rounded} م) — اتجاه وليس مسار مشي`;
        directionLabelEn = isAssemblyTarget
          ? `Straight-line direction to assembly point (${rounded} m) — direction, not a walking path`
          : `Straight-line direction to nearest route point (${rounded} m) — direction, not a walking path`;
      }
    }
  }

  // Off-route & poor accuracy invariants (data-model.md Section 3):
  // - Off-route triggers ONLY when (distance - accuracy) > 30 m continuously for >= 60 s.
  // - Poor GPS accuracy ("الموقع غير دقيق الآن") fires ONLY when accuracy is genuinely poor:
  //   accuracyMeters === null || accuracyMeters > 30, OR distance > 30 && (distance - accuracy) <= 30.
  //   A good-accuracy fix (<= 30 m) on or near the route (<= 30 m) NEVER shows poor_accuracy.
  const hasFreshFix = position !== null && !isStale;
  const accuracy = hasFreshFix ? position.accuracyMeters : null;
  const effectiveDeviation =
    routeDistanceMeters !== null && accuracy !== null
      ? routeDistanceMeters - accuracy
      : null;

  const isOffRouteConfirmed =
    hasFreshFix &&
    effectiveDeviation !== null &&
    effectiveDeviation > DEFAULT_WATCH_THRESHOLDS.offRouteDistanceMeters &&
    offRouteDurationMs >= DEFAULT_WATCH_THRESHOLDS.offRouteConfirmMs;

  const isPoorAccuracy =
    hasFreshFix &&
    (accuracy === null ||
      accuracy > POOR_ACCURACY_THRESHOLD_METERS ||
      (routeDistanceMeters !== null &&
        routeDistanceMeters > DEFAULT_WATCH_THRESHOLDS.offRouteDistanceMeters &&
        effectiveDeviation !== null &&
        effectiveDeviation <= DEFAULT_WATCH_THRESHOLDS.offRouteDistanceMeters));

  let warningKind: DecisionWarningKind = 'none';
  let warningAr: string | null = null;
  let warningEn: string | null = null;
  let instructionAr: string;
  let instructionEn: string;

  if (missingDayScript) {
    warningKind = 'missing_day_script';
    warningAr = 'نص هذا اليوم غير متوفر في حزمة الساعة — لا يتم الارتجال، يُرجى الرجوع إلى المرشد';
    warningEn = 'Script for this day is missing from the watch package — do not improvise; consult a guide';
    instructionAr = 'نص اليوم مفقود — استمر باتجاه نقطة التجمع أو اطلب مساعدة موظف';
    instructionEn = 'Day script missing — follow assembly direction or ask staff';
  } else if (isOffRouteConfirmed) {
    warningKind = 'off_route';
    warningAr = 'تنبيه: انحراف عن المسار المعتمد';
    warningEn = 'Warning: off the approved route';
    instructionAr = directionLabelAr ?? 'ارجع نحو المسار المعتمد أو اطلب المساعدة';
    instructionEn = directionLabelEn ?? 'Return toward the approved route or ask for help';
  } else if (isPoorAccuracy) {
    warningKind = 'poor_accuracy';
    warningAr = 'الموقع غير دقيق الآن';
    warningEn = 'Location is inaccurate right now';
    instructionAr = 'تحرّك إلى مكان مفتوح وانتظر تحسن إشارة الموقع';
    instructionEn = 'Move to an open area and wait for a better location fix';
  } else if (isStale) {
    warningKind = 'stale_position';
    warningAr = 'آخر موقع محفوظ قديم ولا يُعرض كموقع حي';
    warningEn = 'Last stored position is stale and is not shown as live';
    instructionAr = 'انتظر تحديث الموقع أو اتبع تعليمات المرحلة الحالية';
    instructionEn = 'Wait for a fresh fix or follow current stage guidance';
  } else if (triggerLowBatteryWarningOnce) {
    warningKind = 'low_battery';
    warningAr = 'البطارية منخفضة (٢٠٪ أو أقل) — تم تقليل عينات الموقع مع إبقاء زر الطوارئ فعالاً';
    warningEn = 'Low battery (20% or lower) — location sampling reduced; SOS remains active';
    instructionAr = 'استمر في متابعة الإرشادات الحالية مع الحفاظ على البطارية';
    instructionEn = 'Continue following current guidance while conserving battery';
  } else if (directionLabelAr && directionLabelEn) {
    instructionAr = directionLabelAr;
    instructionEn = directionLabelEn;
  } else if (ritualState) {
    instructionAr = `المرحلة الحالية: ${ritualState.currentStageId}`;
    instructionEn = `Current stage: ${ritualState.currentStageId}`;
  } else {
    instructionAr = 'اتبع إرشادات الفندق أو اضغط مساعدة عند الحاجة';
    instructionEn = 'Follow hotel guidance or press Help when needed';
  }

  return {
    instructionAr,
    instructionEn,
    warningKind,
    warningAr,
    warningEn,
    countdownSeconds,
    navigationMode,
    directionBearingDeg,
    distanceMeters,
    directionLabelAr,
    directionLabelEn,
    nextTurnPoint,
    triggerLowBatteryWarningOnce,
    recommendedSamplingMs,
    allowedNextStageIds
  };
}
