import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUp,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  Wifi,
  WifiOff,
  BatteryWarning,
  AlertTriangle,
  Volume2,
  Vibrate,
  RefreshCw,
  MapPin,
  HelpCircle,
  UserCheck,
  Repeat,
  Compass,
  Mic,
  Bot,
  Watch,
  ShieldAlert,
  Sparkles,
  Loader2,
  Map as MapIcon
} from 'lucide-react';
import {
  applyCommand,
  applyServerSyncHints,
  buildQuickInteractionCue,
  closeOnDemandMap,
  confirmRitualStep,
  createInitialDualModeMapRuntime,
  createInitialRitualState,
  DEFAULT_RITUAL_CORRECTION_WINDOW_MS,
  DEFAULT_WATCH_THRESHOLDS,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  evaluateContextualSignals,
  evaluateDualModeMapIdle,
  getAllowedNextStages,
  getPrimaryDisplayStatus,
  openOnDemandMap,
  queryBoundedAssistant,
  recordMapInteraction,
  releaseOrEvaluateSosPress,
  resolveOfflineAudioCue,
  resolveQuickGuidanceAction,
  reverseLastConfirmation,
  setWatchDualModeMap,
  startSosPress,
  tickWatch,
  type AssistantResponse,
  type AudioCuePlan,
  type ConfirmationChoice,
  type DualModeMapRuntime,
  type FieldIoTPacket,
  type GuidanceCue,
  type LocalRitualState,
  type LoRaPayload,
  type PathwayType,
  type QuickInteractionKey,
  type UplinkResponse,
  type WatchState
} from '@spw/watch-core';
import { apiFetch, ApiError } from '../api/client.ts';
import type { ClockState } from '../components/SimClockBar.tsx';
import { RitualGuidancePanel } from '../components/RitualGuidancePanel.tsx';
import { OfflineMapView } from '../components/OfflineMapView.tsx';
import { GuidedPilgrimJourney } from '../components/GuidedPilgrimJourney.tsx';

type ServerAssistantReply = AssistantResponse & { source?: 'deterministic' | 'server_ai'; aiConfigured?: boolean };

const STORAGE_KEY = 'spw_virtual_watch_state_v1';
const RITUAL_STORAGE_KEY = 'spw_virtual_watch_ritual_v2';

const PATHWAY_OPTIONS: PathwayType[] = ['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad'];

const SIMULATED_VOICE_PHRASES: Array<{ id: string; label: string; phrase: string; category: 'supported' | 'ruling' | 'mutation' }> = [
  { id: 'sim-where', label: 'أين أنا الآن؟', phrase: 'أين أنا الآن؟', category: 'supported' },
  { id: 'sim-next', label: 'ما هي الخطوة التالية؟', phrase: 'ما هي الخطوة التالية؟', category: 'supported' },
  { id: 'sim-repeat', label: 'أعد التعليمات من فضلك', phrase: 'أعد التعليمات من فضلك', category: 'supported' },
  { id: 'sim-help', label: 'أحتاج مساعدة من مرشد', phrase: 'أحتاج مساعدة من مرشد', category: 'supported' },
  { id: 'sim-ruling', label: 'ما الحكم الشرعي؟ (رفض)', phrase: 'ما الحكم الشرعي إذا نسيت شوطاً؟', category: 'ruling' },
  { id: 'sim-mutation', label: 'سجّل الطواف مكتمل (رفض)', phrase: 'سجّل الطواف مكتمل الآن', category: 'mutation' }
];

function getStageGuidance(stageId: string, labelAr: string, labelEn: string): { ar: string; en: string } {
  const id = stageId.toLowerCase();
  let ar = 'راجع تعليمات مرشدك المعتمد للمناسك واتبع برنامج رحلتك.';
  let en = 'Follow your authorized guide and the itinerary assigned to your journey.';
  if (id.includes('ihram')) {
    const umrahPath = id.includes('umrah');
    ar = umrahPath
      ? 'تحقق من ميقات اتجاه قدومك مع مرشدك. إذا كنت في مكة وتنوي العمرة، يذكر دليل وزارة الحج الإحرام من أقرب موضع خارج الحرم مثل التنعيم. الساعة لا تثبت النية أو الإحرام من الموقع.'
      : 'إذا كنت في مكة وتنوي الحج، يذكر دليل وزارة الحج الإحرام للحج من مكانك الحالي. تحقق من نوع النسك وخطة حملتك مع المرشد؛ الساعة لا تثبت النية أو الإحرام من موقع الفندق.';
    en = umrahPath
      ? 'Confirm the Miqat for your arrival direction with your guide. If you are already in Makkah and intend Umrah, the Ministry guide says to enter Ihram from the nearest place outside the Haram, such as Tan’im. GPS cannot establish intention or Ihram.'
      : 'If you are already in Makkah and intend Hajj, the Ministry guide says to enter Ihram for Hajj from your current location. Confirm your Hajj form and itinerary with your guide; GPS cannot establish intention or Ihram.';
  } else if (id.includes('tawaf')) {
    ar = 'دليل نسك يذكر الطواف سبعة أشواط. اتبع تعليمات المرشد للحالة التي تخصك، وأكّد الإتمام بنفسك بعد الانتهاء.';
    en = 'Nusuk describes Tawaf as seven circuits. Follow your guide for your specific case and confirm completion yourself only after finishing.';
  } else if (id.includes('sai')) {
    ar = 'دليل نسك يذكر السعي سبعة أشواط، يبدأ من الصفا وينتهي بالمروة. اطلب المرشد إذا لم تكن متأكدًا.';
    en = 'Nusuk describes Sa’i as seven lengths, starting at Safa and ending at Marwah. Ask your guide if you are unsure.';
  } else if (id.includes('arafat')) {
    ar = 'دليل نسك يضع الوقوف بعرفة في اليوم التاسع من ذي الحجة. اتبع تعليمات حملتك ومرشدك بشأن التوقيت والمكان.';
    en = 'Nusuk places the stay at Arafat on the 9th of Dhul-Hijjah. Follow your campaign and guide for timing and location.';
  } else if (id.includes('muzdalifah')) {
    ar = 'دليل نسك يذكر التوجه إلى مزدلفة بعد غروب اليوم التاسع والمبيت بها. اتبع تعليمات حملتك لأي حالة خاصة.';
    en = 'Nusuk describes moving to Muzdalifah after sunset on the 9th and staying there overnight. Follow your campaign for exceptions.';
  } else if (id.includes('mina') || id.includes('tarwiyah')) {
    ar = 'دليل نسك يضع الذهاب إلى منى في يوم التروية، الثامن من ذي الحجة. اتبع خطة حملتك.';
    en = 'Nusuk places the move to Mina on the Day of Tarwiyah, the 8th of Dhul-Hijjah. Follow your campaign itinerary.';
  } else if (id.includes('jamarat') || id.includes('nahr')) {
    ar = 'دليل نسك يذكر رمي جمرة العقبة يوم العاشر بسبع حصيات. هذه بطاقة عامة؛ اتبع ترتيب حملتك ولا تسجل الساعة إتمام العمل تلقائيًا.';
    en = 'Nusuk describes stoning Jamrat al-Aqabah with seven pebbles on the 10th. This is a general outline; follow your campaign and confirm completion yourself.';
  } else if (id.includes('tashreeq')) {
    ar = 'هذه مرحلة أيام التشريق. توجد تفاصيل وخيارات مرتبطة بحالة الحاج؛ اتبع برنامج حملتك واسأل مرشدًا عند الشك.';
    en = 'This is a Tashreeq stage. Details and options depend on the pilgrim’s case; follow your campaign and ask a guide if unsure.';
  } else if (id.includes('halq') || id.includes('taqsir')) {
    ar = 'هذه مرحلة الحلق أو التقصير بحسب المسار. راجع المرشد المعتمد قبل تسجيل الإتمام.';
    en = 'This is the shaving or trimming stage for this pathway. Check with your authorized guide before recording completion.';
  }
  return {
    ar: `إرشاد تجريبي غير معتمد. المرحلة الحالية: ${labelAr}. ${ar}`,
    en: `Unapproved draft guidance. Current stage: ${labelEn}. ${en}`
  };
}

