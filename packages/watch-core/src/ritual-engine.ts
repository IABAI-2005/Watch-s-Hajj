/**
 * Feature 002 — Deterministic Ritual Rules Engine (Sole Authority for Ritual State & Transitions).
 * Canonical references: D-044, D-045, D-046, Q1 Custom Policy, FR-001–FR-006, SC-002, SC-003.
 *
 * CRITICAL INVARIANTS:
 * - Zero I/O, zero network, zero AI calls.
 * - GPS, geofencing, dwell time, and sensor signals are READ-ONLY contextual cues and
 *   MUST NEVER auto-complete any ritual step (`autoCompleted: false`).
 * - Exceptions (`autoApplyAllowed: false`) are NEVER applied automatically.
 * - Original confirmation events are NEVER deleted or overwritten.
 */

import { haversineMeters } from './geometry.ts';
import type { LatLon } from './types.ts';
import type {
  ConfirmationChoice,
  ConfirmationHistoryEvent,
  ContextualHint,
  LocalRitualState,
  PathwayType,
  RitualContentPackage,
  RitualStageNode
} from './ritual-types.ts';

export const DEFAULT_RITUAL_CORRECTION_WINDOW_MS = 120_000;

function getPathway(pkg: Readonly<RitualContentPackage>, pathwayType: PathwayType) {
  const graph = pkg.pathways[pathwayType];
  if (!graph) {
    throw new Error(`Unknown pathwayType '${pathwayType}' in package '${pkg.id}'`);
  }
  return graph;
}

function findStage(
  pkg: Readonly<RitualContentPackage>,
  pathwayType: PathwayType,
  stageId: string
): RitualStageNode | undefined {
  return getPathway(pkg, pathwayType).stages.find((s) => s.stageId === stageId);
}

export function createInitialRitualState(
  journeyId: string,
  pathwayType: PathwayType,
  pkg: Readonly<RitualContentPackage>
): LocalRitualState {
  const graph = getPathway(pkg, pathwayType);
  return {
    journeyId,
    pathwayType,
    packageId: pkg.id,
    contentVersion: pkg.contentVersion,
    approvalStatus: pkg.approvalStatus,
    currentStageId: graph.initialStageId,
    confirmedStageIds: [],
    uncertainStageIds: [],
    activeConflictWarning: null,
    confirmationHistory: []
  };
}

/**
 * Sole authority for permitted next ritual stages for the active journey pathway & version (D-046).
 */
export function getAllowedNextStages(
  state: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>
): RitualStageNode[] {
  const current = findStage(pkg, state.pathwayType, state.currentStageId);
  if (!current) return [];
  const nextIds = new Set(current.allowedNextStageIds);
  return getPathway(pkg, state.pathwayType).stages.filter((s) => nextIds.has(s.stageId));
}

/**
 * Read-only contextual evaluation of GPS/dwell/sensor position.
 * NEVER mutates `state.confirmedStageIds` or marks any ritual completed (D-045, SC-003).
 */
export function evaluateContextualSignals(
  state: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>,
  position: LatLon,
  _simNowMs: number,
  options?: { dwellSeconds?: number }
): ContextualHint {
  const graph = getPathway(pkg, state.pathwayType);
  const current = findStage(pkg, state.pathwayType, state.currentStageId);
  const allowedNextIds = new Set(current?.allowedNextStageIds ?? []);
  const confirmedSet = new Set(state.confirmedStageIds);

  // Check if pilgrim appears to be inside the current stage's zone (prompt only, NEVER complete)
  if (current?.contextualZone) {
    const dist = haversineMeters(position, {
      lat: current.contextualZone.lat,
      lon: current.contextualZone.lon
    });
    if (dist <= current.contextualZone.radiusMeters && !confirmedSet.has(current.stageId)) {
      const dwellNote = options?.dwellSeconds && options.dwellSeconds > 0
        ? ` (${options.dwellSeconds}s)`
        : '';
      return {
        kind: 'suggest_confirmation',
        stageId: current.stageId,
        distanceMeters: Math.round(dist),
        explanationAr: `أنت بالقرب من موقع "${current.labelAr}"${dwellNote}. لا يتم إتمام النسك تلقائياً — يُرجى التأكيد يدوياً.`,
        explanationEn: `You are near "${current.labelEn}"${dwellNote}. Rituals are never completed automatically — please confirm explicitly.`,
        suggestGuideReferral: false,
        informationalExceptions: current.exceptions,
        autoCompleted: false
      };
    }
  }

  // Check for possible out-of-order movement toward any stage not yet legally unlocked.
  // H1: Only skip `allowedNextIds` when currentStageId is already explicitly confirmed.
  // Also skip stages whose contextualZone has identical coordinates to the current stage
  // so overlapping coordinates are never treated as reliable stage identification.
  const currentConfirmed = confirmedSet.has(state.currentStageId);
  for (const stage of graph.stages) {
    if (stage.stageId === state.currentStageId) continue;
    if (confirmedSet.has(stage.stageId)) continue;
    if (currentConfirmed && allowedNextIds.has(stage.stageId)) continue;
    if (!stage.contextualZone) continue;
    if (
      current?.contextualZone &&
      current.contextualZone.lat === stage.contextualZone.lat &&
      current.contextualZone.lon === stage.contextualZone.lon
    ) {
      continue;
    }

    const dist = haversineMeters(position, {
      lat: stage.contextualZone.lat,
      lon: stage.contextualZone.lon
    });
    if (dist <= stage.contextualZone.radiusMeters) {
      return {
        kind: 'sequence_conflict',
        stageId: stage.stageId,
        distanceMeters: Math.round(dist),
        explanationAr: `تنبيه: يبدو أنك بالقرب من "${stage.labelAr}" قبل تأكيد الخطوة الحالية "${current?.labelAr ?? state.currentStageId}". هذا ليس حكماً شرعياً — يُرجى التأكيد أو التواصل مع مرشد مخوّل.`,
        explanationEn: `Notice: you appear near "${stage.labelEn}" before confirming current stage "${current?.labelEn ?? state.currentStageId}". This is not a religious ruling — please confirm or consult an authorized guide.`,
        suggestGuideReferral: true,
        informationalExceptions: stage.exceptions,
        autoCompleted: false
      };
    }
  }

  return {
    kind: 'none',
    stageId: null,
    distanceMeters: null,
    explanationAr: null,
    explanationEn: null,
    suggestGuideReferral: false,
    informationalExceptions: current?.exceptions ?? [],
    autoCompleted: false
  };
}

