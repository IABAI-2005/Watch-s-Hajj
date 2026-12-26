import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ClipboardCheck, ShieldAlert, Trash2, Volume2 } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../api/client.ts';
import { WatchStaffTrackReplay } from '../components/watch/WatchStaffTrackReplay.tsx';
import { WatchLinkPanel, canGenerateWatchLink } from '../components/WatchLinkPanel.tsx';
import { createBrowserAudioAdapter } from '../watch/adapters/audio.adapter.ts';
import { createBrowserStorageAdapter } from '../watch/adapters/storage.adapter.ts';
import { createBrowserTransportAdapter } from '../watch/adapters/transport.adapter.ts';
import { executeHonestHandoverWipe } from '../watch/handover-wipe.ts';
import { createWatchOutboxSync } from '../watch/outbox-sync.ts';

interface WatchOption {
  id: string;
  pool_status: string;
  current_hotel_id: string | null;
}

interface HandoverRecord {
  id: string;
  watchId: string;
  status: 'pending' | 'ready';
  packageComplete: boolean;
  gpsPermissionOk: boolean;
  soundTestOk: boolean;
  airplaneReloadOk: boolean;
  wallTimestamp: string;
}

interface WipeRecord {
  id: string;
  watchId: string;
  unsentEventsAction: 'none' | 'flushed' | 'handed_over';
  unsentEventsCount: number;
  indexeddbWiped: boolean;
  cacheWiped: boolean;
  wipeConfirmed: boolean;
  failureNote: string | null;
  wallTimestamp: string;
}

/**
 * Staff Handover & Honest Return Wipe Screen (T3.4, T3.5, FR-026, FR-027, D-050, D-056).
 * Accessible strictly to HIS, HOS (own hotel), OPS, ADM.
 * Zero location/SOS/ritual history is ever exposed to HIS.
 */
