import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Clock,
  LocateFixed,
  MapPin,
  MapPinOff,
  Radio,
  ShieldAlert,
  Watch
} from 'lucide-react';
import {
  DEFAULT_WATCH_THRESHOLDS,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  type LoRaPayload,
  type UplinkResponse
} from '@spw/watch-core';
import { apiFetch, ApiError } from '../api/client.ts';
import { STATIC_DEMO_MODE } from '../api/mode.ts';
import { LocaleSwitcher } from '../components/LocaleSwitcher.tsx';

interface StageInfo {
  stageId: string;
  pathwayType: string;
  packageId: string | null;
  contentVersion: string | null;
  approvalStatus: string | null;
}

interface JourneyInfo {
  id: string;
  pathwayType: string;
  status: string;
  currentStageSummary: string | null;
}

interface PilgrimWatchState {
  watchId: string;
  poolStatus: string;
  stateEpoch: number;
  hasPilgrimData: boolean;
  stage: StageInfo | null;
  journey: JourneyInfo | null;
  simNowMs: number;
}

interface Fix {
  lat: number;
  lon: number;
  accuracy: number;
  atWallMs: number;
}

interface BatteryState {
  supported: boolean | null;
  pct: number | null;
  charging: boolean | null;
}

interface BatteryLike {
  level: number;
  charging: boolean;
  addEventListener(type: string, listener: () => void): void;
}

type NavigatorWithBattery = Navigator & { getBattery?: () => Promise<BatteryLike> };

type SessionPhase = 'loading' | 'ready' | 'need-code' | 'static-demo' | 'invalid' | 'unreachable' | 'revoked';
type GeoStatus = 'idle' | 'requesting' | 'watching' | 'denied' | 'unavailable' | 'timed_out' | 'unsupported' | 'insecure';
type SosStatus = 'idle' | 'sending' | 'sent' | 'queued' | 'error';

const REPORT_INTERVAL_MS = 10_000;
const FRESH_FIX_MAX_AGE_MS = 30_000;
const MAX_QUEUE = 100;