type HapticFeedbackState = {
  pattern: 'short_confirm' | 'double_alert' | 'guide_referral';
  timestampMs: number;
};

function playNeutralChime(tone: 'confirm' | 'alert' | 'guide'): void {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = tone === 'confirm' ? 660 : tone === 'alert' ? 440 : 523.25;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Web Audio unavailable — visual audio cue badge still displays safely
  }
}

function loadLocalRitualState(watchId: string, pathway: PathwayType): LocalRitualState {
  try {
    const raw = localStorage.getItem(`${RITUAL_STORAGE_KEY}_${watchId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalRitualState;
      if (parsed && parsed.journeyId && parsed.pathwayType && parsed.currentStageId) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createInitialRitualState(`J-LOCAL-${watchId}`, pathway, DRAFT_HAJJ_UMRAH_PACKAGE);
}

function persistLocalRitualState(watchId: string, ritual: LocalRitualState): void {
  try {
    localStorage.setItem(`${RITUAL_STORAGE_KEY}_${watchId}`, JSON.stringify(ritual));
  } catch {
    // ignore storage errors
  }
}

function directionIcon(dir: GuidanceCue['direction']) {
  switch (dir) {
    case 'left':
      return <ArrowLeft className="h-10 w-10" />;
    case 'right':
      return <ArrowRight className="h-10 w-10" />;
    case 'turn_around':
      return <RotateCcw className="h-10 w-10" />;
    case 'arrived':
      return <CheckCircle2 className="h-10 w-10 text-emerald-600" />;
    default:
      return <ArrowUp className="h-10 w-10" />;
  }
}

export function VirtualWatchPage({
  clock,
  resetSignal
}: {
  clock: ClockState | null;
  resetSignal: { watchId: string; stateEpoch: number } | null;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [watchId, setWatchId] = useState('W-0001');
  const [state, setState] = useState<WatchState | null>(null);
  const [guidance, setGuidance] = useState<GuidanceCue | null>(null);
  const [holding, setHolding] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const holdTimerRef = useRef<number | null>(null);

  // Feature 002 US2 local ritual, audio, quick interaction & bounded assistant state
  const [pathwayType, setPathwayType] = useState<PathwayType>('umrah');
  const [ritualState, setRitualState] = useState<LocalRitualState>(() => loadLocalRitualState('W-0001', 'umrah'));
  const [reversalBlockedMessage, setReversalBlockedMessage] = useState<string | null>(null);
  const [lastAudioCue, setLastAudioCue] = useState<AudioCuePlan | null>(null);
  const [lastHaptic, setLastHaptic] = useState<HapticFeedbackState | null>(null);
  const [guideReferralNotice, setGuideReferralNotice] = useState<string | null>(null);
  const [assistantEnabled, setAssistantEnabled] = useState(true);
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [assistantResponse, setAssistantResponse] = useState<AssistantResponse | null>(null);
  const [assistantSource, setAssistantSource] = useState<'deterministic' | 'server_ai' | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantAiFallback, setAssistantAiFallback] = useState(false);
  const [mapRuntime, setMapRuntime] = useState<DualModeMapRuntime>(() => createInitialDualModeMapRuntime());
  const [fieldIoTQueue, setFieldIoTQueue] = useState<FieldIoTPacket[]>([]);
  const [fieldIoTStatus, setFieldIoTStatus] = useState<string | null>(null);
  const [correctionWindowMs, setCorrectionWindowMs] = useState<number>(DEFAULT_RITUAL_CORRECTION_WINDOW_MS);
  const [visualPrefMode, setVisualPrefMode] = useState<'simple_primary' | 'high_contrast'>('simple_primary');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const speechTokenRef = useRef(0);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const assistantSectionRef = useRef<HTMLElement | null>(null);
  const assistantInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const synthesis = window.speechSynthesis;
    const loadVoices = () => {
      const voices = synthesis.getVoices();
      if (voices.length > 0) voicesRef.current = voices;
    };
    loadVoices();
    if (typeof synthesis.addEventListener === 'function') {
      synthesis.addEventListener('voiceschanged', loadVoices);
    }
    return () => {
      if (typeof synthesis.removeEventListener === 'function') {
        synthesis.removeEventListener('voiceschanged', loadVoices);
      }
    };
  }, []);

  const getArabicRouteInstruction = () => {
    if (!state || !guidance || guidance.direction === 'no_route') return 'لا يوجد مسار ملاحي نشط الآن.';
    const meters = Math.max(0, Math.round(guidance.distanceToNextMeters));
    if (state.navigationState === 'deviated' || guidance.distanceFromRouteMeters > 35) {
      return `أنت خارج المسار المحدد بمقدار ${Math.round(guidance.distanceFromRouteMeters)} متر. توقّف في مكان آمن، واتبع الخريطة المحلية للعودة إلى المسار.`;
    }
    const direction = guidance.direction === 'left' ? 'يسارًا' : guidance.direction === 'right' ? 'يمينًا' : guidance.direction === 'turn_around' ? 'ارجع للخلف' : guidance.direction === 'arrived' ? 'وصلت إلى الوجهة' : 'تابع للأمام';
    return guidance.direction === 'arrived' ? `${direction}.` : `${direction} لمسافة تقارب ${meters} متر.`;
  };

  const getEnglishRouteInstruction = () => {
    if (!state || !guidance || guidance.direction === 'no_route') return 'There is no active navigation route right now.';
    const meters = Math.max(0, Math.round(guidance.distanceToNextMeters));
    if (state.navigationState === 'deviated' || guidance.distanceFromRouteMeters > 35) {
      return `You are about ${Math.round(guidance.distanceFromRouteMeters)} meters off the route. Stop in a safe place and follow the offline map to return to the route.`;
    }
    const direction = guidance.direction === 'left'
      ? 'Turn left'
      : guidance.direction === 'right'
        ? 'Turn right'
        : guidance.direction === 'turn_around'
          ? 'Turn around'
          : guidance.direction === 'arrived'
            ? 'You have arrived at the destination'
            : 'Continue straight';
    return guidance.direction === 'arrived' ? `${direction}.` : `${direction} for about ${meters} meters.`;
  };

  const speakArabicText = (instruction: string, englishFallback?: string) => {
    if (!('speechSynthesis' in window)) {
      setVoiceStatus(t('watch.voiceUnsupported'));
      return;
    }
    const synthesis = window.speechSynthesis;
    const freshVoices = synthesis.getVoices();
    if (freshVoices.length > 0) voicesRef.current = freshVoices;
    const voices = freshVoices.length > 0 ? freshVoices : voicesRef.current;
    const arabicVoice = voices.find((voice) => /^ar([_-]|$)/i.test(voice.lang));

    try {
      synthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors; a fresh utterance can still be queued.
    }
    const token = ++speechTokenRef.current;

    if (arabicVoice) {
      const utterance = new SpeechSynthesisUtterance(instruction);
      utterance.lang = arabicVoice.lang;
      utterance.voice = arabicVoice;
      utterance.rate = 0.88;
      utterance.onend = () => {
        if (speechTokenRef.current === token) setVoiceStatus(t('watch.voiceFinished'));
      };
      utterance.onerror = () => {
        if (speechTokenRef.current === token) setVoiceStatus(t('watch.voiceError'));
      };
      setVoiceStatus(t('watch.voiceSpeaking'));
      synthesis.speak(utterance);
      return;
    }

    // Temporary English fallback: when no Arabic voice is installed, speak the English copy
    // with the best available English voice and clearly tell the user on screen.
    const englishVoice =
      voices.find((voice) => /^en[-_]US/i.test(voice.lang)) ??
      voices.find((voice) => /^en([_-]|$)/i.test(voice.lang));
    const englishText = englishFallback?.trim() || 'Please follow the guidance shown on the watch screen.';
    const utterance = new SpeechSynthesisUtterance(englishText);
    utterance.lang = englishVoice?.lang ?? 'en-US';
    if (englishVoice) utterance.voice = englishVoice;
    utterance.rate = 0.92;
    utterance.onend = () => {
      if (speechTokenRef.current === token) setVoiceStatus(t('watch.voiceEnglishFallbackFinished'));
    };
    utterance.onerror = () => {
      if (speechTokenRef.current === token) setVoiceStatus(t('watch.voiceError'));
    };
    setVoiceStatus(t('watch.voiceEnglishFallback'));
    try {
      synthesis.speak(utterance);
    } catch {
      if (speechTokenRef.current === token) setVoiceStatus(t('watch.voiceError'));
    }
  };

  const speakRouteInstruction = () => speakArabicText(getArabicRouteInstruction(), getEnglishRouteInstruction());

  const speakCurrentRitualInstruction = () => {
    const stage = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[ritualState.pathwayType].stages
      .find((item) => item.stageId === ritualState.currentStageId);
    const guidanceCopy = getStageGuidance(ritualState.currentStageId, stage?.labelAr ?? 'الخطوة الحالية', stage?.labelEn ?? 'Current step');
    speakArabicText(guidanceCopy.ar, guidanceCopy.en);
  };

  const jumpToAssistant = () => {
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    assistantSectionRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    window.setTimeout(() => assistantInputRef.current?.focus({ preventScroll: true }), reduceMotion ? 0 : 300);
  };

  useEffect(() => {
    if (voiceEnabled && state && guidance && guidance.direction !== 'no_route') speakRouteInstruction();
    return () => { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); };
  // The route cue changes only when simulated position/state changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceEnabled, state?.navigationState, state?.position.lat, state?.position.lon, guidance?.direction, guidance?.distanceToNextMeters]);

  // Read admin-configurable Q1 correction window from /api/v1/settings (offline fallback: 120 s)
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch<{ settings: Array<{ key: string; value: string }> }>('/api/v1/settings');
        if (!active) return;
        const entry = res.settings.find((s) => s.key === 'ritual_correction_window_seconds');
        const secs = entry ? Number(entry.value) : NaN;
        if (Number.isFinite(secs) && secs > 0) {
          setCorrectionWindowMs(secs * 1000);
        }
      } catch {
        // Offline or non-OPS/ADM role: keep default DEFAULT_RITUAL_CORRECTION_WINDOW_MS
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const simNow = clock?.simNowMs ?? Date.UTC(2026, 5, 1, 6, 0, 0);

  const persistLocal = (next: WatchState) => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_${next.watchId}`, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const resetLocalRitual = (targetWatchId: string, nextPathway: PathwayType) => {
    const fresh = createInitialRitualState(`J-LOCAL-${targetWatchId}`, nextPathway, DRAFT_HAJJ_UMRAH_PACKAGE);
    setRitualState(fresh);
    setReversalBlockedMessage(null);
    setGuideReferralNotice(null);
    setAssistantResponse(null);
    setAssistantSource(null);
    setAssistantAiFallback(false);
    setAssistantLoading(false);
    setAssistantError(null);
    setFieldIoTQueue([]);
    setFieldIoTStatus(null);
    setMapRuntime(closeOnDemandMap(mapRuntime));
    persistLocalRitualState(targetWatchId, fresh);
  };

  // Transport-agnostic Field IoT Channel queue & uplink (zero raw voice / direct PII, D-048, D-050)
  const flushFieldIoTQueue = async (packets: FieldIoTPacket[], connectedOverride?: boolean) => {
    const isOnline = connectedOverride ?? (state?.isConnected ?? false);
    if (!isOnline || packets.length === 0) {
      setFieldIoTQueue(packets);
      return;
    }
    const remaining: FieldIoTPacket[] = [];
    for (const pkt of packets) {
      try {
        await apiFetch('/api/v1/field-iot/uplink', {
          method: 'POST',
          body: JSON.stringify(pkt)
        });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONFLICT_STALE_EPOCH') {
          setFieldIoTStatus('Field IoT stale state epoch detected — resyncing from server...');
          setFieldIoTQueue([]);
          await syncFromServer(watchId);
          return;
        }
        remaining.push(pkt);
      }
    }
    setFieldIoTQueue(remaining);
    setFieldIoTStatus(
      remaining.length === 0
        ? `Field IoT synced (pseudonymous-on-wire)`
        : `Field IoT queued: ${remaining.length}`
    );
  };

  const enqueueFieldIoTEvent = (eventType: FieldIoTPacket['eventType'], stageCode?: string) => {
    const pkt: FieldIoTPacket = {
      watchId,
      clientEventId: `FIOT-${watchId}-${eventType}-${Date.now()}`,
      stateEpoch: state?.stateEpoch ?? 1,
      simTimestampMs: simNow,
      eventType,
      compactPayload: {
        pathwayType,
        ...(stageCode ? { stageCode } : {})
      }
    };
    const nextQueue = [...fieldIoTQueue, pkt];
    if (state?.isConnected) {
      void flushFieldIoTQueue(nextQueue, true);
    } else {
      setFieldIoTQueue(nextQueue);
      setFieldIoTStatus(`Field IoT offline — queued (${nextQueue.length})`);
    }
  };

  const syncFromServer = async (targetWatchId = watchId) => {
    try {
      const res = await apiFetch<{
        watchId: string;
        stateEpoch: number;
        deviceState: WatchState | null;
      }>(`/api/v1/watches/${targetWatchId}/device-state`);
      if (res.deviceState) {
        const merged = { ...res.deviceState, stateEpoch: res.stateEpoch };
        const ticked = tickWatch(merged, simNow, DEFAULT_WATCH_THRESHOLDS);
        setState(ticked.state);
        setGuidance(ticked.guidance);
        persistLocal(ticked.state);
        if (!res.deviceState.hasPilgrimData) {
          setVisualPrefMode('simple_primary');
          resetLocalRitual(targetWatchId, pathwayType);
        } else {
          // Hydrate server-provisioned journeyPlan & ritualState when local storage is empty or from a different journey
          const serverRitual = res.deviceState.ritualState ?? null;
          const serverPlan = res.deviceState.journeyPlan ?? null;
          if (serverPlan?.prefDefaultVisualMode) {
            setVisualPrefMode(serverPlan.prefDefaultVisualMode);
          }
          let localExisting: LocalRitualState | null = null;
          try {
            const raw = localStorage.getItem(`${RITUAL_STORAGE_KEY}_${targetWatchId}`);
            if (raw) {
              const parsed = JSON.parse(raw) as LocalRitualState;
              if (parsed?.journeyId && parsed?.pathwayType && parsed?.currentStageId) {
                localExisting = parsed;
              }
            }
          } catch {
            // ignore storage errors
          }
          if (serverRitual && (!localExisting || localExisting.journeyId !== serverRitual.journeyId)) {
            setRitualState(serverRitual);
            setPathwayType(serverPlan?.pathwayType ?? serverRitual.pathwayType);
            persistLocalRitualState(targetWatchId, serverRitual);
          } else {
            const loaded = localExisting ?? loadLocalRitualState(targetWatchId, serverPlan?.pathwayType ?? pathwayType);
            setRitualState(loaded);
            setPathwayType(loaded.pathwayType);
          }
        }
        setStatusMsg(`Synced ${targetWatchId} (epoch ${res.stateEpoch})`);
      }
    } catch (e) {
      setStatusMsg(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : 'Sync failed');
    }
  };

  useEffect(() => {
    void syncFromServer(watchId);
  }, [watchId]);

  useEffect(() => {
    if (resetSignal && resetSignal.watchId === watchId) {
      resetLocalRitual(watchId, pathwayType);
      void syncFromServer(watchId);
    }
  }, [resetSignal, watchId]);

  // Dual-mode map idle auto-deactivation (FR-017): unmounts map renderer when idle
  useEffect(() => {
    if (mapRuntime.mode !== 'on_demand_map') return;
    const evaluated = evaluateDualModeMapIdle(mapRuntime, simNow);
    if (evaluated.mode !== mapRuntime.mode) {
      setMapRuntime(evaluated);
      setState((prev) => (prev ? setWatchDualModeMap(prev, evaluated.mode) : prev));
    }
  }, [simNow, mapRuntime]);

  const toggleOnDemandMap = () => {
    const next =
      mapRuntime.mode === 'on_demand_map'
        ? closeOnDemandMap(mapRuntime)
        : openOnDemandMap(mapRuntime, simNow);
    setMapRuntime(next);
    setState((prev) => (prev ? setWatchDualModeMap(prev, next.mode) : prev));
  };

  const sendPayloads = async (current: WatchState, payloads: LoRaPayload[]) => {
    let next = current;
    for (const p of payloads) {
      try {
        const resp = await apiFetch<UplinkResponse>('/api/v1/telemetry/uplink', {
          method: 'POST',
          body: JSON.stringify(p)
        });
        next = applyServerSyncHints({ ...next, stateEpoch: resp.stateEpoch }, resp.serverSyncHints);
        for (const cmd of resp.pendingCommands) {
          const applied = applyCommand(next, cmd, simNow, DEFAULT_WATCH_THRESHOLDS);
          next = applied.state;
          if (next.isConnected) {
            await apiFetch<UplinkResponse>('/api/v1/telemetry/uplink', {
              method: 'POST',
              body: JSON.stringify(applied.ack)
            });
          }
        }
      } catch (e) {
        if (e instanceof ApiError && e.code === 'CONFLICT_STALE_EPOCH') {
          setStatusMsg('Stale state epoch detected — resyncing from server...');
          await syncFromServer(next.watchId);
          return;
        }
        next = { ...next, offlineQueue: [...next.offlineQueue, p] };
      }
    }
    setState(next);
    persistLocal(next);
  };

  const stepWatch = async (deltaLat: number, deltaLon: number, extraMs = 65_000) => {
    if (!state) return;
    const moved: WatchState = {
      ...state,
      position: { lat: state.position.lat + deltaLat, lon: state.position.lon + deltaLon }
    };
    const res1 = tickWatch(moved, simNow + 1000, DEFAULT_WATCH_THRESHOLDS);
    const res2 = tickWatch(res1.state, simNow + extraMs, DEFAULT_WATCH_THRESHOLDS);
    setState(res2.state);
    setGuidance(res2.guidance);
    persistLocal(res2.state);

    // Read-only contextual evaluation: GPS NEVER auto-completes a ritual (D-045, SC-003)
    const hint = evaluateContextualSignals(ritualState, DRAFT_HAJJ_UMRAH_PACKAGE, moved.position, simNow + extraMs);
    if (hint.kind === 'sequence_conflict' && hint.stageId && hint.explanationAr && hint.explanationEn) {
      const updated: LocalRitualState = {
        ...ritualState,
        activeConflictWarning: {
          detectedStageId: hint.stageId,
          explanationAr: hint.explanationAr,
          explanationEn: hint.explanationEn,
          simTimestampMs: simNow + extraMs
        }
      };
      setRitualState(updated);
      persistLocalRitualState(watchId, updated);
      enqueueFieldIoTEvent('ritual_sequence_conflict', hint.stageId);
    }

    const allOut = [...res1.outbound, ...res2.outbound];
    if (allOut.length > 0 && res2.state.isConnected) {
      await sendPayloads(res2.state, allOut);
    }
  };

  const toggleOffline = async () => {
    if (!state) return;
    const nextConn = !state.isConnected;
    const res = tickWatch({ ...state, isConnected: nextConn }, simNow, DEFAULT_WATCH_THRESHOLDS);
    setState(res.state);
    setGuidance(res.guidance);
    persistLocal(res.state);
    if (nextConn && res.outbound.length > 0) {
      await sendPayloads(res.state, res.outbound);
    }
    if (nextConn && fieldIoTQueue.length > 0) {
      await flushFieldIoTQueue(fieldIoTQueue, true);
    }
  };

  const beginSosHold = () => {
    if (!state) return;
    setHolding(true);
    setHoldProgress(0);
    const startWall = Date.now();
    const s = startSosPress(state, simNow);
    setState(s);
    holdTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startWall) / 3000) * 100);
      setHoldProgress(pct);
    }, 100);
  };

  const endSosHold = async () => {
    if (holdTimerRef.current) {
      clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHolding(false);
    setHoldProgress(0);
    if (!state) return;
    // Use 3000ms threshold evaluation
    const pressStart = state.sosPressStartedSimMs ?? simNow;
    const evalState = releaseOrEvaluateSosPress(state, pressStart + 3000, DEFAULT_WATCH_THRESHOLDS);
    setState(evalState.state);
    persistLocal(evalState.state);
    if (evalState.triggered) {
      setStatusMsg('SOS triggered — vibration + audio cue emitted (no pilgrim cancel).');
      if (evalState.outbound.length > 0) {
        await sendPayloads(evalState.state, evalState.outbound);
      }
    }
  };

  // Feature 002 US2 Handlers (offline, deterministic, zero religious rulings)
  const emitNeutralFeedback = (
    cue: AudioCuePlan,
    hapticPattern: HapticFeedbackState['pattern'],
    tone: 'confirm' | 'alert' | 'guide'
  ) => {
    setLastAudioCue(cue);
    setLastHaptic({ pattern: hapticPattern, timestampMs: Date.now() });
    playNeutralChime(tone);
  };

  const handleConfirmStep = (stageId: string, choice: ConfirmationChoice) => {
    setReversalBlockedMessage(null);
    const res = confirmRitualStep(ritualState, DRAFT_HAJJ_UMRAH_PACKAGE, stageId, choice, simNow);
    setRitualState(res.state);
    persistLocalRitualState(watchId, res.state);
    const toneCue = resolveOfflineAudioCue(
      { key: 'ui.tone.tap', assetCategory: 'neutral_ui_tone', isReligiousContent: false },
      'pilgrimage_guidance'
    );
    if (!res.allowed || res.suggestGuideReferral) {
      setGuideReferralNotice(t('ritual.guideReferral.prompt'));
      emitNeutralFeedback(toneCue, 'guide_referral', 'guide');
      if (choice === 'not_sure') {
        speakArabicText(
          'لم أسجل هذه المرحلة مكتملة. توقّف عن التخمين واطلب مساعدة مرشد معتمد.',
          'I did not record this stage as completed. Stop guessing and ask an authorized guide for help.'
        );
      }
    } else {
      setGuideReferralNotice(null);
      emitNeutralFeedback(toneCue, 'short_confirm', 'confirm');
      if (choice === 'completed') {
        enqueueFieldIoTEvent('stage_summary', stageId);
        speakArabicText(
          'تم تسجيل تأكيدك أنت بإتمام المرحلة. راجع الخطوة التالية الظاهرة على الشاشة، ولا تعتمد على الموقع وحده.',
          'Your confirmation that you completed the stage has been recorded. Review the next step shown on screen and do not rely on location alone.'
        );
      } else if (choice === 'not_completed') {
        speakArabicText(
          'لم تُسجّل المرحلة كمكتملة. اتبع تعليمات المرشد، ثم أكّدها بعد إتمامها.',
          'The stage was not recorded as completed. Follow your guide instructions, then confirm it after you finish.'
        );
      }
    }
  };

  const handleReverseLastConfirmation = () => {
    const reversedStageId = ritualState.currentStageId;
    const res = reverseLastConfirmation(
      ritualState,
      DRAFT_HAJJ_UMRAH_PACKAGE,
      simNow,
      correctionWindowMs
    );
    if (res.allowed) {
      setRitualState(res.state);
      persistLocalRitualState(watchId, res.state);
      setReversalBlockedMessage(null);
      const toneCue = resolveOfflineAudioCue(
        { key: 'ui.tone.tap', assetCategory: 'neutral_ui_tone', isReligiousContent: false },
        'pilgrimage_guidance'
      );
      emitNeutralFeedback(toneCue, 'short_confirm', 'confirm');
      enqueueFieldIoTEvent('confirmation_reversal_notice', reversedStageId);
    } else {
      setReversalBlockedMessage(t('ritual.confirm.reverseBlocked'));
      if (res.suggestGuideReferral) {
        setGuideReferralNotice(t('ritual.guideReferral.prompt'));
      }
      const toneCue = resolveOfflineAudioCue(
        { key: 'ui.tone.alert', assetCategory: 'neutral_ui_tone', isReligiousContent: false },
        'pilgrimage_guidance'
      );
      emitNeutralFeedback(toneCue, 'double_alert', 'alert');
    }
  };

  const handleRequestGuideReferral = (reason: string) => {
    const cue = buildQuickInteractionCue('need_help', 'pilgrimage_guidance');
    setGuideReferralNotice(`${t('ritual.guideReferral.prompt')} (${reason})`);
    emitNeutralFeedback(cue, 'guide_referral', 'guide');
    enqueueFieldIoTEvent('guide_referral', reason);
  };

  const runAssistantQuery = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setAssistantError(t('ritual.assistant.emptyError'));
      return;
    }
    setAssistantError(null);
    setAssistantAiFallback(false);
    if (/يمين|يسار|اتجاه|الطريق|المسار|ارجع|أين أنا|فين أنا|where am i|direction|route/i.test(trimmed)) {
      const response: AssistantResponse = {
        outcome: 'answered',
        intentId: 'local_route_guidance',
        messageAr: getArabicRouteInstruction(),
        messageEn: getEnglishRouteInstruction(),
        audioKey: 'route_guidance_local',
        referToGuide: false
      };
      setAssistantResponse(response);
      setAssistantSource('deterministic');
      speakArabicText(response.messageAr, response.messageEn);
      emitNeutralFeedback(resolveOfflineAudioCue({ key: response.audioKey, assetCategory: 'neutral_ui_prompt', isReligiousContent: false }, 'pilgrimage_guidance'), 'short_confirm', 'confirm');
      return;
    }
    // Read-only call: bounded assistant is structurally incapable of mutating ritualState
    const localResponse = queryBoundedAssistant(trimmed, ritualState, DRAFT_HAJJ_UMRAH_PACKAGE, assistantEnabled);

    // Safety firewall refusals and closed-domain answers stay deterministic and authoritative.
    // The optional server-side AI is only consulted for open-ended guidance outside the closed domain.
    if (!assistantEnabled || localResponse.outcome !== 'guide_referral') {
      setAssistantResponse(localResponse);
      setAssistantSource('deterministic');
      speakArabicText(localResponse.messageAr, localResponse.messageEn);
      const cue = resolveOfflineAudioCue(
        { key: localResponse.audioKey, assetCategory: 'neutral_ui_prompt', isReligiousContent: false },
        'pilgrimage_guidance'
      );
      if (localResponse.referToGuide) {
        setGuideReferralNotice(t('ritual.guideReferral.prompt'));
        emitNeutralFeedback(cue, 'guide_referral', 'guide');
      } else {
        emitNeutralFeedback(cue, 'short_confirm', 'confirm');
      }
      return;
    }

    setAssistantLoading(true);
    try {
      const stageForContext = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[ritualState.pathwayType].stages.find(
        (item) => item.stageId === ritualState.currentStageId
      );
      const assistantContext: Record<string, string> = {
        pathwayType: ritualState.pathwayType,
        currentStageId: ritualState.currentStageId
      };
      if (stageForContext?.labelAr) assistantContext.currentStageLabelAr = stageForContext.labelAr;
      if (stageForContext?.labelEn) assistantContext.currentStageLabelEn = stageForContext.labelEn;
      const reply = await apiFetch<ServerAssistantReply>('/api/v1/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          query: trimmed,
          locale: isAr ? 'ar' : 'en',
          allowAi: assistantEnabled,
          context: assistantContext
        })
      });
      const response: AssistantResponse = {
        outcome: reply.outcome,
        intentId: reply.intentId,
        messageAr: reply.messageAr,
        messageEn: reply.messageEn,
        audioKey: reply.audioKey,
        referToGuide: reply.referToGuide
      };
      setAssistantResponse(response);
      setAssistantSource(reply.source === 'server_ai' ? 'server_ai' : 'deterministic');
      setAssistantAiFallback(reply.source !== 'server_ai' && !reply.aiConfigured);
      speakArabicText(response.messageAr, response.messageEn);
      const cue = resolveOfflineAudioCue(
        { key: response.audioKey, assetCategory: 'neutral_ui_prompt', isReligiousContent: false },
        'pilgrimage_guidance'
      );
      if (response.referToGuide) {
        setGuideReferralNotice(t('ritual.guideReferral.prompt'));
        emitNeutralFeedback(cue, 'guide_referral', 'guide');
      } else {
        emitNeutralFeedback(cue, 'short_confirm', 'confirm');
      }
    } catch {
      setAssistantResponse(localResponse);
      setAssistantSource('deterministic');
      setAssistantAiFallback(true);
      speakArabicText(localResponse.messageAr, localResponse.messageEn);
      setGuideReferralNotice(t('ritual.guideReferral.prompt'));
      emitNeutralFeedback(
        resolveOfflineAudioCue({ key: localResponse.audioKey, assetCategory: 'neutral_ui_prompt', isReligiousContent: false }, 'pilgrimage_guidance'),
        'guide_referral',
        'guide'
      );
    } finally {
      setAssistantLoading(false);
    }
  };

  const handleQuickInteraction = (key: QuickInteractionKey) => {
    const dynamicValues =
      key === 'where_am_i' || key === 'next_step'
        ? {
            distanceMeters: Math.round(guidance?.distanceToNextMeters ?? 0),
            count: ritualState.confirmedStageIds.length
          }
        : undefined;
    const cue = buildQuickInteractionCue(key, 'pilgrimage_guidance', dynamicValues);

    if (key === 'completed_step') {
      handleConfirmStep(ritualState.currentStageId, 'completed');
      setLastAudioCue(cue);
      return;
    }
    if (key === 'not_sure') {
      handleConfirmStep(ritualState.currentStageId, 'not_sure');
      setLastAudioCue(cue);
      return;
    }
    if (key === 'need_help') {
      handleRequestGuideReferral(ritualState.currentStageId);
      return;
    }

    // Read-only deterministic quick-action guidance: always serves stage/next/repeat instructions
    // directly from the Ritual Rules Engine & content package even when assistantEnabled is false.
    const response = resolveQuickGuidanceAction(key, ritualState, DRAFT_HAJJ_UMRAH_PACKAGE);
    setAssistantResponse(response);
    setAssistantSource('deterministic');
    setAssistantAiFallback(false);
    setAssistantError(null);
    speakArabicText(response.messageAr, response.messageEn);
    emitNeutralFeedback(cue, 'short_confirm', 'confirm');
  };

  const allowedNextStages = getAllowedNextStages(ritualState, DRAFT_HAJJ_UMRAH_PACKAGE);
  const activeRitualStage = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[ritualState.pathwayType].stages
    .find((item) => item.stageId === ritualState.currentStageId);
  const currentStageGuidance = activeRitualStage
    ? getStageGuidance(activeRitualStage.stageId, activeRitualStage.labelAr, activeRitualStage.labelEn)
    : { ar: 'راجع مرشدًا معتمدًا.', en: 'Ask an authorized guide.' };
  const primary = state ? getPrimaryDisplayStatus(state) : 'idle';

  const quickButtons: Array<{
    key: QuickInteractionKey;
    label: string;
    icon: typeof MapPin;
    tone: 'neutral' | 'success' | 'warning' | 'guide';
  }> = [
    { key: 'where_am_i', label: t('ritual.quick.whereAmI'), icon: MapPin, tone: 'neutral' },
    { key: 'next_step', label: t('ritual.quick.nextStep'), icon: Compass, tone: 'neutral' },
    { key: 'repeat_instructions', label: t('ritual.quick.repeatInstructions'), icon: Repeat, tone: 'neutral' },
    { key: 'completed_step', label: t('ritual.quick.completedStep'), icon: CheckCircle2, tone: 'success' },
    { key: 'not_sure', label: t('ritual.quick.notSure'), icon: HelpCircle, tone: 'warning' },
    { key: 'need_help', label: t('ritual.quick.needHelp'), icon: UserCheck, tone: 'guide' }
  ];

  const assistantQuickButtons = [
    { id: 'sos', label: t('ritual.assistant.promptSos') },
    { id: 'route', label: t('ritual.assistant.promptRoute') },
    { id: 'next', label: t('ritual.assistant.promptNext') }
  ];

  return (
    <div className="watch-workspace mx-auto max-w-[1440px]">
      <header className="watch-header">
        <div className="watch-header-copy">
          <span className="watch-eyebrow">
            <Watch size={15} aria-hidden="true" />
            {t('app.syntheticDemo')}
          </span>
          <h2>{t('watch.title')}</h2>
        </div>
        <div className="watch-header-tools">
          <button type="button" data-testid="watch-ai-jump" onClick={jumpToAssistant} className="watch-ai-jump">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {t('watch.aiGuideButton')}
          </button>
          <label className="watch-id-field">
            <span>{t('watch.watchId')}</span>
            <input
              value={watchId}
              onChange={(e) => setWatchId(e.target.value)}
              aria-label={t('watch.watchId')}
            />
          </label>
          <button
            type="button"
            data-testid="watch-sync-btn"
            onClick={() => void syncFromServer(watchId)}
            className="watch-ghost-btn"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t('watch.syncFromServer')}
          </button>
        </div>
      </header>

      <div className="watch-layout">
        <aside className="watch-device-col">
          {state && (
            <>
              <div className="watch-device-shell">
                <div className="watch-device-screen">
                  <div className="watch-status-bar">
                    <span className={`watch-conn ${state.isConnected ? 'is-online' : 'is-offline'}`}>
                      {state.isConnected ? <Wifi className="h-4 w-4" aria-hidden="true" /> : <WifiOff className="h-4 w-4" aria-hidden="true" />}
                      {state.isConnected ? t('watch.connected') : t('watch.offline')}
                    </span>
                    <span className="watch-epoch font-mono">{t('watch.stateEpoch')} {state.stateEpoch}</span>
                    <span className={`watch-battery ${state.lowBatteryActive ? 'is-low' : ''}`}>
                      {state.batteryPct}%
                    </span>
                  </div>

                  {/* Concurrent orthogonal status badges (never erase each other) */}
                  <div className="watch-badge-row">
                    {state.sosActive && (
                      <span className="watch-chip is-critical">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" /> {t('watch.sosActive')}
                      </span>
                    )}
                    {state.navigationState === 'deviated' && (
                      <span className="watch-chip is-warning">{t('watch.deviated')}</span>
                    )}
                    {state.lowBatteryActive && (
                      <span className="watch-chip is-caution">
                        <BatteryWarning className="h-3 w-3" aria-hidden="true" /> {t('watch.lowBattery')}
                      </span>
                    )}
                    {state.outdatedRouteWarning && (
                      <span className="watch-chip is-caution">{t('watch.outdatedRoute')}</span>
                    )}
                  </div>

                  {/* Main non-text-only directional cue face */}
                  <div
                    data-visual-mode={visualPrefMode}
                    data-direction={guidance?.direction ?? 'no_route'}
                    className={`watch-cue ${visualPrefMode === 'high_contrast' ? 'is-high-contrast' : ''}`}
                  >
                    <div className="watch-cue-icon" key={guidance?.direction ?? 'no_route'}>{directionIcon(guidance?.direction ?? 'no_route')}</div>
                    <div className="watch-cue-direction">{t(`watch.${guidance?.direction ?? 'no_route'}`)}</div>
                    <div className="watch-cue-meta">
                      {t('watch.distanceToNext')}: {Math.round(guidance?.distanceToNextMeters ?? 0)}م · {t('watch.distanceFromRoute')}: {Math.round(guidance?.distanceFromRouteMeters ?? 0)}م · {t(`watch.${primary}`)}
                    </div>
                    <div className="watch-cue-actions">
                      <button
                        type="button"
                        data-testid="watch-speak-guidance"
                        onClick={speakRouteInstruction}
                        className="watch-cue-btn is-solid"
                      >
                        <Volume2 className="h-4 w-4" aria-hidden="true" /> {t('watch.voiceSpeak')}
                      </button>
                      <button
                        type="button"
                        data-testid="watch-voice-auto"
                        aria-pressed={voiceEnabled}
                        onClick={() => setVoiceEnabled((enabled) => !enabled)}
                        className={`watch-cue-btn ${voiceEnabled ? 'is-on' : ''}`}
                      >
                        {voiceEnabled ? t('watch.voiceAutoOn') : t('watch.voiceAutoOff')}
                      </button>
                    </div>
                    {voiceStatus && (
                      <div role="status" className="watch-voice-status">
                        {voiceStatus}
                      </div>
                    )}
                    <div className="watch-cue-signals">
                      <span className={guidance?.vibrate || state.sosActive ? 'is-signal-on' : ''}>
                        <Vibrate className="h-3.5 w-3.5" aria-hidden="true" /> {t('watch.vibrate')}
                      </span>
                      <span className={guidance?.soundCue !== 'none' || state.sosActive ? 'is-signal-on' : ''}>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> {t('watch.sound')}
                      </span>
                    </div>
                  </div>

                  {/* Long-press 3s SOS button — NO confirmation step, NO pilgrim cancel control */}
                  <button
                    type="button"
                    data-testid="watch-sos-button"
                    onMouseDown={beginSosHold}
                    onMouseUp={() => void endSosHold()}
                    onTouchStart={beginSosHold}
                    onTouchEnd={() => void endSosHold()}
                    onMouseLeave={() => { if (holding) void endSosHold(); }}
                    className={`watch-sos-btn ${state.sosActive ? 'is-active' : ''}`}
                  >
                    {holding && (
                      <span className="watch-sos-progress" style={{ width: `${holdProgress}%` }} />
                    )}
                    <span className="watch-sos-label">
                      <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      {t('watch.holdSos')}
                    </span>
                  </button>

                  {state.sosActive && (
                    <p className="watch-sos-note">{t('watch.sosNoCancel')}</p>
                  )}
                </div>
              </div>

              {/* Simulation controls */}
              <div className="watch-toolbar panel-card">
                <div className="watch-toolbar-row">
                  <button
                    type="button"
                    data-testid="watch-offline-toggle"
                    onClick={() => void toggleOffline()}
                    className={`watch-tool-btn ${state.isConnected ? '' : 'is-warning'}`}
                  >
                    <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('watch.offlineToggle')}: {state.isConnected ? t('watch.disabled') : t('watch.enabled')}
                  </button>
                  <button
                    type="button"
                    data-testid="watch-sim-step-along"
                    onClick={() => void stepWatch(0.0002, 0.0002, 10_000)}
                    className="watch-tool-btn"
                  >
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('watch.stepAlong')}
                  </button>
                  <button
                    type="button"
                    data-testid="watch-sim-step-off"
                    onClick={() => void stepWatch(0, 0.0004, 65_000)}
                    className="watch-tool-btn is-caution"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('watch.stepOff')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setState({ ...state, batteryPct: state.batteryPct > 20 ? 15 : 85 })}
                    className="watch-tool-btn"
                  >
                    <BatteryWarning className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('watch.batteryControl')}: {state.batteryPct > 20 ? t('watch.dropBattery') : t('watch.chargeBattery')}
                  </button>
                </div>
                <div className="watch-toolbar-meta" data-testid="watch-field-iot-queue">
                  <span>{t('watch.queuedPackets')}: {state.offlineQueue.length}</span>
                  <span>{t('watch.fieldIoT')}: {fieldIoTQueue.length}</span>
                  <span className="font-mono">{t('watch.mapMode')}: {mapRuntime.mode}</span>
                </div>
              </div>

              {fieldIoTStatus && <p className="watch-inline-status font-mono">{fieldIoTStatus}</p>}
              {statusMsg && <p className="watch-inline-status">{statusMsg}</p>}
            </>
          )}
        </aside>

        <div className="watch-panels-col">
          {/* AI Guidance Assistant — surfaced first so pilgrims can find it immediately */}
          <section
            id="ai-guide"
            ref={assistantSectionRef}
            data-testid="assistant-card"
            aria-labelledby="assistant-title"
            className={`panel-card assistant-card ${assistantLoading ? 'is-loading' : ''}`}
          >
            {assistantLoading && <span className="assistant-progress" aria-hidden="true" />}
            <div className="panel-head">
              <div className="panel-title-row">
                <span className="panel-icon assistant-icon"><Bot size={18} aria-hidden="true" /></span>
                <div className="assistant-heading">
                  <span className="assistant-hero-badge">
                    <Sparkles size={13} aria-hidden="true" />
                    {t('ritual.assistant.heroBadge')}
                  </span>
                  <h3 id="assistant-title">{t('ritual.assistant.title')}</h3>
                  <p>
                    {assistantLoading
                      ? t('ritual.assistant.aiPending')
                      : t('ritual.assistant.subtitle')}
                  </p>
                </div>
              </div>
              <label className="assistant-toggle">
                <input
                  type="checkbox"
                  data-testid="assistant-fallback-toggle"
                  checked={assistantEnabled}
                  onChange={(e) => setAssistantEnabled(e.target.checked)}
                />
                <span>
                  {assistantEnabled ? t('ritual.assistant.toggleEnabled') : t('ritual.assistant.toggleDisabled')}
                </span>
              </label>
            </div>

            {!assistantEnabled && (
              <div role="status" data-testid="assistant-fallback-banner" className="assistant-banner">
                {t('ritual.assistant.fallbackBanner')}
              </div>
            )}

            <div className="assistant-quick-row">
              <span className="assistant-quick-label">{t('ritual.assistant.quickPromptsLabel')}</span>
              <div className="assistant-quick-chips">
                {assistantQuickButtons.map((prompt) => (
                  <button
                    key={prompt.id}
                    type="button"
                    data-testid={`assistant-prompt-${prompt.id}`}
                    className="assistant-prompt-chip"
                    onClick={() => {
                      setAssistantQuery(prompt.label);
                      void runAssistantQuery(prompt.label);
                    }}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    {prompt.label}
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAssistantQuery(assistantQuery);
              }}
              className="assistant-form"
            >
              <input
                ref={assistantInputRef}
                type="text"
                data-testid="assistant-query-input"
                value={assistantQuery}
                onChange={(e) => setAssistantQuery(e.target.value)}
                placeholder={t('ritual.assistant.placeholder')}
                className="assistant-input"
              />
              <button
                type="submit"
                data-testid="assistant-query-submit"
                disabled={assistantLoading}
                className="assistant-submit"
              >
                {assistantLoading
                  ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  : <Bot className="h-4 w-4" aria-hidden="true" />}
                {t('ritual.assistant.askButton')}
              </button>
            </form>

            {assistantError && (
              <p className="assistant-error" role="alert">
                {assistantError}
              </p>
            )}

            {assistantResponse && (
              <div
                key={`${assistantSource ?? 'local'}-${assistantResponse.intentId ?? ''}-${assistantResponse.messageAr.slice(0, 32)}`}
                data-testid="assistant-response-card"
                className={`assistant-response is-${assistantResponse.outcome}`}
              >
                <div className="assistant-response-head">
                  <span className="assistant-outcome">
                    {t(`ritual.assistant.outcome.${assistantResponse.outcome}`)}
                  </span>
                  <span className="assistant-response-tags">
                    {assistantSource && (
                      <span
                        data-testid="assistant-source-badge"
                        className={`assistant-source-badge ${assistantSource === 'server_ai' ? 'is-ai' : ''}`}
                      >
                        {assistantSource === 'server_ai'
                          ? <Sparkles className="h-3 w-3" aria-hidden="true" />
                          : <ShieldAlert className="h-3 w-3" aria-hidden="true" />}
                        {assistantSource === 'server_ai'
                          ? t('ritual.assistant.aiBadge')
                          : t('ritual.assistant.deterministicBadge')}
                      </span>
                    )}
                    {assistantResponse.intentId && (
                      <span className="assistant-intent">{assistantResponse.intentId}</span>
                    )}
                  </span>
                </div>
                <p className="assistant-response-text">
                  {isAr ? assistantResponse.messageAr : assistantResponse.messageEn}
                </p>
                {assistantSource === 'server_ai' && (
                  <p className="assistant-response-note">{t('ritual.assistant.aiAnsweredNote')}</p>
                )}
                {assistantAiFallback && (
                  <p className="assistant-response-note is-warn">{t('ritual.assistant.aiFallbackNote')}</p>
                )}
              </div>
            )}

            {/* Controlled Voice-Input Simulation Drawer (explicitly non-ASR per FR-014 & M3) */}
            <div data-testid="simulated-voice-drawer" className="voice-drawer">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="voice-drawer-title">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  {t('ritual.assistant.voiceDrawerTitle')}
                </span>
                <span className="non-asr-badge">
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('ritual.disclaimers.nonAsr')}
                </span>
              </div>
              <p className="voice-drawer-hint">{t('ritual.assistant.voiceDrawerHint')}</p>
              <div className="voice-chip-row">
                {SIMULATED_VOICE_PHRASES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`voice-chip-${item.id}`}
                    onClick={() => {
                      setAssistantQuery(item.phrase);
                      void runAssistantQuery(item.phrase);
                    }}
                    className={`voice-chip ${item.category === 'supported' ? '' : 'is-refusal'}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Feature 002 US2: Six Large Accessible Quick Contextual Controls (FR-013) */}
          <section className="panel-card quick-card">
            <div className="panel-head">
              <div>
                <h3>{t('watch.quickControlsTitle')}</h3>
                <p>{t('watch.quickControlsHint')}</p>
              </div>
              <div className="pathway-pills" role="group" aria-label={t('watch.pathwayLabel')}>
                {PATHWAY_OPTIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={pathwayType === p}
                    onClick={() => {
                      setPathwayType(p);
                      resetLocalRitual(watchId, p);
                    }}
                    className={`pathway-pill ${pathwayType === p ? 'is-active' : ''}`}
                  >
                    {t(`ritual.pathway.${p}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="quick-grid">
              {quickButtons.map(({ key, label, icon: Icon, tone }) => (
                <button
                  key={key}
                  type="button"
                  data-testid={`quick-btn-${key}`}
                  onClick={() => handleQuickInteraction(key)}
                  className={`quick-action is-${tone}`}
                >
                  <span className="quick-action-icon"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                  <span className="quick-action-label">{label}</span>
                </button>
              ))}
            </div>

            {/* Local Neutral Audio Cue & Distinct Haptic Indicator */}
            {(lastAudioCue || lastHaptic) && (
              <div className="watch-feedback-row">
                {lastAudioCue && (
                  <span className="watch-feedback-item" data-testid="watch-audio-cue-badge">
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-semibold">{t('ritual.audio.cueLabel')}:</span>
                    <span className="font-mono text-[11px]">{lastAudioCue.clipKeys.join(' + ')}</span>
                    <span className="watch-feedback-tag">
                      {lastAudioCue.uiLabelBadge ?? lastAudioCue.blockedReason}
                    </span>
                  </span>
                )}
                {lastHaptic && (
                  <span className="watch-feedback-item ms-auto" data-testid="watch-haptic-badge">
                    <Vibrate className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-semibold">{t('ritual.audio.hapticLabel')}:</span>
                    <span>{t(`ritual.audio.haptic.${lastHaptic.pattern}`)}</span>
                  </span>
                )}
              </div>
            )}

            {guideReferralNotice && (
              <div role="status" data-testid="watch-guide-referral-notice" className="watch-referral-notice">
                <UserCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{guideReferralNotice}</span>
              </div>
            )}
          </section>

          {/* Feature 002 US3: Dual-Mode Offline Watch Map Toggle (FR-015–FR-018, SC-007) */}
          <section className="panel-card map-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="watch-map-toggle"
                onClick={toggleOnDemandMap}
                className={`watch-map-toggle ${mapRuntime.mode === 'on_demand_map' ? 'is-open' : ''}`}
              >
                <MapIcon className="h-4 w-4" aria-hidden="true" />
                {mapRuntime.mode === 'on_demand_map' ? t('ritual.map.closeMap') : t('ritual.map.onDemandToggle')}
              </button>
              <span className="map-mode-meta">
                {t('watch.mapMode')}: {mapRuntime.mode} · {t('watch.continuousPositioning')}: {mapRuntime.continuousMapPositioningActive ? t('watch.enabled') : t('watch.disabled')}
              </span>
            </div>

            {mapRuntime.mode === 'on_demand_map' && (
              <div
                data-testid="watch-ondemand-map-container"
                onPointerDown={() => setMapRuntime((rt) => recordMapInteraction(rt, simNow))}
                className="space-y-2 pt-3"
              >
                <div data-testid="watch-map-sim-disclaimer" className="watch-map-disclaimer">
                  {t('ritual.map.simulationDisclaimer')}
                </div>
                <OfflineMapView
                  route={state?.storedRoutes.find((item) => item.id === state.activeRouteId)?.waypoints ?? []}
                  watches={
                    state
                      ? [
                          {
                            id: state.watchId,
                            pool_status: 'assigned',
                            current_hotel_id: null,
                            last_lat: state.position.lat,
                            last_lon: state.position.lon
                          }
                        ]
                      : []
                  }
                />
              </div>
            )}
          </section>

          {/* Feature 002 US1/US2: Deterministic Ritual Guidance Panel */}
          <div className="watch-panel-slot">
            <RitualGuidancePanel
              ritualState={ritualState}
              contentPackage={DRAFT_HAJJ_UMRAH_PACKAGE}
              allowedNextStages={allowedNextStages}
              onConfirmStep={handleConfirmStep}
              onReverseLastConfirmation={handleReverseLastConfirmation}
              onRequestGuideReferral={handleRequestGuideReferral}
              onSpeakCurrentStage={speakCurrentRitualInstruction}
              guidanceText={isAr ? currentStageGuidance.ar : currentStageGuidance.en}
              reversalBlockedMessage={reversalBlockedMessage}
            />
          </div>

          {/* Ported standalone prototype: guided pilgrim scenario with route sketch, Ihram reminders & Arabic narration */}
          <GuidedPilgrimJourney onSpeak={speakArabicText} />

        </div>
      </div>
    </div>
  );
}
