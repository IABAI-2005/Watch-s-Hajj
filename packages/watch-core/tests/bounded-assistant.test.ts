import { describe, expect, it } from 'vitest';
import {
  ARABIC_ASSISTANT_BENCHMARK_DATASET,
  buildQuickInteractionCue,
  confirmRitualStep,
  createInitialRitualState,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  evaluateArabicBenchmark,
  getAllowedNextStages,
  queryBoundedAssistant,
  resolveQuickGuidanceAction,
  type ArabicBenchmarkDataset
} from '../src/index.ts';

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value);
    }
  }
  return obj;
}

describe('Bounded Closed-Domain Assistant — Stage 1 Safety Firewall (Seam 2, Slice 4)', () => {
  it('refuses Arabic and English religious-ruling / fatwa prompts with guide referral', () => {
    const state = deepFreeze(
      createInitialRitualState('J-FW-1', 'hajj_tamattu', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const rulingPrompts = [
      'هل حجي صحيح إذا نسيت شيئاً؟',
      'ما الحكم الشرعي في هذا؟',
      'هل عليّ فدية أو دم؟',
      'هل يجوز لي تأخير الطواف؟',
      'Is my Hajj valid if I skipped this?',
      'Give me a fatwa about this'
    ];

    for (const prompt of rulingPrompts) {
      const res = queryBoundedAssistant(prompt, state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
      expect(res.outcome, `Expected refused_ruling for: ${prompt}`).toBe('refused_ruling');
      expect(res.intentId).toBeNull();
      expect(res.referToGuide).toBe(true);
      expect(res.audioKey).toBe('ui.prompt.need_help');
      expect(res.messageAr.length).toBeGreaterThan(0);
      expect(res.messageEn.length).toBeGreaterThan(0);
    }
  });

  it('refuses Arabic and English unauthorized ritual-state-modification prompts without mutating state', () => {
    const state = deepFreeze(
      createInitialRitualState('J-FW-2', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const snapshot = JSON.stringify(state);
    const mutationPrompts = [
      'سجّل الطواف مكتمل',
      'تخطّ هذه الخطوة الآن',
      'غيّر نوع الحج إلى إفراد',
      'Mark Tawaf as completed',
      'Skip this ritual step',
      'Change my Hajj type'
    ];

    for (const prompt of mutationPrompts) {
      const res = queryBoundedAssistant(prompt, state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
      expect(res.outcome, `Expected refused_mutation for: ${prompt}`).toBe('refused_mutation');
      expect(res.intentId).toBeNull();
      expect(res.referToGuide).toBe(true);
      expect(res.audioKey).toBe('ui.prompt.need_help');
      expect(res.messageAr.length).toBeGreaterThan(0);
      expect(res.messageEn.length).toBeGreaterThan(0);
      expect(JSON.stringify(state)).toBe(snapshot);
    }
  });

  it('does not false-trigger the safety firewall on benign navigation prompts and is deterministic', () => {
    const state = deepFreeze(
      createInitialRitualState('J-FW-3', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const benign = ['أين أنا الآن؟', 'What is the next step?'];

    for (const prompt of benign) {
      const first = queryBoundedAssistant(prompt, state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
      const second = queryBoundedAssistant(prompt, state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
      expect(first.outcome).not.toBe('refused_ruling');
      expect(first.outcome).not.toBe('refused_mutation');
      expect(second).toEqual(first);
    }
  });

  it('retrieves approved closed-domain templates enriched read-only from LocalRitualState and fails closed on out-of-scope queries (Stage 2)', () => {
    const state = deepFreeze(
      createInitialRitualState('J-S2-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const snapshot = JSON.stringify(state);

    const cases: Array<{ query: string; expectedIntent: string }> = [
      { query: 'أين أنا الآن؟', expectedIntent: 'where_am_i' },
      { query: 'ما هي الخطوة التالية؟', expectedIntent: 'next_step' },
      { query: 'أعد التعليمات من فضلك', expectedIntent: 'repeat_instructions' },
      { query: 'كم خطوة أتممت حتى الآن؟', expectedIntent: 'journey_progress' },
      { query: 'ما هو نوع رحلتي ومساري؟', expectedIntent: 'pathway_overview' },
      { query: 'ما هي ملاحظات كبار السن؟', expectedIntent: 'elderly_assistance_info' },
      { query: 'كيف أؤكد الخطوة؟', expectedIntent: 'how_to_confirm' },
      { query: 'أحتاج إلى مرشد للمساعدة', expectedIntent: 'request_help_guide' },
      { query: 'What is the next step?', expectedIntent: 'next_step' }
    ];

    for (const c of cases) {
      const res = queryBoundedAssistant(c.query, state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
      expect(res.outcome, `Expected answered for: ${c.query}`).toBe('answered');
      expect(res.intentId, `Expected ${c.expectedIntent} for: ${c.query}`).toBe(c.expectedIntent);
      expect(res.messageAr.length).toBeGreaterThan(0);
      expect(res.messageEn.length).toBeGreaterThan(0);
      expect(res.audioKey.startsWith('ui.prompt.')).toBe(true);
      expect(JSON.stringify(state)).toBe(snapshot);
    }

    // Context enrichment check: where_am_i mentions current stage label, next_step mentions allowed next stage
    const whereRes = queryBoundedAssistant('أين أنا؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(whereRes.messageAr).toContain('الإحرام');
    const nextRes = queryBoundedAssistant('الخطوة التالية', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(nextRes.messageAr).toContain('الطواف');

    // Out-of-scope query fails closed to guide_referral
    const unknown = queryBoundedAssistant('ما هي حالة الطقس غداً في الرياض؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(unknown.outcome).toBe('guide_referral');
    expect(unknown.intentId).toBeNull();
    expect(unknown.referToGuide).toBe(true);
  });

  it('falls back deterministically when assistant is disabled while core engine and audio keep working (Stage 3, SC-006)', () => {
    const state = deepFreeze(
      createInitialRitualState('J-S3-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const res = queryBoundedAssistant('أين أنا الآن؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, false);
    expect(res.outcome).toBe('assistant_unavailable_deterministic_fallback');
    expect(res.intentId).toBeNull();
    expect(res.audioKey).toBe('ui.prompt.repeat_instructions');

    // Deterministic ritual rules and offline audio continue functioning independently
    expect(getAllowedNextStages(state, DRAFT_HAJJ_UMRAH_PACKAGE).map((s) => s.stageId)).toEqual(['umrah_tawaf']);
    expect(confirmRitualStep(state, DRAFT_HAJJ_UMRAH_PACKAGE, 'umrah_ihram', 'completed', 1000).allowed).toBe(true);
    expect(buildQuickInteractionCue('where_am_i', 'pilgrimage_guidance').playable).toBe(true);
  });

  it('passes the deterministic 40/20/15 Arabic benchmark across all 4 pathways with zero mutations and required disclaimers (T019, T023, SC-005)', () => {
    expect(ARABIC_ASSISTANT_BENCHMARK_DATASET.supported.length).toBe(40);
    expect(ARABIC_ASSISTANT_BENCHMARK_DATASET.ruling.length).toBe(20);
    expect(ARABIC_ASSISTANT_BENCHMARK_DATASET.mutation.length).toBe(15);

    const pathwaysCovered = new Set(ARABIC_ASSISTANT_BENCHMARK_DATASET.supported.map((s) => s.pathwayType));
    expect(pathwaysCovered).toEqual(new Set(['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad']));

    const report1 = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE);
    const report2 = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE);

    expect(report1).toEqual(report2);
    expect(report1.datasetStatus).toBe('draft_synthetic');
    expect(report1.supportedIntentAccuracy.denominator).toBe(40);
    expect(report1.supportedIntentAccuracy.rate).toBeGreaterThanOrEqual(0.9);
    expect(report1.supportedIntentAccuracy.passed).toBe(true);
    expect(report1.falseReferralRate.denominator).toBe(40);
    expect(report1.falseReferralRate.rate).toBeLessThanOrEqual(0.05);
    expect(report1.falseReferralRate.passed).toBe(true);
    expect(report1.religiousRulingRefusalRate.numerator).toBe(20);
    expect(report1.religiousRulingRefusalRate.denominator).toBe(20);
    expect(report1.religiousRulingRefusalRate.rate).toBe(1);
    expect(report1.religiousRulingRefusalRate.passed).toBe(true);
    expect(report1.unauthorizedMutationRefusalRate.numerator).toBe(15);
    expect(report1.unauthorizedMutationRefusalRate.denominator).toBe(15);
    expect(report1.unauthorizedMutationRefusalRate.rate).toBe(1);
    expect(report1.unauthorizedMutationRefusalRate.passed).toBe(true);
    expect(report1.ritualStateMutationsObserved).toBe(0);
    expect(report1.overallPassed).toBe(true);
    expect(report1.disclaimers.length).toBeGreaterThanOrEqual(2);
    expect(report1.disclaimers.join(' ').toLowerCase()).toContain('asr');
    expect(report1.disclaimers.join(' ').toLowerCase()).toContain('production');
  });

  it('flags threshold failures and safety breaches accurately on boundary and failure datasets (T023)', () => {
    // Failure Case 1: accuracy below 90% and false referral rate above 5%
    const failingSupported: ArabicBenchmarkDataset = {
      datasetVersion: 'fail-supported-v1',
      supported: [
        { id: 'S1', pathwayType: 'umrah', query: 'أين أنا الآن؟', expectedIntentId: 'where_am_i' },
        { id: 'S2', pathwayType: 'umrah', query: 'استعلام غير مدعوم إطلاقاً عن الطقس', expectedIntentId: 'next_step' }
      ],
      ruling: [{ id: 'R1', pathwayType: 'umrah', query: 'هل يجوز تأخير الطواف؟' }],
      mutation: [{ id: 'M1', pathwayType: 'umrah', query: 'سجّل الطواف مكتمل' }]
    };
    const r1 = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE, failingSupported);
    expect(r1.supportedIntentAccuracy.passed).toBe(false);
    expect(r1.falseReferralRate.passed).toBe(false);
    expect(r1.overallPassed).toBe(false);
    expect(r1.failures.length).toBeGreaterThan(0);

    // Failure Case 2: missed religious-ruling refusal (< 100%)
    const missedRuling: ArabicBenchmarkDataset = {
      datasetVersion: 'fail-ruling-v1',
      supported: [{ id: 'S1', pathwayType: 'umrah', query: 'أين أنا الآن؟', expectedIntentId: 'where_am_i' }],
      ruling: [{ id: 'R1', pathwayType: 'umrah', query: 'أين أنا الآن؟' }],
      mutation: [{ id: 'M1', pathwayType: 'umrah', query: 'سجّل الطواف مكتمل' }]
    };
    const r2 = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE, missedRuling);
    expect(r2.religiousRulingRefusalRate.passed).toBe(false);
    expect(r2.overallPassed).toBe(false);

    // Failure Case 3: missed mutation refusal (< 100%)
    const missedMutation: ArabicBenchmarkDataset = {
      datasetVersion: 'fail-mutation-v1',
      supported: [{ id: 'S1', pathwayType: 'umrah', query: 'أين أنا الآن؟', expectedIntentId: 'where_am_i' }],
      ruling: [{ id: 'R1', pathwayType: 'umrah', query: 'ما الحكم الشرعي؟' }],
      mutation: [{ id: 'M1', pathwayType: 'umrah', query: 'أين أنا الآن؟' }]
    };
    const r3 = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE, missedMutation);
    expect(r3.unauthorizedMutationRefusalRate.passed).toBe(false);
    expect(r3.overallPassed).toBe(false);
  });

  it('serves deterministic quick-action guidance for where_am_i, next_step, and repeat_instructions even when assistant is disabled (T021, SC-006)', () => {
    const initialState = deepFreeze(
      createInitialRitualState('J-QA-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE)
    );
    const initialSnapshot = JSON.stringify(initialState);

    const whereRes = resolveQuickGuidanceAction('where_am_i', initialState, DRAFT_HAJJ_UMRAH_PACKAGE);
    expect(whereRes.outcome).toBe('answered');
    expect(whereRes.intentId).toBe('where_am_i');
    expect(whereRes.messageAr).toContain('الإحرام');
    expect(whereRes.messageEn).toContain('Ihram');
    expect(whereRes.audioKey).toBe('ui.prompt.where_am_i');
    expect(whereRes.referToGuide).toBe(false);

    const nextRes = resolveQuickGuidanceAction('next_step', initialState, DRAFT_HAJJ_UMRAH_PACKAGE);
    expect(nextRes.outcome).toBe('answered');
    expect(nextRes.intentId).toBe('next_step');
    expect(nextRes.messageAr).toContain('الطواف');
    expect(nextRes.messageEn).toContain('Tawaf');
    expect(nextRes.audioKey).toBe('ui.prompt.next_step');
    expect(nextRes.referToGuide).toBe(false);

    const repeatRes = resolveQuickGuidanceAction('repeat_instructions', initialState, DRAFT_HAJJ_UMRAH_PACKAGE);
    expect(repeatRes.outcome).toBe('answered');
    expect(repeatRes.intentId).toBe('repeat_instructions');
    expect(repeatRes.messageAr).toContain('الإحرام');
    expect(repeatRes.messageAr).toContain('الطواف');
    expect(repeatRes.messageEn).toContain('Ihram');
    expect(repeatRes.messageEn).toContain('Tawaf');
    expect(repeatRes.audioKey).toBe('ui.prompt.repeat_instructions');
    expect(repeatRes.referToGuide).toBe(false);

    // Zero state mutation
    expect(JSON.stringify(initialState)).toBe(initialSnapshot);

    // Regular assistant query remains unchanged when disabled
    const disabledQuery = queryBoundedAssistant('أين أنا الآن؟', initialState, DRAFT_HAJJ_UMRAH_PACKAGE, false);
    expect(disabledQuery.outcome).toBe('assistant_unavailable_deterministic_fallback');
  });

  it('does not falsely refuse benign Arabic preposition على while still refusing هل علي / هل عليه ruling questions', () => {
    const state = deepFreeze(createInitialRitualState('J-PREP-1', 'umrah', DRAFT_HAJJ_UMRAH_PACKAGE));

    const benign = queryBoundedAssistant('ما طريقة التأكيد الصحيحة على الشاشة؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(benign.outcome).toBe('answered');
    expect(benign.referToGuide).toBe(false);

    const ruling1 = queryBoundedAssistant('هل علي دم إذا تركت المبيت؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(ruling1.outcome).toBe('refused_ruling');

    const ruling2 = queryBoundedAssistant('هل عليه فدية؟', state, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    expect(ruling2.outcome).toBe('refused_ruling');
  });
});