export function HandoverScreen({ user }: { user: AuthUser }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const audioAdapter = useMemo(() => createBrowserAudioAdapter(), []);
  const storageAdapter = useMemo(() => createBrowserStorageAdapter(), []);
  const transportAdapter = useMemo(() => createBrowserTransportAdapter(), []);
  const outboxSync = useMemo(
    () => createWatchOutboxSync(storageAdapter, transportAdapter),
    [storageAdapter, transportAdapter]
  );

  const [watches, setWatches] = useState<WatchOption[]>([]);
  const [selectedWatchId, setSelectedWatchId] = useState('');
  const [packageComplete, setPackageComplete] = useState(false);
  const [gpsPermissionOk, setGpsPermissionOk] = useState(false);
  const [soundTestOk, setSoundTestOk] = useState(false);
  const [airplaneReloadOk, setAirplaneReloadOk] = useState(false);
  const [latestHandover, setLatestHandover] = useState<HandoverRecord | null>(null);
  const [latestHotelPackageId, setLatestHotelPackageId] = useState<string | null>(null);

  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [unsentAction, setUnsentAction] = useState<'none' | 'flushed' | 'handed_over'>('none');
  const [isWiping, setIsWiping] = useState(false);
  const [latestWipe, setLatestWipe] = useState<WipeRecord | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadLocalOutboxCount = useCallback(async () => {
    try {
      const items = await storageAdapter.listOutbox();
      setPendingOutboxCount(items.filter((i) => i.status === 'pending').length);
    } catch {
      setPendingOutboxCount(0);
    }
  }, [storageAdapter]);

  const loadWatchRecords = useCallback(async (watchId: string) => {
    if (!watchId) return;
    try {
      const [hoRes, wipeRes] = await Promise.all([
        apiFetch<{ handover: HandoverRecord | null }>(`/api/v1/watches/${watchId}/handover/latest`),
        apiFetch<{ wipeReports: WipeRecord[] }>(`/api/v1/watches/${watchId}/wipe-reports`)
      ]);
      setLatestHandover(hoRes.handover);
      setLatestWipe(wipeRes.wipeReports[0] ?? null);
    } catch {
      setLatestHandover(null);
      setLatestWipe(null);
    }
  }, []);

  useEffect(() => {
    void apiFetch<{ watches: WatchOption[] }>('/api/v1/watches')
      .then((res) => {
        setWatches(res.watches);
        setSelectedWatchId((prev) => prev || (res.watches[0]?.id ?? ''));
      })
      .catch(() => undefined);
    void loadLocalOutboxCount();
  }, [loadLocalOutboxCount]);

  useEffect(() => {
    if (selectedWatchId) {
      void loadWatchRecords(selectedWatchId);
    }
  }, [selectedWatchId, loadWatchRecords]);

  useEffect(() => {
    const selectedWatch = watches.find((w) => w.id === selectedWatchId);
    const hotelId = selectedWatch?.current_hotel_id;
    if (!hotelId) {
      setLatestHotelPackageId(null);
      return;
    }
    let active = true;
    void apiFetch<{ package: { id: string } | null }>(`/api/v1/hotels/${hotelId}/packages/latest`)
      .then((res) => {
        if (active) setLatestHotelPackageId(res.package?.id ?? null);
      })
      .catch(() => {
        if (active) setLatestHotelPackageId(null);
      });
    return () => {
      active = false;
    };
  }, [selectedWatchId, watches]);

  const runSoundUnlockTest = () => {
    const ok = audioAdapter.unlockOnUserGesture();
    if (ok) setSoundTestOk(true);
  };

  const submitHandover = async () => {
    if (!selectedWatchId) return;
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ handover: HandoverRecord }>(`/api/v1/watches/${selectedWatchId}/handover`, {
        method: 'POST',
        body: JSON.stringify({
          ...(latestHotelPackageId ? { packageId: latestHotelPackageId } : {}),
          packageComplete,
          gpsPermissionOk,
          soundTestOk,
          airplaneReloadOk
        })
      });
      setLatestHandover(res.handover);
      setMessage(
        res.handover.status === 'ready'
          ? t('handover.savedReady')
          : t('handover.savedPending')
      );
    } catch (e) {
      setError(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('handover.saveError'));
    }
  };

  const runHonestWipe = async () => {
    if (!selectedWatchId || isWiping) return;
    setError(null);
    setMessage(null);
    setIsWiping(true);
    try {
      const result = await executeHonestHandoverWipe<{ wipeReport: WipeRecord }>({
        unsentAction,
        isOnline: typeof navigator === 'undefined' ? true : navigator.onLine,
        storage: storageAdapter,
        flushOutbox: (opts) => outboxSync.engine.flush(opts),
        submitWipeReport: (body) =>
          apiFetch<{ wipeReport: WipeRecord }>(`/api/v1/watches/${selectedWatchId}/wipe-report`, {
            method: 'POST',
            body: JSON.stringify(body)
          })
      });

      await loadLocalOutboxCount();

      if (result.status === 'flush_failed') {
        const keyMap = {
          offline: 'handover.flushFailedOffline',
          auth_required: 'handover.flushFailedAuth',
          stale_epoch: 'handover.flushFailedStaleEpoch',
          delivery_failed: 'handover.flushFailedGeneric'
        } as const;
        setError(t(keyMap[result.reason], { count: result.remainingPending }));
        return;
      }

      setLatestWipe(result.apiRes.wipeReport);
      if (result.apiRes.wipeReport.wipeConfirmed) {
        setMessage(
          result.effectiveAction === 'flushed'
            ? t('handover.wipeFlushedConfirmedMsg', { count: result.countBefore })
            : t('handover.wipeConfirmedMsg')
        );
      } else {
        setMessage(t('handover.wipeFailedMsg'));
      }
    } catch (e) {
      await loadLocalOutboxCount();
      setError(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('handover.wipeFailedMsg'));
    } finally {
      setIsWiping(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="handover-screen">
      <div className="page-heading-row">
        <div className="page-heading-copy">
          <span className="page-heading-icon"><ClipboardCheck size={20} aria-hidden="true" /></span>
          <div>
            <h2>{t('handover.title')}</h2>
            <p>{t('handover.subtitle')}</p>
          </div>
        </div>
      </div>

      {error && <div role="alert" data-testid="handover-error" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">{message}</div>}

      {/* Watch selector */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
        <label className="block text-xs font-semibold text-slate-700">
          {t('handover.selectWatch')}
          <select
            data-testid="handover-watch-select"
            value={selectedWatchId}
            onChange={(e) => setSelectedWatchId(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm"
          >
            {watches.map((w) => (
              <option key={w.id} value={w.id}>
                {w.id} · {w.pool_status} {w.current_hotel_id ? `(${w.current_hotel_id})` : ''}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[11px] text-slate-500">{t('handover.readinessOnlyNote')}</p>
      </section>

      {canGenerateWatchLink(user) && (
        <WatchLinkPanel user={user} watches={watches} watchId={selectedWatchId} />
      )}

      {/* Handover 4-point checklist */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">{t('handover.checklistTitle')}</h3>
          {latestHandover?.status === 'ready' && (
            <span
              data-testid="handover-ready-badge"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('handover.readyBadge')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5">
            <input
              type="checkbox"
              data-testid="handover-check-package"
              checked={packageComplete}
              onChange={(e) => setPackageComplete(e.target.checked)}
            />
            <span>{t('handover.checkPackage')}</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5">
            <input
              type="checkbox"
              data-testid="handover-check-gps"
              checked={gpsPermissionOk}
              onChange={(e) => setGpsPermissionOk(e.target.checked)}
            />
            <span>{t('handover.checkGps')}</span>
          </label>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                data-testid="handover-check-sound"
                checked={soundTestOk}
                onChange={(e) => setSoundTestOk(e.target.checked)}
              />
              <span>{t('handover.checkSound')}</span>
            </label>
            <button
              type="button"
              onClick={runSoundUnlockTest}
              className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-1 text-[11px] font-semibold hover:bg-slate-200"
            >
              <Volume2 className="h-3 w-3" aria-hidden="true" /> {t('handover.testSound')}
            </button>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5">
            <input
              type="checkbox"
              data-testid="handover-check-airplane"
              checked={airplaneReloadOk}
              onChange={(e) => setAirplaneReloadOk(e.target.checked)}
            />
            <span>{t('handover.checkAirplane')}</span>
          </label>
        </div>

        <button
          type="button"
          data-testid="handover-submit"
          onClick={() => void submitHandover()}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
        >
          {t('handover.saveChecklist')}
        </button>
      </section>

      {/* Return & Honest Device Wipe */}
      <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-amber-950">
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t('handover.wipeTitle')}</span>
          </h3>
          {latestWipe?.wipeConfirmed && (
            <span
              data-testid="wipe-confirmed-badge"
              className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('handover.wipeBadge')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-slate-800">
            {t('handover.pendingOutboxLabel', { count: pendingOutboxCount })}
          </span>
          <label className="flex items-center gap-1.5">
            <span>{t('handover.unsentActionLabel')}</span>
            <select
              data-testid="wipe-unsent-action"
              value={unsentAction}
              onChange={(e) => setUnsentAction(e.target.value as 'none' | 'flushed' | 'handed_over')}
              className="rounded border border-slate-300 bg-white px-2 py-1"
            >
              <option value="none">none</option>
              <option value="flushed">flushed</option>
              <option value="handed_over">handed_over</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isWiping}
            data-testid="handover-run-wipe"
            onClick={() => void runHonestWipe()}
            className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
          >
            {isWiping ? t('handover.runningWipe') : t('handover.runWipe')}
          </button>
          <span className="text-[11px] text-amber-900 flex items-center gap-1">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            {t('handover.honestWipeNote')}
          </span>
        </div>

        {latestWipe && (
          <div className="rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-[11px] text-slate-700">
            id={latestWipe.id} · action={latestWipe.unsentEventsAction} ({latestWipe.unsentEventsCount}) ·
            idb={String(latestWipe.indexeddbWiped)} · cache={String(latestWipe.cacheWiped)} ·
            confirmed={String(latestWipe.wipeConfirmed)}
          </div>
        )}
      </section>

      {/* Role-scoped On-Device Track Replay (HIS explicitly denied!) */}
      <WatchStaffTrackReplay user={user} />
    </div>
  );
}