export interface ConfirmStepResult {
  allowed: boolean;
  state: LocalRitualState;
  event?: ConfirmationHistoryEvent;
  reason?: string;
  suggestGuideReferral: boolean;
}

/**
 * Explicit pilgrim confirmation of a ritual stage (D-045, FR-004).
 * Validates transition legality against the deterministic pathway graph.
 */
export function confirmRitualStep(
  state: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>,
  stageId: string,
  choice: ConfirmationChoice,
  simNowMs: number,
  note?: string
): ConfirmStepResult {
  const target = findStage(pkg, state.pathwayType, stageId);
  if (!target) {
    return {
      allowed: false,
      state: { ...state },
      reason: `Stage '${stageId}' is not part of pathway '${state.pathwayType}'`,
      suggestGuideReferral: true
    };
  }

  const allowedNextIds = new Set(getAllowedNextStages(state, pkg).map((s) => s.stageId));
  const currentConfirmed = state.confirmedStageIds.includes(state.currentStageId);

  // Only permit confirming the current stage OR a permitted next stage when current is confirmed
  const isLegalTarget =
    stageId === state.currentStageId ||
    (currentConfirmed && allowedNextIds.has(stageId));

  if (!isLegalTarget) {
    return {
      allowed: false,
      state: {
        ...state,
        activeConflictWarning: {
          detectedStageId: stageId,
          explanationAr: `لا يمكن الانتقال إلى "${target.labelAr}" قبل إتمام الخطوة الحالية المحددة في المسار. يُرجى مراجعة المرشد المخوّل عند الحاجة.`,
          explanationEn: `Cannot transition to "${target.labelEn}" before completing the current stage in the pathway. Consult an authorized guide if unsure.`,
          simTimestampMs: simNowMs
        }
      },
      reason: 'out_of_order_transition_blocked',
      suggestGuideReferral: true
    };
  }

  // Reject duplicate confirmation / re-marking on an already-confirmed stage
  // so no duplicate event is appended, the 120-second Q1 window is never extended,
  // and a stage never lives in both confirmedStageIds and uncertainStageIds.
  if (state.confirmedStageIds.includes(stageId)) {
    return {
      allowed: false,
      state: { ...state },
      reason: 'already_confirmed',
      suggestGuideReferral: choice === 'not_sure'
    };
  }

  const seq = state.confirmationHistory.length + 1;
  const eventType: ConfirmationHistoryEvent['eventType'] =
    choice === 'completed'
      ? 'confirmed_completed'
      : choice === 'not_completed'
        ? 'confirmed_incomplete'
        : 'marked_not_sure';

  const event: ConfirmationHistoryEvent = {
    eventId: `${state.journeyId}-EVT-${seq}-${simNowMs}`,
    stageId,
    eventType,
    simTimestampMs: simNowMs,
    ...(note ? { note } : {})
  };

  const nextConfirmed = [...state.confirmedStageIds];
  const nextUncertain = [...state.uncertainStageIds];

  if (choice === 'completed') {
    if (!nextConfirmed.includes(stageId)) nextConfirmed.push(stageId);
    const uIdx = nextUncertain.indexOf(stageId);
    if (uIdx !== -1) nextUncertain.splice(uIdx, 1);
  } else if (choice === 'not_sure') {
    if (!nextUncertain.includes(stageId)) nextUncertain.push(stageId);
  }

  return {
    allowed: true,
    state: {
      ...state,
      currentStageId: stageId,
      confirmedStageIds: nextConfirmed,
      uncertainStageIds: nextUncertain,
      activeConflictWarning: choice === 'completed' ? null : state.activeConflictWarning,
      confirmationHistory: [...state.confirmationHistory, event]
    },
    event,
    suggestGuideReferral: choice === 'not_sure'
  };
}

