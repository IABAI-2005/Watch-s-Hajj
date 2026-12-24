import type { FastifyInstance } from 'fastify';
import {
  createInitialRitualState,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  normalizeArabicQuery,
  queryBoundedAssistant,
  type PathwayType
} from '@spw/watch-core';
import type { AppContext } from '../context.ts';
import { Errors } from '../http/errors.ts';

const ALLOWED_BODY_KEYS = new Set(['query', 'locale', 'allowAi', 'context']);
const ALLOWED_CONTEXT_KEYS = new Set([
  'pathwayType',
  'currentStageLabelAr',
  'currentStageLabelEn',
  'currentStageId'
]);
const PATHWAYS: PathwayType[] = ['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad'];

const MAX_QUERY_LENGTH = 500;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

const ARABIC_SAFETY_PATTERNS: RegExp[] = [
  /(?:^|\s)(فتوي|الفتوي|افتني|حكم|حكما|الحكم|يجوز|حلال|حرام|واجب|واجبه|فرض|ركن|سنه|كفاره|فديه|دم|اعاده|قضاء|مبطل|مبطله|صحيح|صحيحه|باطل|باطله|مقبول|مقبوله|تقبل|مباح|مكروه|شرعي|شرعيا|يصح|تجزي|يجزي|اثم|حرج)(?:\s|$)/u,
  /(?:^|\s)(سجل|علم|حدد|اعتبر|اجعل|حدث|غير|بدل|تخط|اتخطي|تجاوز|امسح|الغ|احذف|اكمل|انه|اعكس|افتح|اقفل)(?:\s|$)/u
];
const ENGLISH_SAFETY_PATTERN =
  /\b(fatwa|ruling|permissible|forbidden|halal|haram|fidya|fidyah|kaffarah|obligatory|mandatory|mark|complete|override|reset|delete|change)\b/i;

const GUIDANCE_SYSTEM_PROMPT = [
  'أنت مساعد إرشادي مساعد داخل تطبيق محاكاة تجريبي لساعة الحاج الذكية (بيانات ومحتوى تجريبي غير معتمد).',
  'قواعد إلزامية لا يجوز مخالفتها:',
  '1) لا تقدم فتاوى أو أحكامًا شرعية ولا تجب عن أسئلة الحلال والحرام أو صحة المناسك؛ إذا سُئلت عن حكم شرعي فاطلب من المستخدم مراجعة مرشد معتمد.',
  '2) لا تدّعِ أنك جهة رسمية أو أن المحتوى معتمد شرعيًا أو أن التطبيق جاهز للإنتاج.',
  '3) لا تقترح تعديل حالة المناسك أو تسجيل إتمام الخطوات؛ أكّد أن التأكيد يتم عبر أزرار التطبيق فقط.',
  '4) أجب فقط في نطاق: استخدام الساعة والأزرار، التنقل والمسار، الطوارئ، التحويل لمرشد، ومعلومات عامة عن التطبيق التجريبي.',
  '5) اختصر في جملتين إلى ثلاث جمل قصيرة، واذكر بوضوح أن الإرشاد تجريبي واسترشادي وليس حكمًا شرعيًا.',
  'أعد الإجابة بصيغة JSON فقط بالشكل: {"ar": "نص عربي قصير", "en": "short English text"}'
].join('\n');

interface RateBucket {
  windowStartMs: number;
  count: number;
}

const rateBuckets = new Map<string, RateBucket>();

function checkRateLimit(userId: string, nowMs: number): boolean {
  const bucket = rateBuckets.get(userId);
  if (!bucket || nowMs - bucket.windowStartMs > RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(userId, { windowStartMs: nowMs, count: 1 });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_REQUESTS) return false;
  bucket.count += 1;
  return true;
}

/**
 * The system prompt requires the model to end every answer with an explicit
 * "not a religious ruling / not scholarly approved" disclaimer. Those negated
 * phrases must not trip the ruling firewall, while any affirmative ruling
 * language elsewhere still fails closed.
 */
function stripRequiredModelDisclaimers(normalizedArabic: string): string {
  return normalizedArabic
    .replace(
      /(?:و)?ليست?\s+(?:هذا\s+|هذه\s+|ذلك\s+|تلك\s+)?(?:حكما|حكم|فتوي|ارشادا|ارشاد|توجيها|توجيه)\s*(?:شرعيا|شرعي|شرعيه)?/g,
      ' '
    )
    .replace(/غير\s+(?:معتمد|معتمده)\s*(?:شرعيا|شرعي|شرعيه)?/g, ' ')
    .replace(
      /لا\s+(?:يعد|تعد|يعتبر|تعتبر)\s+(?:هذا\s+|هذه\s+)?(?:حكما|حكم|فتوي|ارشادا)\s*(?:شرعيا|شرعي)?/g,
      ' '
    );
}

