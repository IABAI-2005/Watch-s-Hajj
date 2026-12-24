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
  ShieldAlert,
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
  const [mapRuntime, setMapRuntime] = useState<DualModeMapRuntime>(() => createInitialDualModeMapRuntime());
  const [fieldIoTQueue, setFieldIoTQueue] = useState<FieldIoTPacket[]>([]);
  const [fieldIoTStatus, setFieldIoTStatus] = useState<string | null>(null);
  const [correctionWindowMs, setCorrectionWindowMs] = useState<number>(DEFAULT_RITUAL_CORRECTION_WINDOW_MS);
  const [visualPrefMode, setVisualPrefMode] = useState<'simple_primary' | 'high_contrast'>('simple_primary');
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const getArabicRouteInstruction = () => {
    if (!state || !guidance || guidance.direction === 'no_route') return 'لا يوجد مسار ملاحي نشط الآن.';
    const meters = Math.max(0, Math.round(guidance.distanceToNextMeters));
    if (state.navigationState === 'deviated' || guidance.distanceFromRouteMeters > 35) {
      return `أنت خارج المسار المحدد بمقدار ${Math.round(guidance.distanceFromRouteMeters)} متر. توقّف في مكان آمن، واتبع الخريطة المحلية للعودة إلى المسار.`;
    }
    const direction = guidance.direction === 'left' ? 'يسارًا' : guidance.direction === 'right' ? 'يمينًا' : guidance.direction === 'turn_around' ? 'ارجع للخلف' : guidance.direction === 'arrived' ? 'وصلت إلى الوجهة' : 'تابع للأمام';
    return guidance.direction === 'arrived' ? `${direction}.` : `${direction} لمسافة تقارب ${meters} متر.`;
  };

  const speakRouteInstruction = () => {
    const instruction = getArabicRouteInstruction();
    if (!('speechSynthesis' in window)) {
      setVoiceStatus(t('watch.voiceUnsupported'));
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(instruction);
    utterance.lang = 'ar-SA';
    utterance.rate = 0.88;
    utterance.onend = () => setVoiceStatus(t('watch.voiceFinished'));
    utterance.onerror = () => setVoiceStatus(t('watch.voiceError'));
    setVoiceStatus(t('watch.voiceSpeaking'));
    window.speechSynthesis.speak(utterance);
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
    } else {
      setGuideReferralNotice(null);
      emitNeutralFeedback(toneCue, 'short_confirm', 'confirm');
      if (choice === 'completed') {
        enqueueFieldIoTEvent('stage_summary', stageId);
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

  const runAssistantQuery = (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setAssistantError(t('ritual.assistant.emptyError'));
      return;
    }
    setAssistantError(null);
    if (/يمين|يسار|اتجاه|الطريق|المسار|ارجع|أين أنا|فين أنا|where am i|direction|route/i.test(trimmed)) {
      const response: AssistantResponse = {
        outcome: 'answered',
        intentId: 'local_route_guidance',
        messageAr: getArabicRouteInstruction(),
        messageEn: 'Route guidance is available in Arabic from the local route state.',
        audioKey: 'route_guidance_local',
        referToGuide: false
      };
      setAssistantResponse(response);
      emitNeutralFeedback(resolveOfflineAudioCue({ key: response.audioKey, assetCategory: 'neutral_ui_prompt', isReligiousContent: false }, 'pilgrimage_guidance'), 'short_confirm', 'confirm');
      return;
    }
    // Read-only call: bounded assistant is structurally incapable of mutating ritualState
    const response = queryBoundedAssistant(trimmed, ritualState, DRAFT_HAJJ_UMRAH_PACKAGE, assistantEnabled);
    setAssistantResponse(response);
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
    setAssistantError(null);
    emitNeutralFeedback(cue, 'short_confirm', 'confirm');
  };

  const allowedNextStages = getAllowedNextStages(ritualState, DRAFT_HAJJ_UMRAH_PACKAGE);
  const primary = state ? getPrimaryDisplayStatus(state) : 'idle';

  const quickButtons: Array<{ key: QuickInteractionKey; label: string; icon: typeof MapPin; style: string }> = [
    { key: 'where_am_i', label: t('ritual.quick.whereAmI'), icon: MapPin, style: 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50' },
    { key: 'next_step', label: t('ritual.quick.nextStep'), icon: Compass, style: 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50' },
    { key: 'repeat_instructions', label: t('ritual.quick.repeatInstructions'), icon: Repeat, style: 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50' },
    { key: 'completed_step', label: t('ritual.quick.completedStep'), icon: CheckCircle2, style: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100' },
    { key: 'not_sure', label: t('ritual.quick.notSure'), icon: HelpCircle, style: 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100' },
    { key: 'need_help', label: t('ritual.quick.needHelp'), icon: UserCheck, style: 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100' }
  ];

  return (
    <div className="watch-workspace mx-auto max-w-5xl space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900">{t('watch.title')}</h2>
        <div className="flex items-center gap-2">
          <input
            value={watchId}
            onChange={(e) => setWatchId(e.target.value)}
            className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm font-mono"
            aria-label={t('watch.watchId')}
          />
          <button
            type="button"
            onClick={() => void syncFromServer(watchId)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t('watch.syncFromServer')}
          </button>
        </div>
      </div>

      {state && (
        <div className="watch-device-shell">
        <div className="watch-device-screen rounded-3xl border-4 border-slate-800 bg-slate-900 p-6 text-white shadow-xl">
          <div className="mb-4 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1 font-semibold">
              {state.isConnected ? <Wifi className="h-4 w-4 text-emerald-400" /> : <WifiOff className="h-4 w-4 text-amber-400" />}
              {state.isConnected ? t('watch.connected') : t('watch.offline')}
            </span>
            <span className="font-mono">{t('watch.stateEpoch')} {state.stateEpoch}</span>
            <span className={`font-semibold ${state.lowBatteryActive ? 'text-amber-400' : 'text-emerald-300'}`}>
              {state.batteryPct}%
            </span>
          </div>

          {/* Concurrent orthogonal status badges (never erase each other) */}
          <div className="mb-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
            {state.sosActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-white">
                <AlertTriangle className="h-3 w-3" /> {t('watch.sosActive')}
              </span>
            )}
            {state.navigationState === 'deviated' && (
              <span className="rounded-full bg-orange-500 px-2.5 py-0.5 text-white">{t('watch.deviated')}</span>
            )}
            {state.lowBatteryActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-slate-950">
                <BatteryWarning className="h-3 w-3" /> {t('watch.lowBattery')}
              </span>
            )}
            {state.outdatedRouteWarning && (
              <span className="rounded-full bg-yellow-400 px-2.5 py-0.5 text-slate-950">{t('watch.outdatedRoute')}</span>
            )}
          </div>

          {/* Main non-text-only directional cue face */}
          <div
            data-visual-mode={visualPrefMode}
            className={`my-4 flex flex-col items-center justify-center rounded-2xl py-8 ${
              visualPrefMode === 'high_contrast' ? 'bg-black border-2 border-yellow-300' : 'bg-slate-800'
            }`}
          >
            <div className="mb-2 text-emerald-400">{directionIcon(guidance?.direction ?? 'no_route')}</div>
            <div className="text-lg font-bold">{t(`watch.${guidance?.direction ?? 'no_route'}`)}</div>
            <div className="mt-1 text-xs text-slate-300">
              {t('watch.distanceToNext')}: {Math.round(guidance?.distanceToNextMeters ?? 0)}م · {t('watch.distanceFromRoute')}: {Math.round(guidance?.distanceFromRouteMeters ?? 0)}م · {t(`watch.${primary}`)}
            </div>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" data-testid="watch-speak-guidance" onClick={speakRouteInstruction} className="inline-flex items-center gap-2 rounded-full border border-emerald-300/50 bg-emerald-300/10 px-4 py-2 text-xs font-bold text-emerald-100 transition hover:bg-emerald-300/20">
                <Volume2 className="h-4 w-4" /> {t('watch.voiceSpeak')}
              </button>
              <button type="button" data-testid="watch-voice-auto" aria-pressed={voiceEnabled} onClick={() => setVoiceEnabled((enabled) => !enabled)} className={`rounded-full border px-3 py-2 text-xs font-semibold ${voiceEnabled ? 'border-emerald-300 bg-emerald-300 text-slate-950' : 'border-slate-500 text-slate-200'}`}>
                {voiceEnabled ? t('watch.voiceAutoOn') : t('watch.voiceAutoOff')}
              </button>
            </div>
            {voiceStatus && <div role="status" className="mt-2 text-center text-[11px] text-slate-300">{voiceStatus}</div>}
            <div className="mt-3 flex items-center gap-4 text-xs text-slate-400">
              <span className={`inline-flex items-center gap-1 ${guidance?.vibrate || state.sosActive ? 'text-amber-300 font-semibold' : ''}`}>
                <Vibrate className="h-3.5 w-3.5" /> {t('watch.vibrate')}
              </span>
              <span className={`inline-flex items-center gap-1 ${guidance?.soundCue !== 'none' || state.sosActive ? 'text-emerald-300 font-semibold' : ''}`}>
                <Volume2 className="h-3.5 w-3.5" /> {t('watch.sound')}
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
            className={`relative w-full overflow-hidden rounded-xl py-4 text-sm font-extrabold tracking-wide text-white ${
              state.sosActive ? 'bg-red-700' : 'bg-red-600 hover:bg-red-500'
            }`}
          >
            {holding && (
              <span
                className="absolute inset-y-0 start-0 bg-red-900/60"
                style={{ width: `${holdProgress}%` }}
              />
            )}
            <span className="relative z-10">{t('watch.holdSos')}</span>
          </button>

          {state.sosActive && (
            <p className="mt-2 text-center text-[11px] text-red-200">{t('watch.sosNoCancel')}</p>
          )}
        </div>
        </div>
      )}

      {/* Simulation controls */}
      {state && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
          <button
            type="button"
            data-testid="watch-offline-toggle"
            onClick={() => void toggleOffline()}
            className={`rounded-lg border px-3 py-1.5 font-medium ${
              state.isConnected ? 'border-slate-300 bg-white' : 'border-amber-500 bg-amber-50 text-amber-900'
            }`}
          >
            {t('watch.offlineToggle')}: {state.isConnected ? t('watch.disabled') : t('watch.enabled')}
          </button>
          <button
            type="button"
            data-testid="watch-sim-step-along"
            onClick={() => void stepWatch(0.0002, 0.0002, 10_000)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium hover:bg-slate-50"
          >
            {t('watch.stepAlong')}
          </button>
          <button
            type="button"
            data-testid="watch-sim-step-off"
            onClick={() => void stepWatch(0, 0.0004, 65_000)}
            className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-1.5 font-medium text-orange-900 hover:bg-orange-100"
          >
            {t('watch.stepOff')}
          </button>
          <button
            type="button"
            onClick={() => setState({ ...state, batteryPct: state.batteryPct > 20 ? 15 : 85 })}
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-medium text-amber-900"
          >
            {t('watch.batteryControl')}: {state.batteryPct > 20 ? t('watch.dropBattery') : t('watch.chargeBattery')}
          </button>
          <span className="ms-auto font-mono text-slate-600" data-testid="watch-field-iot-queue">
            {t('watch.queuedPackets')}: {state.offlineQueue.length} · {t('watch.fieldIoT')}: {fieldIoTQueue.length}
          </span>
        </div>
      )}

      {fieldIoTStatus && <p className="text-[11px] font-mono text-slate-500">{fieldIoTStatus}</p>}
      {statusMsg && <p className="text-xs text-slate-600">{statusMsg}</p>}

      {/* Feature 002 US3: Dual-Mode Offline Watch Map Toggle (FR-015–FR-018, SC-007) */}
      <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="watch-map-toggle"
            onClick={toggleOnDemandMap}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              mapRuntime.mode === 'on_demand_map'
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            <MapIcon className="h-4 w-4" />
            {mapRuntime.mode === 'on_demand_map' ? t('ritual.map.closeMap') : t('ritual.map.onDemandToggle')}
          </button>
          <span className="font-mono text-[11px] text-slate-500">
            {t('watch.mapMode')}: {mapRuntime.mode} · {t('watch.continuousPositioning')}: {mapRuntime.continuousMapPositioningActive ? t('watch.enabled') : t('watch.disabled')}
          </span>
        </div>

        {mapRuntime.mode === 'on_demand_map' && (
          <div
            data-testid="watch-ondemand-map-container"
            onPointerDown={() => setMapRuntime((rt) => recordMapInteraction(rt, simNow))}
            className="space-y-2"
          >
            <div
              data-testid="watch-map-sim-disclaimer"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950"
            >
              {t('ritual.map.simulationDisclaimer')}
            </div>
            <OfflineMapView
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

      {/* Feature 002 US2: Six Large Accessible Quick Contextual Controls (FR-013) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {PATHWAY_OPTIONS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setPathwayType(p);
                  resetLocalRitual(watchId, p);
                }}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                  pathwayType === p
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t(`ritual.pathway.${p}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {quickButtons.map(({ key, label, icon: Icon, style }) => (
            <button
              key={key}
              type="button"
              data-testid={`quick-btn-${key}`}
              onClick={() => handleQuickInteraction(key)}
              className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold shadow-sm transition ${style}`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="leading-tight text-center">{label}</span>
            </button>
          ))}
        </div>

        {/* Local Neutral Audio Cue & Distinct Haptic Indicator */}
        {(lastAudioCue || lastHaptic) && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            {lastAudioCue && (
              <span className="inline-flex items-center gap-1.5" data-testid="watch-audio-cue-badge">
                <Volume2 className="h-3.5 w-3.5 text-emerald-700" />
                <span className="font-semibold">{t('ritual.audio.cueLabel')}:</span>
                <span className="font-mono text-[11px]">{lastAudioCue.clipKeys.join(' + ')}</span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                  {lastAudioCue.uiLabelBadge ?? lastAudioCue.blockedReason}
                </span>
              </span>
            )}
            {lastHaptic && (
              <span className="inline-flex items-center gap-1.5 ms-auto" data-testid="watch-haptic-badge">
                <Vibrate className="h-3.5 w-3.5 text-indigo-700" />
                <span className="font-semibold">{t('ritual.audio.hapticLabel')}:</span>
                <span>{t(`ritual.audio.haptic.${lastHaptic.pattern}`)}</span>
              </span>
            )}
          </div>
        )}

        {guideReferralNotice && (
          <div
            role="status"
            data-testid="watch-guide-referral-notice"
            className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-900"
          >
            <UserCheck className="h-4 w-4 shrink-0" />
            <span>{guideReferralNotice}</span>
          </div>
        )}
      </section>

      {/* Feature 002 US1/US2: Deterministic Ritual Guidance Panel */}
      <RitualGuidancePanel
        ritualState={ritualState}
        contentPackage={DRAFT_HAJJ_UMRAH_PACKAGE}
        allowedNextStages={allowedNextStages}
        onConfirmStep={handleConfirmStep}
        onReverseLastConfirmation={handleReverseLastConfirmation}
        onRequestGuideReferral={handleRequestGuideReferral}
        reversalBlockedMessage={reversalBlockedMessage}
      />

      {/* Feature 002 US2: Bounded Arabic Assistant + Deterministic Fallback Toggle (FR-009–FR-011, SC-006) */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-slate-700" />
            <h3 className="text-sm font-bold text-slate-900">{t('ritual.assistant.title')}</h3>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              data-testid="assistant-fallback-toggle"
              checked={assistantEnabled}
              onChange={(e) => setAssistantEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>
              {assistantEnabled ? t('ritual.assistant.toggleEnabled') : t('ritual.assistant.toggleDisabled')}
            </span>
          </label>
        </div>

        {!assistantEnabled && (
          <div
            role="status"
            data-testid="assistant-fallback-banner"
            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
          >
            {t('ritual.assistant.fallbackBanner')}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAssistantQuery(assistantQuery);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            data-testid="assistant-query-input"
            value={assistantQuery}
            onChange={(e) => setAssistantQuery(e.target.value)}
            placeholder={t('ritual.assistant.placeholder')}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="submit"
            data-testid="assistant-query-submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            {t('ritual.assistant.askButton')}
          </button>
        </form>

        {assistantError && (
          <p className="text-xs font-medium text-red-700" role="alert">
            {assistantError}
          </p>
        )}

        {assistantResponse && (
          <div
            data-testid="assistant-response-card"
            className={`rounded-lg border p-3 text-sm space-y-1 ${
              assistantResponse.outcome === 'answered'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : assistantResponse.outcome === 'assistant_unavailable_deterministic_fallback'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-red-200 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span>{t(`ritual.assistant.outcome.${assistantResponse.outcome}`)}</span>
              {assistantResponse.intentId && (
                <span className="font-mono text-[11px] opacity-80">{assistantResponse.intentId}</span>
              )}
            </div>
            <p className="leading-relaxed">
              {isAr ? assistantResponse.messageAr : assistantResponse.messageEn}
            </p>
          </div>
        )}

        {/* Controlled Voice-Input Simulation Drawer (explicitly non-ASR per FR-014 & M3) */}
        <div
          data-testid="simulated-voice-drawer"
          className="rounded-lg border border-amber-300 bg-amber-50/70 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
              <Mic className="h-4 w-4 text-amber-700" />
              {t('ritual.assistant.voiceDrawerTitle')}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500 bg-amber-200 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-950">
              <ShieldAlert className="h-3.5 w-3.5" />
              {t('ritual.disclaimers.nonAsr')}
            </span>
          </div>
          <p className="text-[11px] text-amber-950">{t('ritual.assistant.voiceDrawerHint')}</p>
          <div className="flex flex-wrap gap-1.5">
            {SIMULATED_VOICE_PHRASES.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`voice-chip-${item.id}`}
                onClick={() => {
                  setAssistantQuery(item.phrase);
                  runAssistantQuery(item.phrase);
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  item.category === 'supported'
                    ? 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                    : 'border-red-300 bg-white text-red-800 hover:bg-red-50'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
