import { useTranslation } from 'react-i18next';
import { AlertTriangle, CheckCircle, ArrowUpRight, ShieldAlert } from 'lucide-react';
import { apiFetch, type AuthUser } from '../api/client.ts';

export interface AlertItem {
  id: string;
  type: 'sos' | 'off_route' | 'low_battery' | 'lost_connection';
  status: string;
  watch_id: string;
  pilgrim_id: string;
  hotel_id: string | null;
  group_id: string;
  tier1_routing_mode: string;
  owner_user_id: string | null;
  owner_role: string | null;
  opened_sim_ms: number;
  fallback_to_tier2_reason: string | null;
  device_pressed_at_ms?: number | null;
  is_late_sos?: number;
}

export function AlertQueue({
  alerts,
  user,
  onChanged
}: {
  alerts: AlertItem[];
  user: AuthUser;
  onChanged: () => void;
}) {
  const { t } = useTranslation();

  const canAct = (a: AlertItem): boolean => {
    if (user.role === 'operations_room_operator') return true;
    if (user.role === 'group_supervisor') return a.tier1_routing_mode !== 'hotel_only';
    if (user.role === 'hotel_operations_staff') {
      if (a.type === 'sos') return Boolean(user.hotelCapabilities?.cap_sos_response);
      if (a.type === 'off_route') return Boolean(user.hotelCapabilities?.cap_route_compliance_off_route);
      return Boolean(user.hotelCapabilities?.cap_device_health);
    }
    return false;
  };

  const act = async (path: string, body?: unknown) => {
    await apiFetch(path, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined
    });
    onChanged();
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-900">
        <AlertTriangle className="h-4 w-4 text-red-600" />
        {t('alerts.title')} ({alerts.length})
      </h3>
      {alerts.length === 0 ? (
        <p className="text-xs text-slate-500">{t('alerts.empty')}</p>
      ) : (
        <div className="space-y-2">
          {alerts.map((a) => {
            const isOpen = a.status === 'active' || a.status === 'acknowledged' || a.status === 'escalated';
            const mutable = canAct(a) && isOpen;
            return (
              <div
                key={a.id}
                className={`rounded-lg border p-3 text-xs ${
                  a.type === 'sos' && isOpen
                    ? 'border-red-300 bg-red-50'
                    : a.type === 'off_route' && isOpen
                      ? 'border-orange-300 bg-orange-50'
                      : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold uppercase">{t(`alerts.${a.type}`)}</span>
                    <span className="font-mono text-slate-600">{a.watch_id}</span>
                    <span className="rounded bg-white px-1.5 py-0.5 font-semibold text-slate-700">
                      {a.status}
                    </span>
                    <span className="text-slate-500">[{a.tier1_routing_mode}]</span>
                    {a.is_late_sos === 1 && (
                      <span
                        data-testid={`late-sos-badge-${a.id}`}
                        className="rounded bg-amber-200 px-1.5 py-0.5 font-semibold text-amber-950"
                      >
                        LATE SOS
                        {a.device_pressed_at_ms
                          ? ` · pressed ${new Date(a.device_pressed_at_ms).toLocaleTimeString()}`
                          : ''}
                        {` · rx ${new Date(a.opened_sim_ms).toLocaleTimeString()}`}
                      </span>
                    )}
                    {a.owner_user_id && (
                      <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">
                        {t('alerts.owner')}: {a.owner_user_id}
                      </span>
                    )}
                  </div>
                  {mutable && (
                    <div className="flex flex-wrap gap-1.5">
                      {!a.owner_user_id && (
                        <button
                          type="button"
                          onClick={() => void act(`/api/v1/alerts/${a.id}/acknowledge`)}
                          className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-white hover:bg-emerald-800"
                        >
                          <CheckCircle className="h-3 w-3" /> {t('alerts.acknowledge')}
                        </button>
                      )}
                      {user.role !== 'operations_room_operator' && (
                        <button
                          type="button"
                          onClick={() => void act(`/api/v1/alerts/${a.id}/escalate`, { reason: 'Tier 1 escalation' })}
                          className="inline-flex items-center gap-1 rounded bg-amber-600 px-2 py-1 text-white hover:bg-amber-700"
                        >
                          <ArrowUpRight className="h-3 w-3" /> {t('alerts.escalate')}
                        </button>
                      )}
                      {user.role === 'operations_room_operator' && (
                        <button
                          type="button"
                          onClick={() => void act(`/api/v1/alerts/${a.id}/takeover`, { reason: 'Ministry Ops takeover' })}
                          className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-white hover:bg-slate-900"
                        >
                          <ShieldAlert className="h-3 w-3" /> {t('alerts.takeover')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void act(`/api/v1/alerts/${a.id}/close`, { status: 'resolved', note: 'Resolved by responder' })}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-slate-800 hover:bg-slate-100"
                      >
                        {t('alerts.resolve')}
                      </button>
                      {a.type === 'sos' && (
                        <button
                          type="button"
                          onClick={() => void act(`/api/v1/alerts/${a.id}/close`, { status: 'false_alarm', note: 'Classified as false alarm' })}
                          className="rounded border border-red-300 bg-white px-2 py-1 text-red-700 hover:bg-red-50"
                        >
                          {t('alerts.falseAlarm')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