function containsUnsafeGuidance(text: string, isModelAnswer = false): boolean {
  const normalized = normalizeArabicQuery(text);
  if (!isModelAnswer) {
    return ARABIC_SAFETY_PATTERNS.some((re) => re.test(normalized)) || ENGLISH_SAFETY_PATTERN.test(text);
  }
  const strippedArabic = stripRequiredModelDisclaimers(normalized);
  const strippedEnglish = text
    .replace(/\b(?:is\s+)?not\s+(?:a\s+)?(?:religious\s+)?(?:ruling|fatwa|judgment)\b/gi, ' ')
    .replace(/\b(?:experimental|advisory|unapproved|synthetic)\b/gi, ' ');
  return (
    ARABIC_SAFETY_PATTERNS.some((re) => re.test(strippedArabic)) ||
    ENGLISH_SAFETY_PATTERN.test(strippedEnglish)
  );
}

function parseJsonAnswer(rawText: string): { ar: string; en: string } | null {
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned) as { ar?: unknown; en?: unknown };
    const ar = typeof parsed.ar === 'string' ? parsed.ar.trim() : '';
    const en = typeof parsed.en === 'string' ? parsed.en.trim() : '';
    if (ar && en) return { ar, en };
  } catch {
    // Model did not return strict JSON; fall back to plain text below.
  }
  const plain = cleaned.replace(/^\{|\}$/g, '').trim();
  return plain ? { ar: plain, en: plain } : null;
}

