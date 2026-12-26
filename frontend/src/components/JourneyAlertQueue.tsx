import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, CheckCircle, ClipboardCheck } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client.ts';
import { HandoffDispositionModal } from './HandoffDispositionModal.tsx';

export interface JourneyAlertItem {
  id: string;
  type: 'guide_referral' | 'ritual_sequence_conflict';
  status: 'active' | 'acknowledged' | 'escalated' | 'disposed';
  watch_id: string;
  journey_id: string | null;
  group_id: string;
  compact_summary_en: string;
  compact_summary_ar: string;
  opened_sim_ms: number;
  preset_help_type?: 'pilgrim_lost' | 'pilgrim_exhausted' | 'pilgrim_need_help' | null;
  tier1_routing_mode?: string | null;
}

export function JourneyAlertQueue({
  alerts,
  onChanged,
  canEscalate = true
}: {
  alerts: JourneyAlertItem[];
  onChanged: () => void;
  canEscalate?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [selectedForHandoff, setSelectedForHandoff] = useState<JourneyAlertItem | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const act = async (url: string, body?: unknown) => {
    setErr(null);
    try {
      await apiFetch(url, { method: 'POST', body: body ? JSON.stringify(body) : JSON.stringify({}) });
      onChanged();
    } catch (e) {
      setErr(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('ritual.alerts.actionFailed'));
    }
  };

  return (
    <div data-testid="journey-alert-queue" className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900">
          {t('ritual.alerts.title', { count: alerts.length })}
        </h3>
        <span className="text-[11px] text-slate-500">{t('ritual.alerts.policyHint')}</span>
      </div>

      {err && <p className="rounded bg-red-50 px-2 py-1 text-xs text-red-700">{err}</p>}

      {alerts.length === 0 ? (
        <p className="text-xs text-slate-500">{t('ritual.alerts.empty')}</p>
      ) : (
        <div className="space-y-2">
          {alerts.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span className="font-bold text-slate-900">{a.id}</span>
                  <span className={`rounded px-1.5 py-0.5 font-semibold ${a.type === 'guide_referral' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-900'}`}>
                    {a.type}
                  </span>
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">{a.status}</span>
                  {a.preset_help_type && (
                    <span
                      data-testid={`preset-help-badge-${a.id}`}
                      className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900"
                    >
                      {a.preset_help_type}
                    </span>
                  )}
                  {a.tier1_routing_mode && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                      [{a.tier1_routing_mode}]
                    </span>
                  )}
                  <span className="text-slate-500">{a.watch_id}</span>
                </div>
                <p className="text-slate-800">{isAr ? a.compact_summary_ar : a.compact_summary_en}</p>
              </div>

              {a.status !== 'disposed' && (
                <div className="flex flex-wrap gap-1.5">
                  {a.status === 'active' && (
                    <button
                      type="button"
                      onClick={() => void act(`/api/v1/journey-alerts/${a.id}/acknowledge`)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium hover:bg-slate-100"
                    >
                      <CheckCircle className="h-3 w-3" /> {t('ritual.alerts.acknowledge')}
                    </button>
                  )}
                  {canEscalate && a.status !== 'escalated' && (
                    <button
                      type="button"
                      onClick={() => void act(`/api/v1/journey-alerts/${a.id}/escalate`, { note: t('ritual.alerts.escalateNote') })}
                      className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                    >
                      <ArrowUpRight className="h-3 w-3" /> {t('ritual.alerts.escalate')}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid={`open-handoff-${a.id}`}
                    onClick={() => setSelectedForHandoff(a)}
                    className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                  >
                    <ClipboardCheck className="h-3 w-3" /> {t('ritual.alerts.disposition')}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {selectedForHandoff && (
        <HandoffDispositionModal
          alert={selectedForHandoff}
          onClose={() => setSelectedForHandoff(null)}
          onSaved={onChanged}
        />
      )}
    </div>
  );
}
