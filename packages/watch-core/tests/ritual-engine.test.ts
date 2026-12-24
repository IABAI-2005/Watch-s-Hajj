import { describe, expect, it } from 'vitest';
import {
  confirmRitualStep,
  createInitialRitualState,
  DEFAULT_RITUAL_CORRECTION_WINDOW_MS,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  evaluateContextualSignals,
  getAllowedNextStages,
  reverseLastConfirmation,
  wipeWatchDataV2,
  type PathwayType,
  type WatchState
} from '../src/index.ts';

const baseMs = Date.UTC(2026, 5, 1, 6, 0, 0);

describe('Feature 002 US1 — Deterministic Ritual Rules Engine (T015, SC-002, SC-003)', () => {
  it('supports all 4 pathways (Umrah, Hajj Tamattu, Qiran, Ifrad) with approved variations and non-auto-applied exceptions', () => {
    const pathways: PathwayType[] = ['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad'];

    for (const pathwayType of pathways) {
      const graph = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[pathwayType];
      expect(graph.stages.length).toBeGreaterThanOrEqual(4);

      for (const stage of graph.stages) {
        expect(stage.requiresExplicitConfirmation).toBe(true);
        for (const exc of stage.exceptions) {
          expect(exc.autoApplyAllowed).toBe(false);
          expect(exc.referToGuideRecommended).toBe(true);
        }
      }

      let state = createInitialRitualState(`J-${pathwayType}`, pathwayType, DRAFT_HAJJ_UMRAH_PACKAGE);
      expect(state.approvalStatus).toBe('draft_synthetic');
      expect(state.currentStageId).toBe(graph.initialStageId);

      // Walk through the pathway via legal transitions only
      const visited = new Set<string>();
      let stepTime = baseMs;
      while (!visited.has(state.currentStageId)) {
        visited.add(state.currentStageId);
        const confirmed = confirmRitualStep(
          state,
          DRAFT_HAJJ_UMRAH_PACKAGE,
          state.currentStageId,
          'completed',
          stepTime
        );
        expect(confirmed.allowed).toBe(true);
        state = confirmed.state;
        stepTime += 60_000;

        const nextAllowed = getAllowedNextStages(state, DRAFT_HAJJ_UMRAH_PACKAGE);
        if (nextAllowed.length === 0) break;
        const advance = confirmRitualStep(
          state,
          DRAFT_HAJJ_UMRAH_PACKAGE,
          nextAllowed[0].stageId,
          'not_completed',
          stepTime
        );
        expect(advance.allowed).toBe(true);
        state = advance.state;
        stepTime += 60_000;
      }

      expect(state.confirmedStageIds.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('never auto-completes any ritual from GPS, geofence dwell, or sensor cues (SC-003)', () => {
    const state = createInitialRitualState('J-GPS', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const ihramZone = { lat: 21.4010, lon: 39.8050 };

    // Inside zone with long dwell time -> prompt only, zero auto-completion
    const hint = evaluateContextualSignals(
      state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      ihramZone,
      baseMs + 3_600_000,
      { dwellSeconds: 1800 }
    );
    expect(hint.kind).toBe('suggest_confirmation');
    expect(hint.autoCompleted).toBe(false);
    expect(hint.informationalExceptions.every((e) => e.autoApplyAllowed === false)).toBe(true);
    expect(state.confirmedStageIds).toHaveLength(0);
    expect(state.confirmationHistory).toHaveLength(0);
  });

  it('detects out-of-order movement even for unlocked next stage before current confirmation, and ignores identical stage coordinates (H1)', () => {
    const umrah = createInitialRitualState('J-CONFLICT-NEXT', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    // Entering umrah_tawaf zone BEFORE confirming umrah_ihram must trigger sequence_conflict
    const tawafZone = { lat: 21.4225, lon: 39.8262 };
    const tawafConflict = evaluateContextualSignals(umrah, DRAFT_HAJJ_UMRAH_PACKAGE, tawafZone, baseMs + 5_000);
    expect(tawafConflict.kind).toBe('sequence_conflict');
    expect(tawafConflict.stageId).toBe('umrah_tawaf');
    expect(tawafConflict.suggestGuideReferral).toBe(true);
    expect(tawafConflict.autoCompleted).toBe(false);
    expect(umrah.confirmedStageIds).toHaveLength(0);

    // Entering hajj_tamattu Arafat zone before confirming tamattu_umrah_complete must trigger sequence_conflict
    const tamattu = createInitialRitualState('J-TAMATTU-EARLY', 'hajj_tamattu', DRAFT_HAJJ_UMRAH_PACKAGE);
    const c1 = confirmRitualStep(tamattu, DRAFT_HAJJ_UMRAH_PACKAGE, 'tamattu_umrah_ihram', 'completed', baseMs);
    const c2 = confirmRitualStep(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'tamattu_umrah_complete', 'not_completed', baseMs + 1000);
    const arafatConflict = evaluateContextualSignals(
      c2.state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      { lat: 21.3549, lon: 39.9841 },
      baseMs + 5_000
    );
    expect(arafatConflict.kind).toBe('sequence_conflict');
    expect(arafatConflict.stageId).toBe('tamattu_arafat');
    expect(arafatConflict.suggestGuideReferral).toBe(true);
    expect(arafatConflict.autoCompleted).toBe(false);

    // Identical coordinates on two distinct stages must NOT be treated as reliable conflict identification
    const clonedPkg = structuredClone(DRAFT_HAJJ_UMRAH_PACKAGE);
    const samePos = { lat: 21.45, lon: 39.85, radiusMeters: 100 };
    clonedPkg.pathways.umrah.stages[0].contextualZone = { ...samePos };
    clonedPkg.pathways.umrah.stages[1].contextualZone = { ...samePos };
    const overlapState = createInitialRitualState('J-OVERLAP', 'umrah', clonedPkg);
    const overlapHint = evaluateContextualSignals(overlapState, clonedPkg, { lat: 21.45, lon: 39.85 }, baseMs + 1000);
    expect(overlapHint.kind).not.toBe('sequence_conflict');
    expect(overlapHint.autoCompleted).toBe(false);
  });

  it('rejects duplicate completed confirmation so the 120-second correction window is never extended (M1)', () => {
    const initial = createInitialRitualState('J-DUP', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const c1 = confirmRitualStep(initial, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', baseMs);
    expect(c1.allowed).toBe(true);
    expect(c1.state.confirmationHistory).toHaveLength(1);

    // Re-confirming the same already-confirmed stage must be rejected
    const dup = confirmRitualStep(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', baseMs + 90_000);
    expect(dup.allowed).toBe(false);
    expect(dup.reason).toBe('already_confirmed');
    expect(dup.state.confirmationHistory).toHaveLength(1);
    expect(dup.state.confirmationHistory[0].simTimestampMs).toBe(baseMs);

    // Window must still expire relative to original baseMs (not baseMs + 90_000)
    const revAfterOrigWindow = reverseLastConfirmation(
      dup.state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      baseMs + DEFAULT_RITUAL_CORRECTION_WINDOW_MS + 1,
      DEFAULT_RITUAL_CORRECTION_WINDOW_MS
    );
    expect(revAfterOrigWindow.allowed).toBe(false);
    expect(revAfterOrigWindow.reason).toBe('correction_window_expired');
  });

  it('covers Q1 reversal boundaries, double reversal, and multi-step reversal chain (M2)', () => {
    const initial = createInitialRitualState('J-Q1-EDGE', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const c1 = confirmRitualStep(initial, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', baseMs);
    expect(c1.allowed).toBe(true);

    // Exact 120,000 ms boundary -> ALLOWED
    const exactOk = reverseLastConfirmation(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 120_000, 120_000);
    expect(exactOk.allowed).toBe(true);

    // 120,001 ms -> BLOCKED
    const overMs = reverseLastConfirmation(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 120_001, 120_000);
    expect(overMs.allowed).toBe(false);
    expect(overMs.reason).toBe('correction_window_expired');
    expect(overMs.suggestGuideReferral).toBe(true);

    // Negative elapsed time -> BLOCKED
    const negMs = reverseLastConfirmation(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs - 1, 120_000);
    expect(negMs.allowed).toBe(false);
    expect(negMs.reason).toBe('correction_window_expired');
    expect(negMs.suggestGuideReferral).toBe(true);

    // Double reversal -> BLOCKED
    const firstRev = reverseLastConfirmation(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 10_000, 120_000);
    expect(firstRev.allowed).toBe(true);
    const secondRev = reverseLastConfirmation(firstRev.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 15_000, 120_000);
    expect(secondRev.allowed).toBe(false);
    expect(secondRev.suggestGuideReferral).toBe(true);

    // Multi-step chain: confirm step 1 -> step 2 -> reverse step 2 (allowed) -> attempt reverse step 1 (blocked)
    const s2 = confirmRitualStep(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_tawaf', 'completed', baseMs + 20_000);
    expect(s2.allowed).toBe(true);
    const revS2 = reverseLastConfirmation(s2.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 30_000, 120_000);
    expect(revS2.allowed).toBe(true);
    expect(revS2.state.confirmedStageIds).toEqual(['umrah_ihram']);
    const revS1After = reverseLastConfirmation(revS2.state, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 40_000, 120_000);
    expect(revS1After.allowed).toBe(false);
    expect(revS1After.suggestGuideReferral).toBe(true);
  });

  it('supports Hajj Tamattu optional variation transitions both taking and skipping optional stages (M2)', () => {
    const walkTamattu = (takeOptional: boolean): string[] => {
      let s = createInitialRitualState(`J-TAM-${takeOptional}`, 'hajj_tamattu', DRAFT_HAJJ_UMRAH_PACKAGE);
      let t = baseMs;
      while (true) {
        const res = confirmRitualStep(s, DRAFT_HAJJ_UMRAH_PACKAGE, s.currentStageId, 'completed', t);
        expect(res.allowed).toBe(true);
        s = res.state;
        t += 60_000;
        const nexts = getAllowedNextStages(s, DRAFT_HAJJ_UMRAH_PACKAGE);
        if (nexts.length === 0) break;
        const target = takeOptional
          ? (nexts.find((n) => n.isVariation) ?? nexts[0])
          : (nexts.find((n) => !n.isVariation) ?? nexts[0]);
        const adv = confirmRitualStep(s, DRAFT_HAJJ_UMRAH_PACKAGE, target.stageId, 'not_completed', t);
        expect(adv.allowed).toBe(true);
        s = adv.state;
        t += 60_000;
      }
      return s.confirmedStageIds;
    };

    const withOptional = walkTamattu(true);
    const withoutOptional = walkTamattu(false);

    expect(withOptional).toContain('tamattu_tarwiyah_variation');
    expect(withOptional).toContain('tamattu_tashreeq_taajjul');
    expect(withoutOptional).not.toContain('tamattu_tarwiyah_variation');
    expect(withoutOptional).not.toContain('tamattu_tashreeq_taajjul');
    expect(withoutOptional).toContain('tamattu_arafat');
    expect(withoutOptional).toContain('tamattu_tawaf_wada');
  });

  it('detects out-of-order movement as a sequence conflict with simple Arabic explanation and guide referral', () => {
    const state = createInitialRitualState('J-CONFLICT', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    // Sa'i coordinate while still at Ihram (not yet unlocked)
    const saiZone = { lat: 21.4234, lon: 39.8270 };

    const conflictHint = evaluateContextualSignals(
      state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      saiZone,
      baseMs + 10_000
    );
    expect(conflictHint.kind).toBe('sequence_conflict');
    expect(conflictHint.suggestGuideReferral).toBe(true);
    expect(conflictHint.autoCompleted).toBe(false);
    expect(conflictHint.explanationAr).toBeTruthy();

    // Direct out-of-order transition attempt must also be blocked
    const illegal = confirmRitualStep(
      state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      'umrah_sai',
      'completed',
      baseMs + 15_000
    );
    expect(illegal.allowed).toBe(false);
    expect(illegal.suggestGuideReferral).toBe(true);
    expect(illegal.state.activeConflictWarning).not.toBeNull();
    expect(illegal.state.confirmedStageIds).toHaveLength(0);
  });

  it('handles explicit not_sure confirmation by flagging uncertainty and offering guide referral', () => {
    const initial = createInitialRitualState('J-UNSURE', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const res = confirmRitualStep(initial, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'not_sure', baseMs + 1000);
    expect(res.allowed).toBe(true);
    expect(res.suggestGuideReferral).toBe(true);
    expect(res.state.confirmedStageIds).toHaveLength(0);
    expect(res.state.uncertainStageIds).toContain('umrah_ihram');
  });

  it('enforces Q1 bounded reversal: allowed within 120 s with immutable original event, blocked after timeout or dependent step', () => {
    const initial = createInitialRitualState('J-REV', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const c1 = confirmRitualStep(initial, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', baseMs);
    expect(c1.allowed).toBe(true);
    const originalEventId = c1.event!.eventId;

    // 1. Within 120 s, no dependent step -> ALLOWED; original event NEVER deleted
    const revOk = reverseLastConfirmation(
      c1.state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      baseMs + 60_000,
      DEFAULT_RITUAL_CORRECTION_WINDOW_MS
    );
    expect(revOk.allowed).toBe(true);
    expect(revOk.suggestGuideReferral).toBe(false);
    expect(revOk.state.confirmedStageIds).toHaveLength(0);
    expect(revOk.state.confirmationHistory).toHaveLength(2);
    expect(revOk.state.confirmationHistory[0].eventId).toBe(originalEventId);
    expect(revOk.state.confirmationHistory[0].eventType).toBe('confirmed_completed');
    expect(revOk.state.confirmationHistory[1].eventType).toBe('reversed_by_pilgrim');
    expect(revOk.state.confirmationHistory[1].targetConfirmationEventId).toBe(originalEventId);

    // 2. Expired window (> 120 s) -> BLOCKED + guide referral
    const revExpired = reverseLastConfirmation(
      c1.state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      baseMs + DEFAULT_RITUAL_CORRECTION_WINDOW_MS + 1000,
      DEFAULT_RITUAL_CORRECTION_WINDOW_MS
    );
    expect(revExpired.allowed).toBe(false);
    expect(revExpired.reason).toBe('correction_window_expired');
    expect(revExpired.suggestGuideReferral).toBe(true);

    // 3. Dependent transition exists -> BLOCKED + guide referral
    const c2 = confirmRitualStep(c1.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_tawaf', 'not_completed', baseMs + 10_000);
    expect(c2.allowed).toBe(true);
    const revDep = reverseLastConfirmation(
      c2.state,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      baseMs + 20_000,
      DEFAULT_RITUAL_CORRECTION_WINDOW_MS
    );
    expect(revDep.allowed).toBe(false);
    expect(revDep.reason).toBe('dependent_transition_exists');
    expect(revDep.suggestGuideReferral).toBe(true);

    // 4. Uncertainty active -> BLOCKED + guide referral
    const uncertainState = {
      ...c1.state,
      uncertainStageIds: ['umrah_ihram']
    };
    const revUncertain = reverseLastConfirmation(uncertainState, DRAFT_HAJJ_UMRAH_PACKAGE, baseMs + 10_000);
    expect(revUncertain.allowed).toBe(false);
    expect(revUncertain.reason).toBe('sequence_uncertain');
    expect(revUncertain.suggestGuideReferral).toBe(true);
  });

  it('wipes all Feature 002 state cleanly in wipeWatchDataV2 without losing epoch bump', () => {
    const dirty: WatchState = {
      watchId: 'W-0001',
      stateEpoch: 2,
      navigationState: 'navigating',
      sosActive: false,
      activeSosAlertId: null,
      lowBatteryActive: false,
      outdatedRouteWarning: false,
      latestKnownServerRouteVersion: 1,
      position: { lat: 21.4225, lon: 39.8262 },
      headingDegrees: 0,
      batteryPct: 80,
      isConnected: true,
      dutyCycleMode: 'normal',
      storedRoutes: [],
      activeRouteId: null,
      syncedAtSimMs: baseMs,
      offRouteSinceSimMs: null,
      sosPressStartedSimMs: null,
      sosTriggeredSimMs: null,
      nextUplinkDueSimMs: baseMs + 300_000,
      seq: 1,
      offlineQueue: [],
      hasPilgrimData: true,
      journeyPlan: {
        journeyId: 'J-1',
        templateId: 'JT-UMRAH-01',
        pathwayType: 'umrah',
        packageId: DRAFT_HAJJ_UMRAH_PACKAGE.id,
        contentVersion: '1.0.0-draft',
        approvalStatus: 'draft_synthetic',
        prefLocale: 'ar',
        prefVolumePct: 80,
        prefDefaultVisualMode: 'simple_primary'
      },
      ritualState: createInitialRitualState('J-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE),
      assistantHistory: [{ id: 'A-1', query: 'test', outcome: 'ok', simTimestampMs: baseMs }],
      fieldIoTQueue: [
        {
          watchId: 'W-0001',
          clientEventId: 'E-1',
          stateEpoch: 2,
          simTimestampMs: baseMs,
          eventType: 'guide_referral',
          compactPayload: { journeyId: 'J-1' }
        }
      ],
      dualModeMapActive: 'on_demand_map'
    };

    const wiped = wipeWatchDataV2(dirty, 3);
    expect(wiped.stateEpoch).toBe(3);
    expect(wiped.hasPilgrimData).toBe(false);
    expect(wiped.journeyPlan).toBeNull();
    expect(wiped.ritualState).toBeNull();
    expect(wiped.assistantHistory).toEqual([]);
    expect(wiped.fieldIoTQueue).toEqual([]);
    expect(wiped.dualModeMapActive).toBe('primary');
  });

  it('rejects not_sure and not_completed on an already-confirmed stage without polluting uncertainStageIds', () => {
    const init = createInitialRitualState('J-RECONFIRM', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE);
    const confirmed = confirmRitualStep(init, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', baseMs);
    expect(confirmed.allowed).toBe(true);
    expect(confirmed.state.confirmedStageIds).toEqual(['umrah_ihram']);

    const notSureAfter = confirmRitualStep(confirmed.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'not_sure', baseMs + 5000);
    expect(notSureAfter.allowed).toBe(false);
    expect(notSureAfter.reason).toBe('already_confirmed');
    expect(notSureAfter.suggestGuideReferral).toBe(true);
    expect(notSureAfter.state.confirmedStageIds).toEqual(['umrah_ihram']);
    expect(notSureAfter.state.uncertainStageIds).toEqual([]);

    const notCompletedAfter = confirmRitualStep(confirmed.state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'not_completed', baseMs + 6000);
    expect(notCompletedAfter.allowed).toBe(false);
    expect(notCompletedAfter.reason).toBe('already_confirmed');
    expect(notCompletedAfter.state.confirmedStageIds).toEqual(['umrah_ihram']);
  });
});