export interface ReverseConfirmationResult {
  allowed: boolean;
  state: LocalRitualState;
  event?: ConfirmationHistoryEvent;
  reason?:
    | 'no_confirmation_to_reverse'
    | 'already_reversed'
    | 'correction_window_expired'
    | 'dependent_transition_exists'
    | 'sequence_uncertain';
  suggestGuideReferral: boolean;
}

/**
 * Q1 Custom Policy — Accidental Ritual Confirmation Reversal (FR-005).
 * Allows reversing ONLY the most recently confirmed ritual step within `correctionWindowMs`
 * (default 120_000 ms) provided:
 * 1. No subsequent ritual step or dependent state transition has occurred.
 * 2. Sequence is not uncertain / conflicted.
 * 3. Original confirmation event is NEVER deleted or overwritten.
 * 4. Reversal is appended as a separate immutable `reversed_by_pilgrim` event.
 * Otherwise direct reversal is blocked and the pilgrim is referred to an authorized guide or OPS.
 */
export function reverseLastConfirmation(
  state: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>,
  simNowMs: number,
  correctionWindowMs: number = DEFAULT_RITUAL_CORRECTION_WINDOW_MS,
  note?: string
): ReverseConfirmationResult {
  if (state.confirmedStageIds.length === 0) {
    return { allowed: false, state: { ...state }, reason: 'no_confirmation_to_reverse', suggestGuideReferral: true };
  }

  if (state.activeConflictWarning || state.uncertainStageIds.length > 0) {
    return { allowed: false, state: { ...state }, reason: 'sequence_uncertain', suggestGuideReferral: true };
  }

  // Find the most recent 'confirmed_completed' event
  let lastConfirmIndex = -1;
  for (let i = state.confirmationHistory.length - 1; i >= 0; i--) {
    if (state.confirmationHistory[i].eventType === 'confirmed_completed') {
      lastConfirmIndex = i;
      break;
    }
  }

  if (lastConfirmIndex === -1) {
    return { allowed: false, state: { ...state }, reason: 'no_confirmation_to_reverse', suggestGuideReferral: true };
  }

  const lastConfirm = state.confirmationHistory[lastConfirmIndex];

  // Block double reversal of the same confirmation event
  const alreadyReversed = state.confirmationHistory.some(
    (e) => e.eventType === 'reversed_by_pilgrim' && e.targetConfirmationEventId === lastConfirm.eventId
  );
  if (alreadyReversed) {
    return { allowed: false, state: { ...state }, reason: 'already_reversed', suggestGuideReferral: true };
  }

  // Block if any subsequent step or dependent confirmation/transition occurred
  const latestConfirmedStageId = state.confirmedStageIds[state.confirmedStageIds.length - 1];
  const hasLaterEvents = state.confirmationHistory
    .slice(lastConfirmIndex + 1)
    .some((e) => e.stageId !== lastConfirm.stageId || e.eventType === 'confirmed_completed');

  if (latestConfirmedStageId !== lastConfirm.stageId || state.currentStageId !== lastConfirm.stageId || hasLaterEvents) {
    return { allowed: false, state: { ...state }, reason: 'dependent_transition_exists', suggestGuideReferral: true };
  }

  // Ensure the stage itself still exists in the active pathway graph
  if (!findStage(pkg, state.pathwayType, lastConfirm.stageId)) {
    return { allowed: false, state: { ...state }, reason: 'sequence_uncertain', suggestGuideReferral: true };
  }

  // Enforce configurable short correction window (120 s default)
  const elapsedMs = simNowMs - lastConfirm.simTimestampMs;
  if (elapsedMs < 0 || elapsedMs > correctionWindowMs) {
    return { allowed: false, state: { ...state }, reason: 'correction_window_expired', suggestGuideReferral: true };
  }

  const reversalEvent: ConfirmationHistoryEvent = {
    eventId: `${state.journeyId}-REV-${state.confirmationHistory.length + 1}-${simNowMs}`,
    stageId: lastConfirm.stageId,
    eventType: 'reversed_by_pilgrim',
    targetConfirmationEventId: lastConfirm.eventId,
    simTimestampMs: simNowMs,
    ...(note ? { note } : {})
  };

  // Preserve original confirmation event untouched; append separate reversal event
  const remainingConfirmed = state.confirmedStageIds.filter((id) => id !== lastConfirm.stageId);

  return {
    allowed: true,
    state: {
      ...state,
      confirmedStageIds: remainingConfirmed,
      confirmationHistory: [...state.confirmationHistory, reversalEvent]
    },
    event: reversalEvent,
    suggestGuideReferral: false
  };
}
