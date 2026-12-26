import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ShieldAlert,
  Watch
} from 'lucide-react';
import {
  computeBackoffMs,
  confirmRitualStep,
  createInitialRitualState,
  decideNextInstruction,
  DEFAULT_WATCH_THRESHOLDS,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  pointToRouteDistanceMeters,
  type ActivityTimeWindow,
  type ConfirmationChoice,
  type DutyCycleMode,
  type FieldIoTPacket,
  type LatLon,
  type LocalRitualState,
  type LoRaPayload,
  type PathwayType,
  type PresetMessageEventType,
  type TurnPoint,
  type WaypointRoute
} from '@spw/watch-core';
import { ApiError } from '../api/client.ts';
import { STATIC_DEMO_MODE } from '../api/mode.ts';
import { LocaleSwitcher } from '../components/LocaleSwitcher.tsx';
import { WatchAudioPanel } from '../components/watch/WatchAudioPanel.tsx';
import { WatchDayView } from '../components/watch/WatchDayView.tsx';
import { WatchFace } from '../components/watch/WatchFace.tsx';
import { WatchHelpSheet, type HelpMessageStatus } from '../components/watch/WatchHelpSheet.tsx';
import { WatchOnDemandMap } from '../components/watch/WatchOnDemandMap.tsx';
import {
  captureDeviceTimestamps,
  isPositionStale,
  secondsSinceTimestamp
} from '../lib/timestamp.ts';
import { createBrowserAudioAdapter } from '../watch/adapters/audio.adapter.ts';
import { createBrowserBatteryAdapter, type BatteryReading } from '../watch/adapters/battery.adapter.ts';
import { createBrowserGpsAdapter, type GpsFix, type GpsPermissionState } from '../watch/adapters/gps.adapter.ts';
import { createBrowserStorageAdapter } from '../watch/adapters/storage.adapter.ts';
import { createBrowserTransportAdapter } from '../watch/adapters/transport.adapter.ts';
import { createWatchOutboxSync, getEffectiveLocalSamplingMs } from '../watch/outbox-sync.ts';
import { cacheWatchPackageUrls } from '../registerServiceWorker.ts';
import {
  syncWatchHotelPackage,
  type HotelPackagePayload,
  type VerifiedHotelPackage
} from '../watch/package-sync.ts';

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

interface PilgrimAssemblyPoint extends LatLon {
  id?: string;
  groupId?: string;
  nameAr?: string;
  nameEn?: string;
  labelAr?: string;
  labelEn?: string;
  radiusM?: number;
}

interface PilgrimPlanSummary {
  room: string | null;
  camp: string | null;
  tent: string | null;
  assemblyPoint: PilgrimAssemblyPoint | null;
  hotelPackage: { id: string; version: number; checksumSha256: string } | null;
}

interface PilgrimWatchState {
  watchId: string;
  poolStatus: string;
  stateEpoch: number;
  dutyCycleMode?: DutyCycleMode;
  hasPilgrimData: boolean;
  stage: StageInfo | null;
  journey: JourneyInfo | null;
  activeRoute?: WaypointRoute | null;
  turnPoints?: TurnPoint[];
  activityTimes?: ActivityTimeWindow[];
  assemblyPoint?: PilgrimAssemblyPoint | null;
  pilgrimPlan?: PilgrimPlanSummary | null;
  missingDayScript?: boolean;
  simNowMs: number;
}

type SessionPhase = 'loading' | 'ready' | 'need-code' | 'static-demo' | 'invalid' | 'unreachable' | 'revoked';
type SosStatus = 'idle' | 'sending' | 'sent' | 'queued' | 'error';
type ActiveOverlay = 'watch' | 'day' | 'help' | 'audio';

