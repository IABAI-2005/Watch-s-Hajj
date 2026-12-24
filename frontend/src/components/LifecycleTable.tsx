import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wrench, RotateCcw, Trash2, UserCheck, PackageCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client.ts';

export interface WatchItem {
  id: string;
  pool_status: string;
  current_hotel_id: string | null;
  active_pilgrim_id?: string | null;
  device_has_pilgrim_data?: boolean | number;
  battery_pct?: number;
  connection_status?: string;
  synced_route_version?: number | null;
  last_lat?: number | null;
  last_lon?: number | null;
  last_seen_sim_ms?: number | null;
  active_route_id?: string | null;
}

export interface GuestItem {
  id: string;
  name: string | null;
  group_id: string;
  room?: string | null;
  stay_status?: string | null;
}

export function LifecycleTable({
  watches,
  guests,
  canManage,
  onChanged
}: {
  watches: WatchItem[];
  guests: GuestItem[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [selectedGuest, setSelectedGuest] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const run = async (url: string, body?: unknown) => {
    setMsg(null);
    try {
      await apiFetch(url, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      onChanged();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.messageEn : 'Operation failed');
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">
          {t('hotel.tabInventory')} ({watches.length})
        </h3>
        <span className="text-xs text-slate-500">Active Guests: {guests.length}</span>
      </div>
      {msg && <p className="mb-2 rounded bg-red-50 px-3 py-1.5 text-xs text-red-700">{msg}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-start text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-2 py-2 text-start">Watch</th>
              <th className="px-2 py-2 text-start">{t('common.status')}</th>
              <th className="px-2 py-2 text-start">Guest</th>
              <th className="px-2 py-2 text-start">Device Data</th>
              {canManage && <th className="px-2 py-2 text-start">{t('common.actions')}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {watches.map((w) => (
              <tr key={w.id}>
                <td className="px-2 py-2 font-mono font-semibold">{w.id}</td>
                <td className="px-2 py-2">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium">{w.pool_status}</span>
                </td>
                <td className="px-2 py-2 font-mono text-slate-700">{w.active_pilgrim_id ?? '—'}</td>
                <td className="px-2 py-2">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${w.device_has_pilgrim_data ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                    {w.device_has_pilgrim_data ? t('hotel.hasData') : t('hotel.wiped')}
                  </span>
                </td>
                {canManage && (
                  <td className="px-2 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {w.pool_status === 'available' && (
                        <>
                          <select
                            value={selectedGuest[w.id] ?? ''}
                            onChange={(e) => setSelectedGuest({ ...selectedGuest, [w.id]: e.target.value })}
                            className="rounded border border-slate-300 px-1.5 py-1 text-[11px]"
                          >
                            <option value="">Guest...</option>
                            {guests.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.id} ({g.name ?? 'Guest'})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!selectedGuest[w.id]}
                            onClick={() => void run(`/api/v1/watches/${w.id}/assign-pilgrim`, { pilgrimId: selectedGuest[w.id] })}
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[11px] text-white disabled:opacity-40"
                          >
                            <UserCheck className="h-3 w-3" /> {t('hotel.assignPilgrim')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void run(`/api/v1/watches/${w.id}/maintenance`)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px]"
                          >
                            <Wrench className="h-3 w-3" /> {t('hotel.maintenance')}
                          </button>
                        </>
                      )}
                      {w.pool_status === 'assigned' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void run(`/api/v1/watches/${w.id}/return`)}
                            className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-1 text-[11px] text-white"
                          >
                            <RotateCcw className="h-3 w-3" /> {t('hotel.returnWatch')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void run(`/api/v1/watches/${w.id}/keep-transfer`)}
                            className="inline-flex items-center gap-1 rounded bg-slate-700 px-2 py-1 text-[11px] text-white"
                          >
                            <PackageCheck className="h-3 w-3" /> {t('hotel.keepTransfer')}
                          </button>
                        </>
                      )}
                      {w.pool_status === 'returned_pending_reset' && (
                        <button
                          type="button"
                          onClick={() => void run(`/api/v1/watches/${w.id}/complete-reset`)}
                          className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-[11px] text-white"
                        >
                          <Trash2 className="h-3 w-3" /> {t('hotel.completeReset')}
                        </button>
                      )}
                      {w.pool_status === 'maintenance' && (
                        <button
                          type="button"
                          onClick={() => void run(`/api/v1/watches/${w.id}/return-to-pool`)}
                          className="rounded border border-emerald-400 bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800"
                        >
                          {t('hotel.returnToPool')}
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