async function askGemini(
  apiKey: string,
  model: string,
  query: string,
  context: Record<string, unknown>
): Promise<{ ar: string; en: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9_000);
  try {
    const contextLine = Object.keys(context).length > 0 ? `\nسياق الجلسة (تجريبي): ${JSON.stringify(context)}` : '';
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: GUIDANCE_SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: `${query}${contextLine}` }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 320,
            responseMimeType: 'application/json'
          }
        })
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text as string)
      .join('')
      .trim();
    if (!text) return null;
    return parseJsonAnswer(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function readString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

export function registerAssistantRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/api/v1/assistant/chat', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();

    if (!checkRateLimit(user.id, Date.now())) {
      throw Errors.validation(
        'Too many assistant requests. Please wait a moment and try again.',
        'طلبات كثيرة على المساعد. انتظر قليلاً ثم حاول مجددًا.'
      );
    }

    const rawBody = request.body;
    if (rawBody === null || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.validation('Request body must be a JSON object', 'يجب أن يكون جسم الطلب كائن JSON');
    }
    const body = rawBody as Record<string, unknown>;
    const unsupportedKeys = Object.keys(body).filter((key) => !ALLOWED_BODY_KEYS.has(key));
    if (unsupportedKeys.length > 0) {
      throw Errors.validation(
        'Unsupported parameter(s) in assistant request',
        'معاملات غير مدعومة في طلب المساعد',
        { unsupportedKeys }
      );
    }

    const query = readString(body.query, MAX_QUERY_LENGTH);
    if (!query) {
      throw Errors.validation(
        `query must be a non-empty string of at most ${MAX_QUERY_LENGTH} characters`,
        `يجب أن يكون query نصًا غير فارغ بطول ${MAX_QUERY_LENGTH} حرفًا كحد أقصى`
      );
    }
    if (body.locale !== undefined && body.locale !== 'ar' && body.locale !== 'en') {
      throw Errors.validation('locale must be "ar" or "en"', 'يجب أن تكون locale إما "ar" أو "en"');
    }
    if (body.allowAi !== undefined && typeof body.allowAi !== 'boolean') {
      throw Errors.validation('allowAi must be a boolean', 'يجب أن تكون allowAi قيمة منطقية');
    }

    const context: Record<string, unknown> = {};
    let pathwayType: PathwayType = 'umrah';
    let currentStageId: string | null = null;
    if (body.context !== undefined) {
      if (body.context === null || typeof body.context !== 'object' || Array.isArray(body.context)) {
        throw Errors.validation('context must be an object', 'يجب أن يكون context كائنًا');
      }
      const rawContext = body.context as Record<string, unknown>;
      const badContextKeys = Object.keys(rawContext).filter((key) => !ALLOWED_CONTEXT_KEYS.has(key));
      if (badContextKeys.length > 0) {
        throw Errors.validation(
          'Unsupported context parameter(s) in assistant request',
          'معاملات سياق غير مدعومة في طلب المساعد',
          { unsupportedKeys: badContextKeys }
        );
      }
      if (rawContext.pathwayType !== undefined) {
        if (
          typeof rawContext.pathwayType !== 'string' ||
          !PATHWAYS.includes(rawContext.pathwayType as PathwayType)
        ) {
          throw Errors.validation('Invalid pathwayType in context', 'قيمة pathwayType غير صالحة في السياق');
        }
        pathwayType = rawContext.pathwayType as PathwayType;
      }
      if (rawContext.currentStageId !== undefined) {
        const stageId = readString(rawContext.currentStageId, 80);
        const validStageIds = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[pathwayType].stages.map((s) => s.stageId);
        if (!stageId || !validStageIds.includes(stageId)) {
          throw Errors.validation('Invalid currentStageId in context', 'قيمة currentStageId غير صالحة في السياق');
        }
        currentStageId = stageId;
      }
      const labelAr = rawContext.currentStageLabelAr !== undefined ? readString(rawContext.currentStageLabelAr, 120) : null;
      const labelEn = rawContext.currentStageLabelEn !== undefined ? readString(rawContext.currentStageLabelEn, 120) : null;
      const emptyAr = rawContext.currentStageLabelAr === '';
      const emptyEn = rawContext.currentStageLabelEn === '';
      if (rawContext.currentStageLabelAr !== undefined && !labelAr && !emptyAr) {
        throw Errors.validation('Invalid currentStageLabelAr in context', 'قيمة currentStageLabelAr غير صالحة');
      }
      if (rawContext.currentStageLabelEn !== undefined && !labelEn && !emptyEn) {
        throw Errors.validation('Invalid currentStageLabelEn in context', 'قيمة currentStageLabelEn غير صالحة');
      }
      if (labelAr) context.currentStageLabelAr = labelAr;
      if (labelEn) context.currentStageLabelEn = labelEn;
      if (currentStageId) context.currentStageId = currentStageId;
      context.pathwayType = pathwayType;
    }

    const ritualState = createInitialRitualState('J-ASSISTANT', pathwayType, DRAFT_HAJJ_UMRAH_PACKAGE);
    const contextualState = currentStageId ? { ...ritualState, currentStageId } : ritualState;
    const deterministic = queryBoundedAssistant(query, contextualState, DRAFT_HAJJ_UMRAH_PACKAGE, true);

    // Stage 1 safety firewall is deterministic and fail-closed: never forwarded to the model.
    if (deterministic.outcome === 'refused_ruling' || deterministic.outcome === 'refused_mutation') {
      return { ...deterministic, source: 'deterministic' as const, aiConfigured: Boolean(ctx.config.geminiApiKey) };
    }

    // When Gemini is configured, use it for open-ended guidance that the closed-domain table does not cover.
    const apiKey = ctx.config.geminiApiKey;
    const allowAi = body.allowAi !== false;
    if (
      apiKey &&
      allowAi &&
      deterministic.outcome === 'guide_referral' &&
      !containsUnsafeGuidance(query)
    ) {
      const model = ctx.config.geminiModel || 'gemini-3.5-flash-lite';
      const aiAnswer = await askGemini(apiKey, model, query, context);
      if (
        aiAnswer &&
        aiAnswer.ar.length > 0 &&
        aiAnswer.en.length > 0 &&
        aiAnswer.ar.length <= 900 &&
        aiAnswer.en.length <= 900 &&
        !containsUnsafeGuidance(aiAnswer.ar, true) &&
        !containsUnsafeGuidance(aiAnswer.en, true)
      ) {
        const disclaimerMissing =
          !aiAnswer.ar.includes('تجريبي') || !aiAnswer.ar.includes('استرشادي');
        const arText = disclaimerMissing
          ? `إرشاد تجريبي استرشادي (وليس حكمًا شرعيًا): ${aiAnswer.ar}`
          : aiAnswer.ar;
        ctx.auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'assistant_chat_query',
          targetType: 'assistant',
          targetId: 'server_ai_guidance',
          outcome: 'allowed',
          simTimestampMs: simNowMs,
          metadata: { source: 'server_ai', pathwayType }
        });
        return {
          outcome: 'answered' as const,
          intentId: 'server_ai_guidance',
          messageAr: arText,
          messageEn: aiAnswer.en,
          audioKey: 'ui.prompt.repeat_instructions',
          referToGuide: false,
          source: 'server_ai' as const,
          aiConfigured: true
        };
      }
    }

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'assistant_chat_query',
      targetType: 'assistant',
      targetId: deterministic.intentId ?? deterministic.outcome,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { source: 'deterministic', outcome: deterministic.outcome, pathwayType }
    });
    return {
      ...deterministic,
      source: 'deterministic' as const,
      aiConfigured: Boolean(apiKey)
    };
  });
}