function makeEventId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `phone-${crypto.randomUUID()}`;
    }
  } catch {
    // fall through to timestamp-based id
  }
  return `phone-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" dir="auto">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-700 text-white">
              <Watch size={18} aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <div className="text-sm font-bold">Smart Pilgrim Watch</div>
              <div className="text-[11px] text-slate-500">Pilgrim phone page · demo</div>
            </div>
          </div>
          <LocaleSwitcher isAuthenticated={false} />
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-5">{children}</main>
    </div>
  );
}

/**
 * Pilgrim phone page (Review Steps 0/2/3/4, D-052).
 * Shows ONLY the watch the access code belongs to, its current ritual stage, live position /
 * battery status, and the 3-second SOS hold. No operator controls, no watch-ID field, no duty cycle.
 * Real browser geolocation and Battery APIs are used when available; unknown values stay unknown.
 */
export function PilgrimPage({ code }: { code: string }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [phase, setPhase] = useState<SessionPhase>('loading');
  const [watch, setWatch] = useState<PilgrimWatchState | null>(null);
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [geoStatus, setGeoStatus] = useState<GeoStatus>('idle');
  const [position, setPosition] = useState<Fix | null>(null);
  const [lastKnown, setLastKnown] = useState<Fix | null>(null);
  const [battery, setBattery] = useState<BatteryState>({ supported: null, pct: null, charging: null });
  const [queueLength, setQueueLength] = useState(0);
  const [lastReport, setLastReport] = useState<{ eventType: string; withPosition: boolean; wallMs: number } | null>(null);
  const [reportNote, setReportNote] = useState<string | null>(null);
  const [sosStatus, setSosStatus] = useState<SosStatus>('idle');
  const [sosMessage, setSosMessage] = useState<string | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);

  const watchRef = useRef<PilgrimWatchState | null>(null);
  const positionRef = useRef<Fix | null>(null);
  const batteryRef = useRef<BatteryState>({ supported: null, pct: null, charging: null });
  const queueRef = useRef<LoRaPayload[]>([]);
  const sendingRef = useRef(false);
  const sosSendingRef = useRef(false);
  const seqRef = useRef(0);
  const geoWatchIdRef = useRef<number | null>(null);
  const sosHoldingRef = useRef(false);
  const sosStartRef = useRef<number | null>(null);
  const sosRafRef = useRef<number | null>(null);
  const phaseRef = useRef<SessionPhase>('loading');
  phaseRef.current = phase;

  const applyWatchState = useCallback((next: PilgrimWatchState) => {
    watchRef.current = next;
    setWatch(next);
  }, []);

  const refreshWatch = useCallback(async (): Promise<boolean> => {
    if (STATIC_DEMO_MODE) return false;
    try {
      const next = await apiFetch<PilgrimWatchState>('/api/v1/pilgrim/me');
      applyWatchState(next);
      return true;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        if (geoWatchIdRef.current !== null) {
          navigator.geolocation.clearWatch(geoWatchIdRef.current);
          geoWatchIdRef.current = null;
        }
        setPhase('revoked');
      }
      return false;
    }
  }, [applyWatchState]);

  // 1. Exchange the per-watch code (or reuse the watch session via the code exchange).
  useEffect(() => {
    if (STATIC_DEMO_MODE) {
      setPhase('static-demo');
      return;
    }
    if (!code) {
      setPhase('need-code');
      return;
    }
    let active = true;
    setPhase('loading');
    void (async () => {
      try {
        const next = await apiFetch<PilgrimWatchState>('/api/v1/pilgrim/session', {
          method: 'POST',
          body: JSON.stringify({ code })
        });
        if (!active) return;
        applyWatchState(next);
        setPhase('ready');
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && [400, 401, 403, 404].includes(err.status)) {
          setPhase('invalid');
        } else {
          setPhase('unreachable');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [code, applyWatchState]);

  // 2. Real browser geolocation (permission prompt, watchPosition, honest failure states).
  const startTracking = useCallback(() => {
    if (STATIC_DEMO_MODE) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      setGeoStatus('unsupported');
      return;
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setGeoStatus('insecure');
      return;
    }
    if (geoWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
    setGeoStatus('requesting');
    geoWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const fix: Fix = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          atWallMs: Date.now()
        };
        positionRef.current = fix;
        setPosition(fix);
        setLastKnown(fix);
        setGeoStatus('watching');
      },
      (err) => {
        positionRef.current = null;
        setPosition(null);
        if (err.code === err.PERMISSION_DENIED) {
          if (geoWatchIdRef.current !== null) {
            navigator.geolocation.clearWatch(geoWatchIdRef.current);
            geoWatchIdRef.current = null;
          }
          setGeoStatus('denied');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoStatus('unavailable');
        } else {
          setGeoStatus('timed_out');
        }
      },
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 }
    );
  }, []);

  useEffect(() => {
    if (phase !== 'ready') return;
    startTracking();
    return () => {
      if (geoWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
    };
  }, [phase, startTracking]);

  // 3. Real browser battery reading when exposed (Chrome/Android); otherwise stays unknown.
  useEffect(() => {
    if (phase !== 'ready' || STATIC_DEMO_MODE) return;
    let active = true;
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') {
      const unknown: BatteryState = { supported: false, pct: null, charging: null };
      batteryRef.current = unknown;
      setBattery(unknown);
      return;
    }
    void nav
      .getBattery()
      .then((b) => {
        if (!active) return;
        const update = () => {
          if (!active) return;
          const next: BatteryState = {
            supported: true,
            pct: Math.max(0, Math.min(100, Math.round(b.level * 100))),
            charging: Boolean(b.charging)
          };
          batteryRef.current = next;
          setBattery(next);
        };
        update();
        b.addEventListener('levelchange', update);
        b.addEventListener('chargingchange', update);
      })
      .catch(() => {
        if (!active) return;
        const unknown: BatteryState = { supported: false, pct: null, charging: null };
        batteryRef.current = unknown;
        setBattery(unknown);
      });
    return () => {
      active = false;
    };
  }, [phase]);

  // 4. Keep the watch state / simulation clock fresh and detect revocation.
  useEffect(() => {
    if (phase !== 'ready') return;
    const id = window.setInterval(() => {
      void refreshWatch();
    }, 30_000);
    return () => window.clearInterval(id);
  }, [phase, refreshWatch]);

  const reportOutcome = useCallback((payload: LoRaPayload, res: UplinkResponse) => {
    const current = watchRef.current;
    if (current && res.stateEpoch !== current.stateEpoch) {
      const updated = { ...current, stateEpoch: res.stateEpoch };
      watchRef.current = updated;
      setWatch(updated);
    }
    setLastReport({
      eventType: payload.eventType,
      withPosition: payload.lat !== null && payload.lon !== null,
      wallMs: Date.now()
    });
    setReportNote(null);
  }, []);

  const flushQueue = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      while (queueRef.current.length > 0 && phaseRef.current === 'ready') {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        const payload = queueRef.current[0];
        try {
          const res = await apiFetch<UplinkResponse>('/api/v1/telemetry/uplink', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
          queueRef.current.shift();
          setQueueLength(queueRef.current.length);
          reportOutcome(payload, res);
        } catch (err) {
          if (err instanceof ApiError) {
            queueRef.current.shift();
            setQueueLength(queueRef.current.length);
            if (err.status === 401 || err.status === 403) {
              queueRef.current = [];
              setQueueLength(0);
              setPhase('revoked');
              break;
            }
            if (err.status === 409) {
              // Stale epoch: refresh the epoch; the next fresh fix will report with it.
              await refreshWatch();
              setReportNote(t('pilgrim.staleResync'));
              break;
            }
            setReportNote(t('pilgrim.reportRejected'));
            continue;
          }
          // Network failure: keep the payload queued and retry when back online.
          setReportNote(t('pilgrim.offlineQueued'));
          break;
        }
      }
    } finally {
      sendingRef.current = false;
    }
  }, [refreshWatch, reportOutcome, t]);

  const makePayload = useCallback((eventType: 'location' | 'sos'): LoRaPayload | null => {
    const current = watchRef.current;
    if (!current) return null;
    const fix = positionRef.current;
    const freshFix = fix && Date.now() - fix.atWallMs <= FRESH_FIX_MAX_AGE_MS ? fix : null;
    if (eventType === 'location' && !freshFix) return null;
    const bat = batteryRef.current;
    seqRef.current += 1;
    return {
      watchId: current.watchId,
      clientEventId: makeEventId(),
      seq: seqRef.current,
      stateEpoch: current.stateEpoch,
      // The server replaces this with its simulation clock for watch sessions.
      simTimestampMs: Date.now(),
      lat: freshFix ? freshFix.lat : null,
      lon: freshFix ? freshFix.lon : null,
      batteryPct: bat.pct,
      connectionStatus: typeof navigator !== 'undefined' && navigator.onLine ? 'connected' : 'offline',
      routeStatus: 'no_route',
      eventType
    };
  }, []);

  const enqueue = useCallback(
    (payload: LoRaPayload) => {
      if (queueRef.current.length >= MAX_QUEUE) queueRef.current.shift();
      queueRef.current.push(payload);
      setQueueLength(queueRef.current.length);
      if (typeof navigator === 'undefined' || navigator.onLine) void flushQueue();
    },
    [flushQueue]
  );

  // 5. Online/offline detection; flush queued reports when connectivity returns.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      void flushQueue();
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [flushQueue]);

  // 6. Periodic real position reports every 10 s while a fresh fix exists.
  useEffect(() => {
    if (phase !== 'ready') return;
    const id = window.setInterval(() => {
      const payload = makePayload('location');
      if (payload) enqueue(payload);
    }, REPORT_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [phase, makePayload, enqueue]);

  // 7. Existing 3-second SOS hold threshold, wired to the watch-scoped session.
  const triggerSos = useCallback(async () => {
    if (sosSendingRef.current || phaseRef.current !== 'ready') return;
    const payload = makePayload('sos');
    if (!payload) return;
    sosSendingRef.current = true;
    setSosStatus('sending');
    setSosMessage(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        enqueue(payload);
        setSosStatus('queued');
        setSosMessage(t('pilgrim.sosQueuedOffline'));
        return;
      }
      try {
        const res = await apiFetch<UplinkResponse>('/api/v1/telemetry/uplink', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        reportOutcome(payload, res);
        setSosStatus('sent');
        setSosMessage(payload.lat === null ? t('pilgrim.sosSentNoLocation') : t('pilgrim.sosSent'));
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 401 || err.status === 403) {
            setPhase('revoked');
            setSosStatus('error');
            setSosMessage(t('pilgrim.sessionRevoked'));
          } else if (err.status === 409) {
            setSosStatus('error');
            setSosMessage(t('pilgrim.staleResync'));
            await refreshWatch();
          } else {
            setSosStatus('error');
            setSosMessage(t('pilgrim.reportRejected'));
          }
        } else {
          // Network dropped mid-request: queue once; dedupe uses clientEventId.
          enqueue(payload);
          setSosStatus('queued');
          setSosMessage(t('pilgrim.sosQueuedOffline'));
        }
      }
    } finally {
      sosSendingRef.current = false;
    }
  }, [enqueue, makePayload, refreshWatch, reportOutcome, t]);

  const cancelSosHold = useCallback(() => {
    sosHoldingRef.current = false;
    sosStartRef.current = null;
    if (sosRafRef.current !== null) {
      window.cancelAnimationFrame(sosRafRef.current);
      sosRafRef.current = null;
    }
    setHoldProgress(0);
  }, []);

  const startSosHold = useCallback(() => {
    if (sosHoldingRef.current || sosSendingRef.current || phaseRef.current !== 'ready') return;
    sosHoldingRef.current = true;
    sosStartRef.current = performance.now();
    setHoldProgress(0);
    const tick = () => {
      if (!sosHoldingRef.current || sosStartRef.current === null) return;
      const elapsed = performance.now() - sosStartRef.current;
      const progress = Math.min(1, elapsed / DEFAULT_WATCH_THRESHOLDS.sosLongPressMs);
      setHoldProgress(progress);
      if (progress >= 1) {
        sosHoldingRef.current = false;
        sosStartRef.current = null;
        sosRafRef.current = null;
        setHoldProgress(0);
        void triggerSos();
      } else {
        sosRafRef.current = window.requestAnimationFrame(tick);
      }
    };
    sosRafRef.current = window.requestAnimationFrame(tick);
  }, [triggerSos]);

  useEffect(() => () => {
    sosHoldingRef.current = false;
    if (sosRafRef.current !== null) window.cancelAnimationFrame(sosRafRef.current);
    if (geoWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
    }
  }, []);

  const stageLabel = useMemo(() => {
    const stage = watch?.stage;
    if (!stage) return null;
    if (stage.packageId && stage.packageId !== DRAFT_HAJJ_UMRAH_PACKAGE.id) return stage.stageId;
    const pathway = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[stage.pathwayType as keyof typeof DRAFT_HAJJ_UMRAH_PACKAGE.pathways];
    const node = pathway?.stages.find((s) => s.stageId === stage.stageId);
    return node ? (isAr ? node.labelAr : node.labelEn) : stage.stageId;
  }, [watch, isAr]);

  // ----- Non-ready states (never blank) -----
  if (phase === 'loading') {
    return (
      <Shell>
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600" role="status">
          {t('common.loading')}
        </div>
      </Shell>
    );
  }
  if (phase === 'need-code') {
    return (
      <Shell>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950" role="alert">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4" /> {t('pilgrim.needCodeTitle')}
          </div>
          <p>{t('pilgrim.needCodeBody')}</p>
        </div>
      </Shell>
    );
  }
  if (phase === 'static-demo') {
    return (
      <Shell>
        <div className="rounded-xl border border-sky-300 bg-sky-50 p-5 text-sm text-sky-950" role="status">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <ShieldAlert className="h-4 w-4" /> {t('pilgrim.staticDemoTitle')}
          </div>
          <p>{t('pilgrim.staticDemoBody')}</p>
        </div>
      </Shell>
    );
  }
  if (phase === 'invalid') {
    return (
      <Shell>
        <div className="rounded-xl border border-red-300 bg-red-50 p-5 text-sm text-red-950" role="alert" data-testid="pilgrim-invalid-code">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4" /> {t('pilgrim.invalidTitle')}
          </div>
          <p>{t('pilgrim.invalidBody')}</p>
        </div>
      </Shell>
    );
  }
  if (phase === 'unreachable') {
    return (
      <Shell>
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950" role="alert">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4" /> {t('pilgrim.unreachableTitle')}
          </div>
          <p>{t('pilgrim.unreachableBody')}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white"
          >
            {t('common.refresh')}
          </button>
        </div>
      </Shell>
    );
  }
  if (phase === 'revoked' || !watch) {
    return (
      <Shell>
        <div className="rounded-xl border border-red-300 bg-red-50 p-5 text-sm text-red-950" role="alert" data-testid="pilgrim-session-revoked">
          <div className="mb-1 flex items-center gap-2 font-bold">
            <ShieldAlert className="h-4 w-4" /> {t('pilgrim.sessionRevokedTitle')}
          </div>
          <p>{t('pilgrim.sessionRevoked')}</p>
        </div>
      </Shell>
    );
  }

  const isDraftStage = watch.stage?.approvalStatus === 'draft_synthetic';
  const withPosition = position !== null;
  const batteryKnown = battery.supported === true && battery.pct !== null;
  const sosHolding = holdProgress > 0;

  return (
    <Shell>
      {/* Watch identity */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="pilgrim-watch-heading">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-slate-500">{t('pilgrim.yourWatch')}</div>
            <h1 id="pilgrim-watch-heading" className="font-mono text-2xl font-bold text-slate-900" data-testid="pilgrim-watch-id">
              {watch.watchId}
            </h1>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('pilgrim.sessionActive')}
          </span>
        </div>
        <p className="mt-2 text-xs text-slate-500">{t('pilgrim.watchScopeNote')}</p>
      </section>

      {/* Current ritual stage */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm" aria-labelledby="pilgrim-stage-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="pilgrim-stage-heading" className="text-xs font-semibold text-slate-500">
            {t('pilgrim.currentStage')}
          </h2>
          {watch.stage && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                isDraftStage ? 'border border-amber-300 bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
              }`}
            >
              {isDraftStage ? t('ritual.badge.draft_synthetic') : watch.stage.approvalStatus ?? ''}
            </span>
          )}
        </div>
        {watch.stage && stageLabel ? (
          <>
            <div className="mt-1 text-xl font-bold text-slate-900" data-testid="pilgrim-current-stage">
              {stageLabel}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {t(`ritual.pathway.${watch.stage.pathwayType}`)}
              {watch.stage.contentVersion ? ` · ${watch.stage.contentVersion}` : ''}
            </p>
          </>
        ) : watch.journey?.currentStageSummary ? (
          <div className="mt-1 text-lg font-bold text-slate-900" data-testid="pilgrim-current-stage">
            {watch.journey.currentStageSummary}
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-600" data-testid="pilgrim-current-stage">
            {t('pilgrim.noStage')}
          </p>
        )}
        <p className="mt-2 text-[11px] text-slate-500">{t('pilgrim.stageLocationNote')}</p>
      </section>

      {/* Position status — real browser geolocation only */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-2" aria-labelledby="pilgrim-location-heading">
        <h2 id="pilgrim-location-heading" className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
          <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {t('pilgrim.positionTitle')}
        </h2>
        <div className="flex items-start gap-2 text-sm">
          {withPosition ? (
            <>
              <LocateFixed className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <div data-testid="pilgrim-position-status">
                <div className="font-semibold text-slate-900">{t('pilgrim.geo.watching.title')}</div>
                <div className="font-mono text-xs text-slate-600" dir="ltr">
                  {position.lat.toFixed(5)}, {position.lon.toFixed(5)} · ±{Math.round(position.accuracy)} m
                </div>
              </div>
            </>
          ) : (
            <>
              <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div data-testid="pilgrim-position-status">
                <div className="font-semibold text-slate-900">{t(`pilgrim.geo.${geoStatus}.title`)}</div>
                <div className="text-xs text-slate-600">{t(`pilgrim.geo.${geoStatus}.body`)}</div>
                {lastKnown && (
                  <div className="mt-1 text-[11px] text-slate-500">
                    {t('pilgrim.geo.lastKnownOnly', {
                      lat: lastKnown.lat.toFixed(5),
                      lon: lastKnown.lon.toFixed(5),
                      time: new Date(lastKnown.atWallMs).toLocaleTimeString()
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        {geoStatus !== 'watching' && geoStatus !== 'requesting' && (
          <button
            type="button"
            onClick={startTracking}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {t('pilgrim.geo.retry')}
          </button>
        )}
      </section>

      {/* Battery + connection status */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-sm space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <BatteryCharging className="h-3.5 w-3.5" aria-hidden="true" /> {t('pilgrim.batteryTitle')}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              online ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-100 text-amber-900'
            }`}
            data-testid="pilgrim-online-status"
          >
            <Radio className="h-3 w-3" aria-hidden="true" />
            {online ? t('pilgrim.online') : t('pilgrim.offline')}
          </span>
        </div>
        <div data-testid="pilgrim-battery-status">
          {batteryKnown ? (
            <span className="font-semibold text-slate-900">
              {battery.pct}% {battery.charging ? `· ${t('pilgrim.charging')}` : ''}
            </span>
          ) : (
            <span className="text-xs text-slate-600">{t('pilgrim.batteryUnknown')}</span>
          )}
        </div>
        <div className="border-t border-slate-100 pt-2 text-xs text-slate-600" data-testid="pilgrim-report-status">
          {queueLength > 0 && (
            <div className="font-medium text-amber-800">{t('pilgrim.queuedCount', { count: queueLength })}</div>
          )}
          {lastReport ? (
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {lastReport.eventType === 'sos'
                  ? t('pilgrim.lastSosReported')
                  : lastReport.withPosition
                    ? t('pilgrim.lastPositionReported')
                    : t('pilgrim.lastEventReported')}
                {' · '}
                {new Date(lastReport.wallMs).toLocaleTimeString()}
              </span>
            </div>
          ) : (
            <span>{t('pilgrim.noReportYet')}</span>
          )}
          {reportNote && <div className="mt-1 text-amber-800">{reportNote}</div>}
        </div>
      </section>

      {/* SOS — existing 3-second hold wired to the watch session */}
      <section className="rounded-xl border border-red-200 bg-red-50/80 p-4 space-y-2" aria-labelledby="pilgrim-sos-heading">
        <h2 id="pilgrim-sos-heading" className="flex items-center gap-1.5 text-sm font-bold text-red-950">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" /> {t('pilgrim.sosTitle')}
        </h2>
        <p className="text-xs text-red-900">{t('pilgrim.sosHoldHint')}</p>
        <button
          type="button"
          data-testid="pilgrim-sos-button"
          disabled={sosStatus === 'sending'}
          aria-pressed={sosHolding}
          onPointerDown={(event) => {
            event.preventDefault();
            try {
              event.currentTarget.setPointerCapture?.(event.pointerId);
            } catch {
              // pointer capture is best-effort
            }
            startSosHold();
          }}
          onPointerUp={cancelSosHold}
          onPointerCancel={cancelSosHold}
          onPointerLeave={cancelSosHold}
          onLostPointerCapture={cancelSosHold}
          onKeyDown={(event) => {
            if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
              event.preventDefault();
              startSosHold();
            }
          }}
          onKeyUp={(event) => {
            if (event.key === ' ' || event.key === 'Enter') {
              event.preventDefault();
              cancelSosHold();
            }
          }}
          onBlur={cancelSosHold}
          onContextMenu={(event) => event.preventDefault()}
          className="relative w-full touch-none select-none overflow-hidden rounded-xl bg-red-700 px-4 py-4 text-base font-bold text-white shadow-sm disabled:opacity-60"
          style={{ touchAction: 'none' }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 start-0 bg-red-900/60"
            style={{ width: `${Math.round(holdProgress * 100)}%` }}
          />
          <span className="relative">
            {sosStatus === 'sending' ? t('pilgrim.sosSending') : t('pilgrim.sosButton')}
          </span>
        </button>
        {sosMessage && (
          <div
            role={sosStatus === 'sent' || sosStatus === 'queued' ? 'status' : 'alert'}
            data-testid="pilgrim-sos-message"
            className={`rounded-lg px-3 py-2 text-xs font-medium ${
              sosStatus === 'sent'
                ? 'bg-emerald-100 text-emerald-900'
                : sosStatus === 'error'
                  ? 'bg-red-100 text-red-900'
                  : 'bg-amber-100 text-amber-950'
            }`}
          >
            {sosMessage}
          </div>
        )}
        <p className="text-[11px] text-red-900">{t('pilgrim.sosUnknownLocationNote')}</p>
      </section>

      {/* Honest demo / safety framing */}
      <footer className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-950">
        {t('pilgrim.demoFooter')}
      </footer>
    </Shell>
  );
}
