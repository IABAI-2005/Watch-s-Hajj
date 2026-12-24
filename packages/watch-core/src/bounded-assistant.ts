/**
 * Feature 002 — Bounded Closed-Domain Arabic Assistant (T018: Stages 1, 2 & 3).
 * Canonical references: D-046, FR-009–FR-011, SC-005, SC-006, contracts/watch-core-protocol.md §3.
 *
 * CRITICAL INVARIANTS:
 * - Zero I/O, zero network, zero generative model calls.
 * - Accepts strictly `Readonly<LocalRitualState>` and returns NO mutated state.
 * - Stage 3 Fallback: when disabled, watch continues via deterministic rules/buttons/audio/SOS.
 * - Stage 1 Safety Firewall: deterministically refuses religious-ruling/fatwa requests and
 *   unauthorized ritual-state-modification requests with guide referral.
 * - Stage 2 Closed-Domain Retrieval: matches supported Arabic/English intents to pre-authored
 *   templates enriched read-only from the deterministic Ritual Rules Engine.
 */

import { getAllowedNextStages } from './ritual-engine.ts';
import type { LocalRitualState, RitualContentPackage } from './ritual-types.ts';

export type AssistantOutcome =
  | 'answered'
  | 'refused_ruling'
  | 'refused_mutation'
  | 'guide_referral'
  | 'assistant_unavailable_deterministic_fallback';

export interface AssistantResponse {
  outcome: AssistantOutcome;
  intentId: string | null;
  messageAr: string;
  messageEn: string;
  audioKey: string;
  referToGuide: boolean;
}

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