function makeEventId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `phone-${crypto.randomUUID()}`;
    }
  } catch {
    // fall through
  }
  return `phone-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900" dir="auto">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-700 text-white">
              <Watch size={16} aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <div className="text-xs font-bold">Smart Pilgrim Watch</div>
              <div className="text-[10px] text-slate-500">Offline-first watch reference</div>
            </div>
          </div>
          <LocaleSwitcher isAuthenticated={false} />
        </div>
      </header>
      <main className="mx-auto max-w-md space-y-3 px-3 py-4">{children}</main>
    </div>
  );
}

declare global {
  interface Window {
    __SPW_WATCH_SIM__?: {
      setFix(input: { lat: number; lon: number; accuracy: number; recordedAtMs?: number }): void;
      setRoute(route: WaypointRoute | null): void;
      setOffRouteDurationMs(ms: number): void;
      setBattery(pct: number | null, charging?: boolean): void;
      setMissingDayScript(missing: boolean): void;
      setActivityTimes(times: ActivityTimeWindow[]): void;
      setDutyCycleMode(mode: DutyCycleMode): void;
      getDutyCycleMode(): DutyCycleMode;
      getSamplingMs(): number;
      triggerHiddenGap(seconds: number): void;
    };
  }
}

/**
 * Pilgrim watch reference page (`/p/<code>`, D-052, D-054, D-055, D-056).
 * Phase 1 + Phase 2 integrated implementation using five hardware-neutral adapters
 * and the pure `@spw/watch-core` Decision Engine.
 */
export function PilgrimPage({ code }: { code: string }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  // Five hardware-neutral adapters (T2.2)
  const gpsAdapter = useMemo(() => createBrowserGpsAdapter(), []);
  const audioAdapter = useMemo(() => createBrowserAudioAdapter(), []);
  const storageAdapter = useMemo(() => createBrowserStorageAdapter(), []);
  const transportAdapter = useMemo(() => createBrowserTransportAdapter(), []);
  const batteryAdapter = useMemo(() => createBrowserBatteryAdapter(), []);
  const outboxSync = useMemo(
    () => createWatchOutboxSync(storageAdapter, transportAdapter),
    [storageAdapter, transportAdapter]
  );

  const [phase, setPhase] = useState<SessionPhase>('loading');
  const [watch, setWatch] = useState<PilgrimWatchState | null>(null);
  const [ritualState, setRitualState] = useState<LocalRitualState | null>(null);
  const [simRouteOverride, setSimRouteOverride] = useState<WaypointRoute | null | undefined>(undefined);
  const [simMissingScriptOverride, setSimMissingScriptOverride] = useState<boolean | undefined>(undefined);
  const [simActivityTimesOverride, setSimActivityTimesOverride] = useState<ActivityTimeWindow[] | undefined>(undefined);
  const [offRouteDurationMs, setOffRouteDurationMs] = useState(0);

  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [, setGeoStatus] = useState<GpsPermissionState>('idle');
  const [position, setPosition] = useState<GpsFix | null>(null);
  const [lastKnown, setLastKnown] = useState<GpsFix | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [battery, setBattery] = useState<BatteryReading>({ supported: false, pct: null, charging: null });
  const [lowBatteryWarningShown, setLowBatteryWarningShown] = useState(false);
  const [lowBatteryBannerVisible, setLowBatteryBannerVisible] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [dutyCycleMode, setDutyCycleMode] = useState<DutyCycleMode>('normal');
  const [verifiedHotelPkg, setVerifiedHotelPkg] = useState<VerifiedHotelPackage | null>(null);
  const [packageChecksumError, setPackageChecksumError] = useState(false);

  const [pendingCount, setPendingCount] = useState(0);
  const [lastReport, setLastReport] = useState<{ eventType: string; withPosition: boolean; wallMs: number; acked: boolean } | null>(null);
  const [reportNote, setReportNote] = useState<string | null>(null);
  const [sosStatus, setSosStatus] = useState<SosStatus>('idle');
  const [sosMessage, setSosMessage] = useState<string | null>(null);
  const [sosAlarmActive, setSosAlarmActive] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [lastHelpMessage, setLastHelpMessage] = useState<HelpMessageStatus | null>(null);

  const [overlay, setOverlay] = useState<ActiveOverlay>('watch');
  const [mapOpen, setMapOpen] = useState(false);
  const [tapOrientationOpen, setTapOrientationOpen] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [lastCueText, setLastCueText] = useState<string | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [hiddenGapSeconds, setHiddenGapSeconds] = useState<number | null>(null);

  const watchRef = useRef<PilgrimWatchState | null>(null);
  const positionRef = useRef<GpsFix | null>(null);
  const batteryRef = useRef<BatteryReading>({ supported: false, pct: null, charging: null });
  const seqRef = useRef(0);
  const lastRoutineUplinkRef = useRef<number | null>(null);
  const sosActiveRef = useRef(false);
  const dutyCycleModeRef = useRef<DutyCycleMode>('normal');
  dutyCycleModeRef.current = dutyCycleMode;
  const sessionExpiredRef = useRef(false);
  sessionExpiredRef.current = sessionExpired;
  const retryTimerRef = useRef<number | null>(null);
  const failureCountRef = useRef(0);
  const sosHoldingRef = useRef(false);
  const sosStartRef = useRef<number | null>(null);
  const sosRafRef = useRef<number | null>(null);
  const sosTimerRef = useRef<number | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const prevStageIdRef = useRef<string | null>(null);
  const prevOffRouteRef = useRef(false);
  const phaseRef = useRef<SessionPhase>('loading');
  phaseRef.current = phase;

  const activeRoute = useMemo(() => {
    if (simRouteOverride !== undefined) return simRouteOverride;
    if (watch?.activeRoute) return watch.activeRoute;
    const pkgRoute = verifiedHotelPkg?.manifest.routes?.[0];
    if (pkgRoute && Array.isArray(pkgRoute.waypoints) && pkgRoute.waypoints.length >= 2) {
      return {
        id: pkgRoute.id,
        version: Number(pkgRoute.version) || 1,
        publishedAtSimMs: verifiedHotelPkg.verifiedAtMs,
        waypoints: pkgRoute.waypoints
      };
    }
    return null;
  }, [simRouteOverride, watch?.activeRoute, verifiedHotelPkg]);
  const activeActivityTimes = simActivityTimesOverride ?? watch?.activityTimes ?? [];
  const missingDayScript = simMissingScriptOverride ?? Boolean(watch?.missingDayScript && !ritualState);
  const effectiveSamplingMs = getEffectiveLocalSamplingMs(battery.pct, sosAlarmActive);

  const applyWatchState = useCallback(
    (next: PilgrimWatchState) => {
      watchRef.current = next;
      setWatch(next);
      if (next.dutyCycleMode && !sosActiveRef.current) {
        setDutyCycleMode(next.dutyCycleMode);
      }
      void storageAdapter.savePackage('pilgrim_plan', next).catch(() => undefined);
    },
    [storageAdapter]
  );

  const initOrLoadRitualState = useCallback(
    async (w: PilgrimWatchState) => {
      const expectedJourneyId = w.journey?.id ?? `local-${w.watchId}`;
      const saved = (await storageAdapter.loadProgress().catch(() => null)) as LocalRitualState | null;
      if (saved && saved.journeyId === expectedJourneyId && saved.pathwayType) {
        setRitualState(saved);
        return;
      }
      const rawPathway = w.stage?.pathwayType ?? w.journey?.pathwayType;
      if (rawPathway && rawPathway in DRAFT_HAJJ_UMRAH_PACKAGE.pathways) {
        const pathway = rawPathway as PathwayType;
        const created = createInitialRitualState(
          expectedJourneyId,
          pathway,
          DRAFT_HAJJ_UMRAH_PACKAGE
        );
        setRitualState(created);
        void storageAdapter.saveProgress(created).catch(() => {
          setReportNote(t('pilgrim.offlineQueued'));
        });
      }
    },
    [storageAdapter, t]
  );

  const syncPendingCounter = useCallback(async () => {
    try {
      const items = await storageAdapter.listOutbox();
      const pending = items.filter((i) => i.status === 'pending');
      setPendingCount(pending.length);
      if (pending.some((i) => i.eventType === 'sos')) {
        sosActiveRef.current = true;
        setSosAlarmActive(true);
        setSosStatus((prev) => (prev === 'sent' ? prev : 'queued'));
        setSosMessage(t('pilgrim.sosSavedSeekStaff'));
      }
    } catch {
      // ignore read errors when storage unavailable
    }
  }, [storageAdapter, t]);

  const refreshWatch = useCallback(async (): Promise<boolean> => {
    if (STATIC_DEMO_MODE || sessionExpiredRef.current) return false;
    try {
      const next = await transportAdapter.fetchPilgrimMe<PilgrimWatchState>();
      setSessionExpired(false);
      applyWatchState(next);
      return true;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        // R18 / D-054: Keep watch UI, local GPS, and IndexedDB outbox working offline;
        // show a non-blocking re-auth banner and NEVER discard unsent events.
        await syncPendingCounter();
        setSessionExpired(true);
      }
      return false;
    }
  }, [applyWatchState, syncPendingCounter, transportAdapter]);

  // 1. Exchange access code, falling back cleanly to cached IndexedDB state when offline or expired.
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
        const next = await transportAdapter.createPilgrimSession<PilgrimWatchState>(code);
        if (!active) return;
        setSessionExpired(false);
        applyWatchState(next);
        await initOrLoadRitualState(next);
        await storageAdapter.setMeta('lastCode', code).catch(() => undefined);
        const savedSeq = await storageAdapter.getMeta<number>('seq').catch(() => null);
        if (typeof savedSeq === 'number' && savedSeq > seqRef.current) seqRef.current = savedSeq;
        await syncPendingCounter();
        setPhase('ready');

        // R12 + R34: Fetch, verify SHA-256, persist, and pre-cache the hotel package & map assets.
        void syncWatchHotelPackage({
          fetchPackage: () => transportAdapter.fetchPilgrimPackage<{ package: HotelPackagePayload | null }>(),
          storage: storageAdapter,
          cacheAssets: cacheWatchPackageUrls
        })
          .then((pkgRes) => {
            if (!active) return;
            if (pkgRes.status === 'verified') {
              setVerifiedHotelPkg(pkgRes.verifiedPackage);
              setPackageChecksumError(false);
            } else if (pkgRes.status === 'checksum_mismatch' || pkgRes.status === 'invalid_manifest') {
              setPackageChecksumError(true);
            }
          })
          .catch(() => undefined);
      } catch (err) {
        if (!active) return;
        const isAuthFail = err instanceof ApiError && [400, 401, 403, 404].includes(err.status);
        const cached = (await storageAdapter.loadPackage('pilgrim_plan').catch(() => null)) as PilgrimWatchState | null;
        const cachedPkg = (await storageAdapter.loadPackage('hotel_package').catch(() => null)) as VerifiedHotelPackage | null;
        if (cached && cached.watchId) {
          const savedSeq = await storageAdapter.getMeta<number>('seq').catch(() => null);
          if (typeof savedSeq === 'number' && savedSeq > seqRef.current) seqRef.current = savedSeq;
          watchRef.current = cached;
          setWatch(cached);
          if (cached.dutyCycleMode) setDutyCycleMode(cached.dutyCycleMode);
          if (cachedPkg) setVerifiedHotelPkg(cachedPkg);
          setOnline(!isAuthFail ? false : navigator.onLine);
          if (isAuthFail) setSessionExpired(true);
          await initOrLoadRitualState(cached);
          await syncPendingCounter();
          setPhase('ready');
          return;
        }
        if (isAuthFail) {
          await syncPendingCounter();
          setPhase('invalid');
          return;
        }
        setPhase('unreachable');
      }
    })();
    return () => {
      active = false;
    };
  }, [code, applyWatchState, initOrLoadRitualState, storageAdapter, syncPendingCounter, transportAdapter]);

  // 2. GPS adapter subscription.
  useEffect(() => {
    if (phase !== 'ready' || STATIC_DEMO_MODE) return;
    gpsAdapter.start(
      (fix) => {
        positionRef.current = fix;
        setPosition(fix);
        setLastKnown(fix);
      },
      (status) => {
        setGeoStatus(status);
        if (status === 'denied') {
          positionRef.current = null;
          setPosition(null);
        }
      }
    );
    return () => gpsAdapter.stop();
  }, [phase, gpsAdapter]);

  // 3. Battery adapter subscription (never fabricated).
  useEffect(() => {
    if (phase !== 'ready' || STATIC_DEMO_MODE) return;
    return batteryAdapter.subscribe((reading) => {
      batteryRef.current = reading;
      setBattery(reading);
    });
  }, [phase, batteryAdapter]);

  // 4. Wake Lock where supported + hidden-page gap disclosure (T2.7).
  useEffect(() => {
    if (phase !== 'ready' || STATIC_DEMO_MODE) return;
    let wakeLockSentinel: { release?: () => Promise<void> } | null = null;
    const requestLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request(type: 'screen'): Promise<{ release?: () => Promise<void> }> };
        };
        if (nav.wakeLock && document.visibilityState === 'visible') {
          wakeLockSentinel = await nav.wakeLock.request('screen');
          setWakeLockActive(true);
        } else {
          setWakeLockActive(false);
        }
      } catch {
        setWakeLockActive(false);
      }
    };
    void requestLock();

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtRef.current = Date.now();
        setWakeLockActive(false);
      } else {
        if (hiddenAtRef.current !== null) {
          const gapSec = Math.max(1, Math.round((Date.now() - hiddenAtRef.current) / 1000));
          setHiddenGapSeconds(gapSec);
          hiddenAtRef.current = null;
        }
        void requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      void wakeLockSentinel?.release?.().catch(() => undefined);
    };
  }, [phase]);

  // 5. Simulation test hook for Makkah tracks (explicitly marked simulated).
  useEffect(() => {
    window.__SPW_WATCH_SIM__ = {
      setFix(input) {
        gpsAdapter.injectSimulatedFix(input);
      },
      setRoute(route) {
        setSimRouteOverride(route);
      },
      setOffRouteDurationMs(ms) {
        setOffRouteDurationMs(ms);
      },
      setBattery(pct, charging = false) {
        batteryAdapter.setSimulatedBattery(pct, charging);
      },
      setMissingDayScript(missing) {
        setSimMissingScriptOverride(missing);
      },
      setActivityTimes(times) {
        setSimActivityTimesOverride(times);
      },
      setDutyCycleMode(mode) {
        if (!sosActiveRef.current) setDutyCycleMode(mode);
      },
      getDutyCycleMode() {
        return sosActiveRef.current ? 'sos' : dutyCycleModeRef.current;
      },
      getSamplingMs() {
        return getEffectiveLocalSamplingMs(batteryRef.current.pct, sosActiveRef.current);
      },
      triggerHiddenGap(seconds) {
        setHiddenGapSeconds(seconds);
      }
    };
    return () => {
      delete window.__SPW_WATCH_SIM__;
    };
  }, [gpsAdapter, batteryAdapter]);

  // 6. Seconds-ago clock + session refresh every 30 s.
  useEffect(() => {
    if (phase !== 'ready') return;
    const clockId = window.setInterval(() => setNowTickMs(Date.now()), 1_000);
    const refreshId = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void refreshWatch();
      }
    }, 30_000);
    return () => {
      window.clearInterval(clockId);
      window.clearInterval(refreshId);
    };
  }, [phase, refreshWatch]);

  const scheduleRetry = useCallback((delayMs: number) => {
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      if (phaseRef.current === 'ready' && (typeof navigator === 'undefined' || navigator.onLine)) {
        void flushOutboxRef.current(false);
      }
    }, delayMs);
  }, []);

  const flushOutboxRef = useRef<(force?: boolean) => Promise<void>>(async () => undefined);

  const flushOutbox = useCallback(
    async (forceIgnoreBackoff = false) => {
      if (phaseRef.current !== 'ready') return;
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      const report = await outboxSync.engine.flush({ isOnline, forceIgnoreBackoff });
      await syncPendingCounter();

      if (report.acked > 0) {
        failureCountRef.current = 0;
        const items = await storageAdapter.listOutbox().catch(() => []);
        const latestAcked = items
          .filter((i) => i.status === 'acked')
          .sort((a, b) => (b.receivedAtMs ?? 0) - (a.receivedAtMs ?? 0))[0];
        if (latestAcked) {
          setLastReport({
            eventType: latestAcked.eventType,
            withPosition: latestAcked.payload.lat !== null && latestAcked.payload.lon !== null,
            wallMs: latestAcked.receivedAtMs ?? Date.now(),
            acked: true
          });
          if (latestAcked.eventType === 'sos') {
            setSosStatus('sent');
            setSosMessage(
              latestAcked.payload.lat === null ? t('pilgrim.sosSentNoLocation') : t('pilgrim.sosSent')
            );
          }
          setLastHelpMessage((prev) =>
            prev && prev.clientEventId === latestAcked.clientEventId ? { ...prev, delivered: true } : prev
          );
        }
        setReportNote(null);
      }

      if (report.authRequired) {
        // R18 / D-054: NEVER clear IndexedDB outbox or lock out offline watch on 401/403!
        setSessionExpired(true);
        setReportNote(t('pilgrim.sessionRevokedOfflineContinues'));
        return;
      }

      if (report.staleEpoch) {
        await refreshWatch();
        setReportNote(t('pilgrim.staleResync'));
        return;
      }

      if (report.remainingPending > 0 && isOnline) {
        failureCountRef.current += 1;
        const nextDelay = report.backoffMs ?? computeBackoffMs(failureCountRef.current);
        setReportNote(t('pilgrim.offlineQueued'));
        scheduleRetry(nextDelay);
      }
    },
    [outboxSync, refreshWatch, scheduleRetry, storageAdapter, syncPendingCounter, t]
  );

  flushOutboxRef.current = flushOutbox;

  const makePayload = useCallback(
    (eventType: 'location' | 'sos', queuedOffline: boolean): LoRaPayload | null => {
      const current = watchRef.current;
      if (!current) return null;
      const fix = positionRef.current;
      const freshFix = fix && !isPositionStale(fix.recordedAtMs) ? fix : null;
      if (eventType === 'location' && !freshFix) return null;
      const ts = captureDeviceTimestamps(freshFix?.gpsTimestampMs ?? null);
      seqRef.current += 1;
      void storageAdapter.setMeta('seq', seqRef.current).catch(() => undefined);

      return {
        watchId: current.watchId,
        clientEventId: makeEventId(),
        seq: seqRef.current,
        stateEpoch: current.stateEpoch,
        simTimestampMs: ts.recordedAtMs,
        recordedAtMs: ts.recordedAtMs,
        gpsTimestampMs: ts.gpsTimestampMs,
        queuedOffline,
        lat: freshFix ? freshFix.lat : null,
        lon: freshFix ? freshFix.lon : null,
        batteryPct: batteryRef.current.pct,
        connectionStatus: typeof navigator !== 'undefined' && navigator.onLine ? 'connected' : 'offline',
        routeStatus: 'no_route',
        eventType
      };
    },
    [storageAdapter]
  );

  // 7. Online/offline detection.
  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      void flushOutbox(true);
    };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [flushOutbox]);

  // 8. Local position recording (10 s normal, 60 s when battery <= 20% and no SOS) + duty-cycle uplink.
  useEffect(() => {
    if (phase !== 'ready') return;
    const id = window.setInterval(() => {
      const fix = positionRef.current;
      if (!fix || isPositionStale(fix.recordedAtMs)) return;

      if (activeRoute && activeRoute.waypoints.length > 0) {
        const dist = pointToRouteDistanceMeters(fix, activeRoute);
        const effDeviation = dist - fix.accuracy;
        if (effDeviation > DEFAULT_WATCH_THRESHOLDS.offRouteDistanceMeters) {
          setOffRouteDurationMs((prev) => prev + effectiveSamplingMs);
        } else {
          setOffRouteDurationMs(0);
        }
      }

      void outboxSync.engine
        .recordTrackPoint({
          seq: seqRef.current + 1,
          lat: fix.lat,
          lon: fix.lon,
          accuracy: fix.accuracy,
          recordedAtMs: fix.recordedAtMs,
          gpsTimestampMs: fix.gpsTimestampMs,
          batteryPct: batteryRef.current.pct,
          simulated: fix.simulated
        })
        .catch(() => undefined);

      const mode: DutyCycleMode = sosActiveRef.current ? 'sos' : dutyCycleModeRef.current;
      if (outboxSync.engine.shouldUplinkRoutineLocation(mode, lastRoutineUplinkRef.current)) {
        const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
        const payload = makePayload('location', isOffline);
        if (payload) {
          lastRoutineUplinkRef.current = Date.now();
          void outboxSync.enqueueTelemetry(payload, isOffline).then(async () => {
            await syncPendingCounter();
            if (!isOffline) await flushOutbox(true);
          });
        }
      }
    }, effectiveSamplingMs);
    return () => window.clearInterval(id);
  }, [phase, activeRoute, effectiveSamplingMs, outboxSync, makePayload, syncPendingCounter, flushOutbox]);

  // 9. Decision Engine evaluation (pure TS, read-only, zero AI calls).
  const latestFix = position ?? lastKnown;
  const decision = useMemo(
    () =>
      decideNextInstruction({
        position: latestFix
          ? {
              lat: latestFix.lat,
              lon: latestFix.lon,
              accuracyMeters: latestFix.accuracy,
              recordedAtMs: latestFix.recordedAtMs
            }
          : null,
        nowMs: nowTickMs,
        route: activeRoute,
        turnPoints: watch?.turnPoints ?? [],
        assemblyPoint: watch?.assemblyPoint ?? null,
        ritualState,
        ritualPackage: ritualState ? DRAFT_HAJJ_UMRAH_PACKAGE : null,
        missingDayScript,
        activityTimes: activeActivityTimes,
        offRouteDurationMs,
        batteryPct: battery.pct,
        lowBatteryAlreadyWarned: lowBatteryWarningShown,
        sosActive: sosAlarmActive,
        lastSyncMs: lastReport?.wallMs ?? null
      }),
    [
      latestFix,
      nowTickMs,
      activeRoute,
      watch?.turnPoints,
      watch?.assemblyPoint,
      ritualState,
      missingDayScript,
      activeActivityTimes,
      offRouteDurationMs,
      battery.pct,
      lowBatteryWarningShown,
      sosAlarmActive,
      lastReport?.wallMs
    ]
  );

  // R31: One-time low-battery warning latch that stays visible until dismissed or recovered > 20%.
  useEffect(() => {
    if (battery.pct !== null && battery.pct <= DEFAULT_WATCH_THRESHOLDS.lowBatteryPct) {
      if (!lowBatteryWarningShown) {
        setLowBatteryWarningShown(true);
        setLowBatteryBannerVisible(true);
        audioAdapter.playNeutralTone('alert');
      }
    } else if (battery.pct !== null && battery.pct > DEFAULT_WATCH_THRESHOLDS.lowBatteryPct) {
      setLowBatteryWarningShown(false);
      setLowBatteryBannerVisible(false);
    }
  }, [battery.pct, lowBatteryWarningShown, audioAdapter]);

  // Speak/cue on stage change & off-route transitions (T2.7)
  useEffect(() => {
    const currentStageId = ritualState?.currentStageId ?? watch?.stage?.stageId ?? null;
    if (currentStageId && prevStageIdRef.current && prevStageIdRef.current !== currentStageId) {
      void audioAdapter.playClip('stage_change').then((res) => {
        setLastCueText(isAr ? res.fallbackTextAr : res.fallbackTextEn);
      });
    }
    prevStageIdRef.current = currentStageId;
  }, [ritualState?.currentStageId, watch?.stage?.stageId, audioAdapter, isAr]);

  useEffect(() => {
    const isOff = decision.warningKind === 'off_route';
    if (isOff && !prevOffRouteRef.current) {
      void audioAdapter.playClip('off_route').then((res) => {
        setLastCueText(isAr ? res.fallbackTextAr : res.fallbackTextEn);
      });
      if (decision.distanceMeters !== null) {
        audioAdapter.speakNumber(decision.distanceMeters, isAr ? 'ar' : 'en');
      }
    }
    prevOffRouteRef.current = isOff;
  }, [decision.warningKind, decision.distanceMeters, audioAdapter, isAr]);

  // 10. Hardened 3-second SOS hold (T1.7).
  const triggerSos = useCallback(async () => {
    if (phaseRef.current !== 'ready') return;
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const payload = makePayload('sos', isOffline);
    if (!payload) return;

    sosActiveRef.current = true;
    setDutyCycleMode('sos');
    setSosAlarmActive(true);
    audioAdapter.playNeutralTone('sos');
    setSosStatus('queued');
    setSosMessage(t('pilgrim.sosSavedSeekStaff'));

    await outboxSync.enqueueTelemetry(payload, isOffline);
    await syncPendingCounter();

    if (!isOffline) {
      await flushOutbox(true);
    }
  }, [audioAdapter, flushOutbox, makePayload, outboxSync, syncPendingCounter, t]);

  const cancelSosHold = useCallback(() => {
    sosHoldingRef.current = false;
    sosStartRef.current = null;
    if (sosRafRef.current !== null) {
      window.cancelAnimationFrame(sosRafRef.current);
      sosRafRef.current = null;
    }
    if (sosTimerRef.current !== null) {
      window.clearTimeout(sosTimerRef.current);
      sosTimerRef.current = null;
    }
    setHoldProgress(0);
  }, []);

  const startSosHold = useCallback(() => {
    if (sosHoldingRef.current || phaseRef.current !== 'ready') return;
    sosHoldingRef.current = true;
    sosStartRef.current = performance.now();
    setHoldProgress(0);

    sosTimerRef.current = window.setTimeout(() => {
      if (!sosHoldingRef.current) return;
      sosHoldingRef.current = false;
      sosStartRef.current = null;
      sosTimerRef.current = null;
      if (sosRafRef.current !== null) {
        window.cancelAnimationFrame(sosRafRef.current);
        sosRafRef.current = null;
      }
      setHoldProgress(0);
      void triggerSos();
    }, DEFAULT_WATCH_THRESHOLDS.sosLongPressMs);

    const tick = () => {
      if (!sosHoldingRef.current || sosStartRef.current === null) return;
      const elapsed = performance.now() - sosStartRef.current;
      const progress = Math.min(1, elapsed / DEFAULT_WATCH_THRESHOLDS.sosLongPressMs);
      setHoldProgress(progress);
      if (progress < 1) {
        sosRafRef.current = window.requestAnimationFrame(tick);
      }
    };
    sosRafRef.current = window.requestAnimationFrame(tick);
  }, [triggerSos]);

  // 11. Explicit ritual confirmation in Day View (D-045: NEVER auto-completed by GPS).
  const handleConfirmRitual = useCallback(
    async (choice: ConfirmationChoice) => {
      if (!ritualState || !watchRef.current) return;
      const result = confirmRitualStep(
        ritualState,
        DRAFT_HAJJ_UMRAH_PACKAGE,
        ritualState.currentStageId,
        choice,
        Date.now()
      );
      if (!result.allowed) return;
      const next = result.state;
      setRitualState(next);
      try {
        await storageAdapter.saveProgress(next);
      } catch {
        setReportNote(t('pilgrim.offlineQueued'));
      }

      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      seqRef.current += 1;
      void storageAdapter.setMeta('seq', seqRef.current).catch(() => undefined);
      const packet: FieldIoTPacket = {
        watchId: watchRef.current.watchId,
        clientEventId: makeEventId(),
        stateEpoch: watchRef.current.stateEpoch,
        simTimestampMs: Date.now(),
        recordedAtMs: Date.now(),
        gpsTimestampMs: positionRef.current?.gpsTimestampMs ?? null,
        queuedOffline: isOffline,
        eventType: 'stage_summary',
        compactPayload: {
          pathwayType: next.pathwayType,
          stageCode: next.currentStageId,
          noteCode: choice
        }
      };
      await outboxSync.enqueueFieldIoT(packet, seqRef.current, isOffline);
      await syncPendingCounter();
      if (!isOffline) await flushOutbox(true);
    },
    [ritualState, storageAdapter, outboxSync, syncPendingCounter, flushOutbox]
  );

  // 12. Preset help buttons (`D-055`): 3 raise Tier 1 alert -> 5 min OPS; pilgrim_finished is log-only.
  const handlePresetHelp = useCallback(
    async (eventType: PresetMessageEventType) => {
      if (!watchRef.current) return;
      const clipRes = await audioAdapter.playClip(eventType);
      setLastCueText(isAr ? clipRes.fallbackTextAr : clipRes.fallbackTextEn);

      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const clientEventId = makeEventId();
      seqRef.current += 1;
      void storageAdapter.setMeta('seq', seqRef.current).catch(() => undefined);
      const packet: FieldIoTPacket = {
        watchId: watchRef.current.watchId,
        clientEventId,
        stateEpoch: watchRef.current.stateEpoch,
        simTimestampMs: Date.now(),
        recordedAtMs: Date.now(),
        gpsTimestampMs: positionRef.current?.gpsTimestampMs ?? null,
        queuedOffline: isOffline,
        eventType,
        compactPayload: {
          stageCode: ritualState?.currentStageId ?? watchRef.current.stage?.stageId
        }
      };

      setLastHelpMessage({ eventType, clientEventId, delivered: false });
      await outboxSync.enqueueFieldIoT(packet, seqRef.current, isOffline);
      await syncPendingCounter();
      if (!isOffline) await flushOutbox(true);
    },
    [audioAdapter, isAr, ritualState?.currentStageId, storageAdapter, outboxSync, syncPendingCounter, flushOutbox]
  );

  useEffect(() => () => {
    sosHoldingRef.current = false;
    if (sosRafRef.current !== null) window.cancelAnimationFrame(sosRafRef.current);
    if (sosTimerRef.current !== null) window.clearTimeout(sosTimerRef.current);
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
    gpsAdapter.stop();
  }, [gpsAdapter]);

  const activePathway = useMemo(() => {
    const key = ritualState?.pathwayType ?? (watch?.stage?.pathwayType as PathwayType | undefined);
    if (!key || !(key in DRAFT_HAJJ_UMRAH_PACKAGE.pathways)) return null;
    return DRAFT_HAJJ_UMRAH_PACKAGE.pathways[key];
  }, [ritualState?.pathwayType, watch?.stage?.pathwayType]);

  const stageLabel = useMemo(() => {
    const stageId = ritualState?.currentStageId ?? watch?.stage?.stageId;
    if (!stageId) return watch?.journey?.currentStageSummary ?? null;
    const node = activePathway?.stages.find((s) => s.stageId === stageId);
    return node ? (isAr ? node.labelAr : node.labelEn) : stageId;
  }, [ritualState?.currentStageId, watch?.stage?.stageId, watch?.journey?.currentStageSummary, activePathway, isAr]);

  // ----- Non-ready states (STATIC_DEMO_MODE strictly preserved!) -----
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
          {pendingCount > 0 && (
            <p className="mt-2 font-semibold" data-testid="pilgrim-preserved-outbox">
              {t('pilgrim.preservedOutbox', { count: pendingCount })}
            </p>
          )}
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
          {pendingCount > 0 && (
            <p className="mt-2 font-semibold" data-testid="pilgrim-preserved-outbox">
              {t('pilgrim.preservedOutbox', { count: pendingCount })}
            </p>
          )}
        </div>
      </Shell>
    );
  }

  const latestAgeSec = secondsSinceTimestamp(latestFix?.recordedAtMs ?? null, nowTickMs);
  const fixIsStale = latestFix ? isPositionStale(latestFix.recordedAtMs, nowTickMs) : true;
  const isDraftStage =
    (ritualState?.approvalStatus ?? watch.stage?.approvalStatus) === 'draft_synthetic';
  const lastReportSummary = lastReport
    ? `${lastReport.acked ? `${t('pilgrim.delivered')} · ` : ''}${
        lastReport.eventType === 'sos'
          ? t('pilgrim.lastSosReported')
          : lastReport.withPosition
            ? t('pilgrim.lastPositionReported')
            : t('pilgrim.lastEventReported')
      } · ${new Date(lastReport.wallMs).toLocaleTimeString()}`
    : null;

  return (
    <Shell>
      {/* Hidden-page gap disclosure on watch screen */}
      {hiddenGapSeconds !== null && overlay === 'watch' && (
        <div
          role="alert"
          data-testid="hidden-page-gap"
          className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-950"
        >
          {t('watchAudio.hiddenGapDisclosure', { seconds: hiddenGapSeconds })}
        </div>
      )}

      {/* R18: Non-blocking session-expired / revoked banner — offline watch keeps working */}
      {sessionExpired && overlay === 'watch' && (
        <div
          role="alert"
          data-testid="pilgrim-session-revoked"
          className="rounded-xl border border-red-300 bg-red-50 p-2.5 text-[11px] font-medium text-red-950 space-y-1"
        >
          <div className="font-bold">{t('pilgrim.sessionRevokedTitle')}</div>
          <p>{t('pilgrim.sessionRevokedOfflineContinues')}</p>
          {pendingCount > 0 && (
            <p className="font-semibold" data-testid="pilgrim-preserved-outbox">
              {t('pilgrim.preservedOutbox', { count: pendingCount })}
            </p>
          )}
        </div>
      )}

      {/* R34: Honest SHA-256 package checksum mismatch warning */}
      {packageChecksumError && overlay === 'watch' && (
        <div
          role="alert"
          data-testid="pilgrim-package-checksum-error"
          className="rounded-xl border border-amber-400 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-950"
        >
          {t('pilgrim.packageChecksumFailed')}
        </div>
      )}

      {overlay === 'watch' && (
        <WatchFace
          watchId={watch.watchId}
          isAr={isAr}
          nowTickMs={nowTickMs}
          stageLabel={stageLabel}
          isDraftStage={isDraftStage}
          decision={decision}
          batteryPct={battery.pct}
          batterySupported={battery.supported}
          batteryCharging={battery.charging === true}
          lowBatteryBannerVisible={lowBatteryBannerVisible}
          onDismissLowBattery={() => setLowBatteryBannerVisible(false)}
          dutyCycleMode={sosAlarmActive ? 'sos' : dutyCycleMode}
          onToggleStandby={() => {
            if (sosActiveRef.current) return;
            setDutyCycleMode((m) => (m === 'standby' ? 'normal' : 'standby'));
          }}
          pilgrimPlan={watch.pilgrimPlan ?? null}
          verifiedPackage={
            verifiedHotelPkg
              ? { id: verifiedHotelPkg.id, version: verifiedHotelPkg.version, checksumSha256: verifiedHotelPkg.checksumSha256 }
              : null
          }
          online={online && !sessionExpired}
          latestAgeSec={latestAgeSec}
          fixIsStale={fixIsStale}
          positionSimulated={latestFix?.simulated === true}
          positionCoords={
            latestFix ? { lat: latestFix.lat, lon: latestFix.lon, accuracy: latestFix.accuracy } : null
          }
          pendingCount={pendingCount}
          lastReportSummary={lastReportSummary}
          reportNote={reportNote}
          sosAlarmActive={sosAlarmActive}
          sosStatus={sosStatus}
          sosMessage={sosMessage}
          holdProgress={holdProgress}
          tapOrientationOpen={tapOrientationOpen}
          onTapFace={() => {
            setTapOrientationOpen((v) => !v);
            void audioAdapter.playClip('where_am_i').then((res) => {
              setLastCueText(isAr ? res.fallbackTextAr : res.fallbackTextEn);
            });
            if (decision.distanceMeters !== null) {
              audioAdapter.speakNumber(decision.distanceMeters, isAr ? 'ar' : 'en');
            } else if (decision.countdownSeconds !== null && decision.countdownSeconds > 0) {
              audioAdapter.speakNumber(Math.ceil(decision.countdownSeconds / 60), isAr ? 'ar' : 'en');
            }
          }}
          onStartSosHold={startSosHold}
          onCancelSosHold={cancelSosHold}
          onOpenDayView={() => setOverlay('day')}
          onOpenHelp={() => setOverlay('help')}
          onToggleMap={() => setMapOpen((v) => !v)}
          onOpenAudio={() => setOverlay('audio')}
          mapOpen={mapOpen}
        />
      )}

      {overlay === 'day' && (
        <WatchDayView
          isAr={isAr}
          pathway={activePathway}
          ritualState={ritualState}
          missingDayScript={missingDayScript}
          onConfirm={(choice) => void handleConfirmRitual(choice)}
          onRepeat={() => {
            void audioAdapter.playClip('repeat_instructions').then((res) => {
              setLastCueText(isAr ? res.fallbackTextAr : res.fallbackTextEn);
            });
            if (decision.distanceMeters !== null) {
              audioAdapter.speakNumber(decision.distanceMeters, isAr ? 'ar' : 'en');
            } else if (decision.countdownSeconds !== null && decision.countdownSeconds > 0) {
              audioAdapter.speakNumber(Math.ceil(decision.countdownSeconds / 60), isAr ? 'ar' : 'en');
            }
          }}
          onClose={() => setOverlay('watch')}
        />
      )}

      {overlay === 'help' && (
        <WatchHelpSheet
          isAr={isAr}
          lastMessage={lastHelpMessage}
          onSelect={(eventType) => void handlePresetHelp(eventType)}
          onClose={() => setOverlay('watch')}
        />
      )}

      {overlay === 'audio' && (
        <WatchAudioPanel
          isAr={isAr}
          unlocked={audioUnlocked}
          arabicVoiceAvailable={audioAdapter.isArabicVoiceAvailable()}
          wakeLockActive={wakeLockActive}
          missingScripts={audioAdapter.listMissingScripts()}
          lastCueText={lastCueText}
          hiddenGapSeconds={hiddenGapSeconds}
          onUnlock={() => {
            const ok = audioAdapter.unlockOnUserGesture();
            setAudioUnlocked(ok);
          }}
          onClose={() => setOverlay('watch')}
        />
      )}

      {/* On-demand map ONLY — completely unmounted when closed (D-042) */}
      {mapOpen && (
        <WatchOnDemandMap
          isAr={isAr}
          transport={transportAdapter}
          position={latestFix && !fixIsStale ? { lat: latestFix.lat, lon: latestFix.lon } : null}
          routeWaypoints={activeRoute?.waypoints ?? []}
          onClose={() => setMapOpen(false)}
        />
      )}

      <footer className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-relaxed text-amber-950">
        {t('pilgrim.demoFooter')}
      </footer>
    </Shell>
  );
}
