import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, ShieldAlert } from 'lucide-react';
import type { WatchTrackPoint } from '@spw/watch-core';
import type { AuthUser } from '../../api/client.ts';
import { createBrowserStorageAdapter } from '../../watch/adapters/storage.adapter.ts';

/**
 * Role-scoped on-device track replay (T3.5, FR-029, D-038).
 * - Permitted ONLY for OPS, GS (active group), and HOS (with cap_live_location = 1).
 * - Strictly DENIES HIS (never reads or displays local track points for HIS).
 * - Server-side historical tracks remain OPS-only (D-038).
 */
export function WatchStaffTrackReplay({ user }: { user: AuthUser }) {
  const { t } = useTranslation();
  const [points, setPoints] = useState<WatchTrackPoint[]>([]);
  const [loaded, setLoaded] = useState(false);

  const permitted =
    user.role === 'operations_room_operator' ||
    user.role === 'group_supervisor' ||
    (user.role === 'hotel_operations_staff' && Boolean(user.hotelCapabilities?.cap_live_location));

  useEffect(() => {
    if (!permitted) return;
    const storage = createBrowserStorageAdapter();
    void storage
      .loadTrack()
      .then((pts) => {
        setPoints(pts.slice(-50).reverse());
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [permitted]);

  if (!permitted) {
    return (
      <section
        role="alert"
        data-testid="track-replay-denied"
        className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900 space-y-1"
      >
        <div className="flex items-center gap-1.5 font-bold">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>{t('handover.trackReplayDeniedTitle')}</span>
        </div>
        <p>{t('handover.trackReplayDeniedBody')}</p>
      </section>
    );
  }

  return (
    <section
      data-testid="track-replay-panel"
      className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <MapPin className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <span>{t('handover.trackReplayTitle')}</span>
        </h3>
        <span className="text-[11px] text-slate-500">{t('handover.trackReplayOpsOnlyNote')}</span>
      </div>

      {!loaded ? (
        <p className="text-xs text-slate-500">{t('common.loading')}</p>
      ) : points.length === 0 ? (
        <p className="text-xs text-slate-500">{t('handover.trackReplayEmpty')}</p>
      ) : (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 text-[11px]">
          {points.map((pt, idx) => (
            <div
              key={`${pt.recordedAtMs}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 font-mono last:border-b-0"
            >
              <span>
                {pt.lat.toFixed(5)}, {pt.lon.toFixed(5)}
                {pt.accuracy !== null ? ` (±${Math.round(pt.accuracy)}m)` : ''}
              </span>
              <span className="text-slate-500">
                {pt.simulated ? 'SIM · ' : ''}
                {new Date(pt.recordedAtMs).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