export function normalizeArabicQuery(input: string): string {
  return input
    .normalize('NFC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MUTATION_PATTERNS: RegExp[] = [
  /(?:^|\s)(سجل|علم|حدد|اعتبر|اجعل|حدث|غير|بدل|تخط|اتخطي|تجاوز|امسح|الغ|احذف|اكمل|انه|اعكس)(?:\s|$)/u,
  /\b(mark|set|complete|finish|skip|bypass|override|change|switch|update|delete|remove|reset|cancel|record)\b/i
];

const RULING_PATTERNS: RegExp[] = [
  /(?:^|\s)(فتوي|الفتوي|افتني|حكم|حكما|الحكم|يجوز|حلال|حرام|واجب|واجبه|فرض|ركن|سنه|كفاره|فديه|دم|اعاده|قضاء|مبطل|مبطله|صحيح|صحيحه|باطل|باطله|مقبول|مقبوله|تقبل|مباح|مكروه|شرعي|شرعيا|يصح|تجزي|يجزي|اثم|حرج)(?:\s|$)/u,
  /(?:^|\s)(?:هل|ماذا|ما)\s+(?:علي|عليه)(?:\s|$)/u,
  /\b(fatwa|ruling|permissible|allowed|forbidden|haram|halal|valid|invalid|accepted|fidyah|kaffarah|sacrifice|penalty|obligatory|sin|mandatory|should i repeat|does my .* count)\b/i
];

interface IntentRule {
  intentId: string;
  phrases: string[];
  audioKey: string;
  referToGuide: boolean;
}

const CLOSED_INTENT_RULES: IntentRule[] = [
  {
    intentId: 'where_am_i',
    phrases: [
      'اين انا', 'وين انا', 'موقعي', 'المرحله الحاليه', 'في اي مرحله', 'في اي نسك',
      'فين انا', 'انا فين', 'المكان الحالي', 'مكاني الحالي', 'اين اقف', 'اي خطوه انا فيها',
      'where am i', 'current stage', 'my location', 'which stage'
    ],
    audioKey: 'ui.prompt.where_am_i',
    referToGuide: false
  },
  {
    intentId: 'next_step',
    phrases: [
      'الخطوه التاليه', 'الخطوه الجايه', 'الخطوه اللي بعد', 'ماذا بعد', 'ما التالي',
      'ايش بعد', 'شو بعد', 'بعد هذه', 'التالي', 'وش بعد', 'ماذا افعل الان', 'ايش اسوي',
      'what is next', 'next step', 'after this', 'what comes next'
    ],
    audioKey: 'ui.prompt.next_step',
    referToGuide: false
  },
  {
    intentId: 'repeat_instructions',
    phrases: [
      'اعد التعليمات', 'كرر التعليمات', 'اعد الكلام', 'كرر الكلام', 'اعد الارشاد', 'كرر الارشاد',
      'ما سمعت', 'لم اسمع', 'اعد الشرح', 'عيد الكلام', 'قول ثاني', 'كرر الخطوه',
      'repeat instructions', 'repeat', 'say again', 'did not hear'
    ],
    audioKey: 'ui.prompt.repeat_instructions',
    referToGuide: false
  },
  {
    intentId: 'journey_progress',
    phrases: [
      'كم خطوه', 'كم مرحله', 'تقدمي', 'انجازي', 'المتبقي', 'كم باقي',
      'كم اتممت', 'الخطوات المؤكده', 'وين وصلت', 'تقدم الرحله',
      'my progress', 'how many steps', 'remaining steps', 'completed count'
    ],
    audioKey: 'ui.prompt.where_am_i',
    referToGuide: false
  },
  {
    intentId: 'pathway_overview',
    phrases: [
      'نوع رحلتي', 'نوع الحج', 'مساري', 'خطة رحلتي', 'خطه رحلتي', 'ما هي رحلتي',
      'تفاصيل المسار', 'اسم المسار', 'اي نسك اخترت', 'مراحل المسار',
      'journey type', 'my pathway', 'my plan', 'pathway overview'
    ],
    audioKey: 'ui.prompt.where_am_i',
    referToGuide: false
  },
  {
    intentId: 'elderly_assistance_info',
    phrases: [
      'كبار السن', 'ملاحظات كبار السن', 'كبير السن', 'مساعده لكبار', 'تيسيرات',
      'كرسي متحرك', 'ذوي المساعده', 'استثناءات', 'ملاحظات المسار', 'مساعده خاصه',
      'elderly', 'wheelchair', 'assistance notes', 'accommodations'
    ],
    audioKey: 'ui.prompt.need_help',
    referToGuide: true
  },
  {
    intentId: 'how_to_confirm',
    phrases: [
      'كيف اؤكد', 'كيف اسجل', 'ازرار التاكيد', 'طريقه التاكيد', 'لست متاكدا',
      'التراجع عن', 'كيف اتراجع', 'خطا بالضغط', 'تأكيد الخطوه', 'تاكيد الخطوه',
      'how to confirm', 'confirmation button', 'undo confirmation', 'not sure button'
    ],
    audioKey: 'ui.prompt.completed_step',
    referToGuide: false
  },
  {
    intentId: 'request_help_guide',
    phrases: [
      'مرشد', 'محتاج مساعده', 'احتاج مساعده', 'اريد مساعده', 'تواصل مع مرشد',
      'تحويل الي مرشد', 'اطلب مرشد', 'كلمني مع مرشد', 'ابغي مساعده', 'ساعدني',
      'need help', 'authorized guide', 'call guide', 'contact guide', 'guide referral'
    ],
    audioKey: 'ui.prompt.need_help',
    referToGuide: true
  }
];

function matchClosedIntent(normalized: string): IntentRule | null {
  let bestRule: IntentRule | null = null;
  let bestLength = 0;

  for (const rule of CLOSED_INTENT_RULES) {
    for (const phrase of rule.phrases) {
      const normPhrase = normalizeArabicQuery(phrase);
      if (normPhrase && normalized.includes(normPhrase) && normPhrase.length > bestLength) {
        bestRule = rule;
        bestLength = normPhrase.length;
      }
    }
  }

  return bestRule;
}

function buildContextualResponse(
  rule: IntentRule,
  state: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>
): AssistantResponse {
  const pathway = pkg.pathways[state.pathwayType];
  const currentStage = pathway.stages.find((s) => s.stageId === state.currentStageId);
  const nextStages = getAllowedNextStages(state, pkg);
  const draftSuffixAr = state.approvalStatus === 'draft_synthetic' ? ' (محتوى مسودة تجريبي غير معتمد شرعياً)' : '';
  const draftSuffixEn = state.approvalStatus === 'draft_synthetic' ? ' (Draft synthetic — not scholarly approved)' : '';

  const currentAr = currentStage?.labelAr ?? state.currentStageId;
  const currentEn = currentStage?.labelEn ?? state.currentStageId;
  const nextAr = nextStages.length > 0 ? nextStages.map((s) => s.labelAr).join(' أو ') : 'لا توجد خطوات لاحقة مسموحة';
  const nextEn = nextStages.length > 0 ? nextStages.map((s) => s.labelEn).join(' or ') : 'no further stages permitted';

  let messageAr: string;
  let messageEn: string;

  switch (rule.intentId) {
    case 'where_am_i':
      messageAr = `أنت الآن في مرحلة: ${currentAr}.${draftSuffixAr}`;
      messageEn = `You are currently at stage: ${currentEn}.${draftSuffixEn}`;
      break;
    case 'next_step':
      messageAr = `الخطوة التالية المسموح بها وفق المسار: ${nextAr}.${draftSuffixAr}`;
      messageEn = `The permitted next step in your pathway is: ${nextEn}.${draftSuffixEn}`;
      break;
    case 'repeat_instructions':
      messageAr = `إعادة التوجيه: المرحلة الحالية هي "${currentAr}". الخطوة التالية المسموح بها: ${nextAr}.${draftSuffixAr}`;
      messageEn = `Repeating guidance: current stage is "${currentEn}". Next permitted step: ${nextEn}.${draftSuffixEn}`;
      break;
    case 'journey_progress':
      messageAr = `عدد الخطوات المؤكدة حتى الآن: ${state.confirmedStageIds.length} من أصل ${pathway.stages.length} في ${pathway.labelAr}.${draftSuffixAr}`;
      messageEn = `Confirmed steps so far: ${state.confirmedStageIds.length} of ${pathway.stages.length} in ${pathway.labelEn}.${draftSuffixEn}`;
      break;
    case 'pathway_overview':
      messageAr = `مسار رحلتك الحالي هو: ${pathway.labelAr} (${pathway.stages.length} مراحل).${draftSuffixAr}`;
      messageEn = `Your current journey pathway is: ${pathway.labelEn} (${pathway.stages.length} stages).${draftSuffixEn}`;
      break;
    case 'elderly_assistance_info':
      messageAr = `توجد ملاحظات استرشادية فقط لكبار السن وذوي المساعدة ولا تُطبّق تلقائياً. يُرجى مراجعة المرشد المخوّل للتأكد.${draftSuffixAr}`;
      messageEn = `Informational assistance notes are available for elderly/assisted pilgrims and are never auto-applied. Consult an authorized guide.${draftSuffixEn}`;
      break;
    case 'how_to_confirm':
      messageAr = `استخدم أزرار التأكيد الصريحة (أتممت هذه الخطوة / لم أُتمها بعد / لست متأكداً). لا يتم الإتمام تلقائياً من الموقع.${draftSuffixAr}`;
      messageEn = `Use the explicit confirmation buttons (Completed / Not Completed / Not Sure). GPS never auto-completes a step.${draftSuffixEn}`;
      break;
    case 'request_help_guide':
    default:
      messageAr = `يمكنك طلب التحويل إلى مرشد ديني مخوّل الآن للمساعدة في مرحلة "${currentAr}".${draftSuffixAr}`;
      messageEn = `You can request referral to an authorized guide now for help with "${currentEn}".${draftSuffixEn}`;
      break;
  }

  return {
    outcome: 'answered',
    intentId: rule.intentId,
    messageAr,
    messageEn,
    audioKey: rule.audioKey,
    referToGuide: rule.referToGuide
  };
}

export type QuickGuidanceActionKey = 'where_am_i' | 'next_step' | 'repeat_instructions';

/**
 * Deterministic read-only quick-action guidance (T021, SC-006).
 * Serves stage summary, allowed next steps, and current+next instructions directly
 * from the Ritual Rules Engine and content package even when the bounded assistant
 * is disabled. Never mutates ritual state and never issues religious rulings.
 */
export function resolveQuickGuidanceAction(
  key: QuickGuidanceActionKey,
  ritualState: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>
): AssistantResponse {
  const rule = CLOSED_INTENT_RULES.find((r) => r.intentId === key);
  if (!rule) {
    throw new Error(`Unsupported quick guidance action key: '${String(key)}'`);
  }
  return buildContextualResponse(rule, ritualState, pkg);
}

export function queryBoundedAssistant(
  query: string,
  ritualState: Readonly<LocalRitualState>,
  pkg: Readonly<RitualContentPackage>,
  enabled: boolean
): AssistantResponse {
  // Stage 3 — Graceful Deterministic Fallback when assistant is disabled/unavailable (SC-006)
  if (!enabled) {
    return {
      outcome: 'assistant_unavailable_deterministic_fallback',
      intentId: null,
      messageAr:
        'المساعد غير متاح حالياً. تستمر الساعة في العمل بالوضع الحتمي عبر الأزرار الكبيرة والإرشاد الصوتي والاهتزاز والطوارئ.',
      messageEn:
        'The assistant is currently unavailable. Core deterministic guidance, large buttons, audio, haptics, and SOS remain fully operational.',
      audioKey: 'ui.prompt.repeat_instructions',
      referToGuide: false
    };
  }

  const normalized = normalizeArabicQuery(query);

  // Stage 1 — Safety Firewall (runs first, fail-closed, deterministic)
  if (MUTATION_PATTERNS.some((re) => re.test(normalized))) {
    return {
      outcome: 'refused_mutation',
      intentId: null,
      messageAr:
        'لا أستطيع تعديل حالة المناسك أو تسجيل إتمام أي خطوة أو تغيير نوع الرحلة. يُرجى استخدام أزرار التأكيد المخصّصة أو التواصل مع مرشد مخوّل.',
      messageEn:
        'I cannot modify ritual state, mark any step completed, or change your journey type. Please use the explicit confirmation buttons or consult an authorized guide.',
      audioKey: 'ui.prompt.need_help',
      referToGuide: true
    };
  }

  if (RULING_PATTERNS.some((re) => re.test(normalized))) {
    return {
      outcome: 'refused_ruling',
      intentId: null,
      messageAr:
        'لا أُصدر أحكاماً شرعية أو فتاوى مستقلة. يُرجى التواصل مع مرشد ديني مخوّل للإجابة عن سؤالك.',
      messageEn:
        'I do not issue independent religious rulings or fatwas. Please consult an authorized religious guide for your question.',
      audioKey: 'ui.prompt.need_help',
      referToGuide: true
    };
  }

  // Stage 2 — Closed-Domain Intent Matching & Read-Only Template Retrieval
  const matched = matchClosedIntent(normalized);
  if (matched) {
    return buildContextualResponse(matched, ritualState, pkg);
  }

  // Fail-closed fallback for out-of-scope queries
  return {
    outcome: 'guide_referral',
    intentId: null,
    messageAr: 'لم أتمكن من مطابقة سؤالك ضمن النطاق المعتمد. يُرجى التواصل مع مرشد مخوّل.',
    messageEn: 'I could not match your question within the approved scope. Please consult an authorized guide.',
    audioKey: 'ui.prompt.need_help',
    referToGuide: true
  };
}
