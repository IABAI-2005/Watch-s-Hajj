import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Shield } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../api/client.ts';
import { STATIC_DEMO_MODE } from '../api/mode.ts';
import { useEventStream } from '../api/useEventStream.ts';

/** Static demo has no server-side export endpoint, so build the CSV in the browser. */
function downloadCsv(filename: string, rows: Array<Record<string, unknown>>): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (value: unknown) => {
    const text = value == null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [headers.join(','), ...rows.map((row) => headers.map((h) => escape(row[h])).join(','))].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
import { OfflineMapView } from '../components/OfflineMapView.tsx';
import { AlertQueue, type AlertItem } from '../components/AlertQueue.tsx';
import { NotificationLogPanel, type NotificationItem } from '../components/NotificationLogPanel.tsx';
import { TelemetryPanel } from '../components/TelemetryPanel.tsx';
import type { WatchItem } from '../components/LifecycleTable.tsx';
import { JourneyAlertQueue, type JourneyAlertItem } from '../components/JourneyAlertQueue.tsx';
import { ExternalGatesBanner } from '../components/ExternalGatesBanner.tsx';
import { WatchStaffTrackReplay } from '../components/watch/WatchStaffTrackReplay.tsx';

export function MinistryDashboard({ user }: { user: AuthUser }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const isOps = user.role === 'operations_room_operator';
  const isGs = user.role === 'group_supervisor';
  const isMv = user.role === 'ministry_viewer';
  const isAdm = user.role === 'system_admin';

  const [watches, setWatches] = useState<WatchItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [retention, setRetention] = useState<{ retentionDays: number; candidates: Array<{ pilgrimId: string }> } | null>(null);
  const [pilgrimIdInput, setPilgrimIdInput] = useState('P-0001');
  const [medicalResult, setMedicalResult] = useState<string | null>(null);
  const [tracksResult, setTracksResult] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [journeyAlerts, setJourneyAlerts] = useState<JourneyAlertItem[]>([]);
  const [ritualPackages, setRitualPackages] = useState<Array<Record<string, unknown>>>([]);
  const [journeyTemplates, setJourneyTemplates] = useState<Array<Record<string, unknown>>>([]);
  const [routesQueue, setRoutesQueue] = useState<Array<Record<string, unknown>>>([]);
  const [benchmarkResult, setBenchmarkResult] = useState<Record<string, unknown> | null>(null);
  const [benchmarkLoading, setBenchmarkLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      if (isOps || isGs) {
        const [wRes, aRes, nRes, jaRes] = await Promise.all([
          apiFetch<{ watches: WatchItem[] }>('/api/v1/watches'),
          apiFetch<{ alerts: AlertItem[] }>('/api/v1/alerts'),
          apiFetch<{ notifications: NotificationItem[] }>('/api/v1/notifications'),
          apiFetch<{ alerts: JourneyAlertItem[] }>('/api/v1/journey-alerts')
        ]);
        setWatches(wRes.watches);
        setAlerts(aRes.alerts);
        setNotifications(nRes.notifications);
        setJourneyAlerts(jaRes.alerts);
      }
      if (isOps || isAdm) {
        try {
          const [pkgRes, tplRes, rRes] = await Promise.all([
            apiFetch<{ packages: Array<Record<string, unknown>> }>('/api/v1/ritual-packages'),
            apiFetch<{ templates: Array<Record<string, unknown>> }>('/api/v1/journey-templates'),
            apiFetch<{ routes: Array<Record<string, unknown>> }>('/api/v1/routes')
          ]);
          setRitualPackages(pkgRes.packages);
          setJourneyTemplates(tplRes.templates);
          setRoutesQueue(rRes.routes);
        } catch {
          // ignore if unavailable
        }
      }
      if (isMv || isOps || isAdm) {
        const r = await apiFetch<Record<string, unknown>>('/api/v1/reports/daily');
        setReport(r);
      }
      if (isAdm) {
        const [lRes, retRes] = await Promise.all([
          apiFetch<{ logs: Array<Record<string, unknown>> }>('/api/v1/audit-logs'),
          apiFetch<{ retentionDays: number; candidates: Array<{ pilgrimId: string }> }>('/api/v1/pdpl/retention-candidates')
        ]);
        setAuditLogs(lRes.logs);
        setRetention(retRes);
      }
    } catch (e) {
      setActionMsg(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : 'Load error');
    }
  }, [isOps, isGs, isMv, isAdm]);

  useEffect(() => {
    void load();
  }, [load]);

  useEventStream(isOps || isGs, {
    onAlertUpdated: () => void load(),
    onJourneyAlertUpdated: () => void load(),
    onTelemetry: () => void load()
  });

  const approveRoute = async (routeId: string) => {
    try {
      await apiFetch(`/api/v1/routes/${routeId}/approve`, { method: 'POST' });
      setActionMsg(t('hotelRoutes.routeApprovedMsg', { routeId }));
      await load();
    } catch (e) {
      setActionMsg(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('hotelRoutes.error'));
    }
  };

  const readMedical = async () => {
    try {
      const res = await apiFetch(`/api/v1/pilgrims/${pilgrimIdInput}/medical`);
      setMedicalResult(JSON.stringify(res, null, 2));
    } catch (e) {
      setMedicalResult(e instanceof ApiError ? e.messageEn : 'Error');
    }
  };

  const readTracks = async () => {
    try {
      const res = await apiFetch<{ tracks: unknown[] }>(`/api/v1/pilgrims/${pilgrimIdInput}/tracks`);
      setTracksResult(`Found ${res.tracks.length} historical track points for ${pilgrimIdInput}`);
    } catch (e) {
      setTracksResult(e instanceof ApiError ? e.messageEn : 'Error');
    }
  };

  const toggleConsent = async (granted: boolean) => {
    try {
      const res = await apiFetch(`/api/v1/pilgrims/${pilgrimIdInput}/medical/consent`, {
        method: 'PUT',
        body: JSON.stringify({ consentGranted: granted })
      });
      setActionMsg(`Consent updated: ${JSON.stringify(res)}`);
      void load();
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.messageEn : 'Error');
    }
  };

  const anonymize = async () => {
    try {
      const res = await apiFetch(`/api/v1/pdpl/pilgrims/${pilgrimIdInput}/anonymize`, { method: 'POST' });
      setActionMsg(`Anonymized: ${JSON.stringify(res)}`);
      void load();
    } catch (e) {
      setActionMsg(e instanceof ApiError ? e.messageEn : 'Error');
    }
  };

  const runAssistantBenchmark = async () => {
    setBenchmarkLoading(true);
    try {
      const res = await apiFetch<Record<string, unknown>>('/api/v1/simulation/assistant/evaluate', {
        method: 'POST',
        body: JSON.stringify({})
      });
      setBenchmarkResult(res);
    } catch (e) {
      setActionMsg(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('ritual.ministry.benchmarkError'));
    } finally {
      setBenchmarkLoading(false);
    }
  };

  return (
    <div className="space-y-4 stagger-enter">
      <div className="page-heading-row">
        <div className="page-heading-copy">
          <span className="page-heading-icon"><Shield size={20} aria-hidden="true" /></span>
          <div><h2>{t('ministry.title')}</h2><p>{t(`roles.${user.role}`)}</p></div>
        </div>
      </div>

      <ExternalGatesBanner />

      {actionMsg && <div className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-mono">{actionMsg}</div>}

      {(isOps || isGs) && (
        <div className="space-y-4">
          <OfflineMapView watches={watches} />
          <AlertQueue alerts={alerts} user={user} onChanged={() => void load()} />
          <JourneyAlertQueue alerts={journeyAlerts} canEscalate={!isOps} onChanged={() => void load()} />
          <NotificationLogPanel items={notifications} />
          <TelemetryPanel watches={watches} caps={null} />
          {isGs && <WatchStaffTrackReplay user={user} />}
        </div>
      )}

      {(isOps || isAdm) && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              {t('ritual.ministry.packagesTitle', { pkgCount: ritualPackages.length, tplCount: journeyTemplates.length })}
            </h3>
            {ritualPackages.length === 0 ? (
              <p className="text-slate-500">{t('ritual.ministry.packagesEmpty')}</p>
            ) : (
              ritualPackages.map((p) => (
                <div key={String(p.id)} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]">
                  <span>{String(p.id)} · {String(p.content_version)}</span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-900">
                    {String(p.approval_status)}
                  </span>
                </div>
              ))
            )}
            {journeyTemplates.length > 0 && (
              <div className="border-t border-slate-100 pt-2 space-y-1">
                {journeyTemplates.map((tpl) => (
                  <div key={String(tpl.id)} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1 font-mono text-[10px]">
                    <span>{String(tpl.id)} · {String(tpl.pathway_type)}</span>
                    <span className="text-slate-600">{String(tpl.approval_status ?? 'draft_synthetic')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">{t('ritual.ministry.benchmarkTitle')}</h3>
              <button
                type="button"
                data-testid="run-assistant-benchmark-btn"
                disabled={benchmarkLoading}
                onClick={() => void runAssistantBenchmark()}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {benchmarkLoading ? t('ritual.ministry.benchmarkRunning') : t('ritual.ministry.benchmarkRun')}
              </button>
            </div>
            <p className="text-[11px] text-amber-900">{t('ritual.disclaimers.benchmarkOnly')}</p>
            {benchmarkResult && (
              <pre
                data-testid="assistant-benchmark-result"
                className="max-h-48 overflow-auto rounded bg-slate-50 p-2 text-[10px] font-mono"
              >
                {JSON.stringify(benchmarkResult, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {isOps && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2 text-sm font-bold">{t('ministry.tabMedical')}</h3>
            <div className="mb-2 flex gap-2">
              <input aria-label={t('ministry.pilgrimId')} value={pilgrimIdInput} onChange={(e) => setPilgrimIdInput(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-xs font-mono" />
              <button type="button" onClick={() => void readMedical()} className="rounded bg-emerald-700 px-3 py-1 text-xs text-white">{t('ministry.readMedical')}</button>
            </div>
            {medicalResult && <pre className="overflow-x-auto rounded bg-slate-50 p-2 text-[11px]">{medicalResult}</pre>}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2 text-sm font-bold">{t('ministry.tabTracks')}</h3>
            <div className="mb-2 flex gap-2">
              <input aria-label={t('ministry.pilgrimId')} value={pilgrimIdInput} onChange={(e) => setPilgrimIdInput(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-xs font-mono" />
              <button type="button" onClick={() => void readTracks()} className="rounded bg-slate-800 px-3 py-1 text-xs text-white">{t('ministry.readTracks')}</button>
            </div>
            {tracksResult && <p className="text-xs text-slate-700">{tracksResult}</p>}
          </div>
        </div>
      )}

      {(isOps || isAdm) && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2" data-testid="ops-route-approval-queue">
          <h3 className="text-sm font-bold text-slate-900">{t('hotelRoutes.approvalQueueTitle')}</h3>
          <div className="space-y-1.5 text-xs">
            {routesQueue.map((r) => {
              const id = String(r.id);
              const isApproved = Number(r.is_approved) === 1;
              const tpLen = Array.isArray(r.turnPoints) ? r.turnPoints.length : 0;
              return (
                <div
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-bold">{id}</span> · {isAr ? String(r.name_ar) : String(r.name_en)}
                    {r.hotel_id ? ` · ${String(r.hotel_id)}` : ' · GLOBAL'}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        isApproved ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {isApproved
                        ? `${t('hotelRoutes.approved')} · ${tpLen} turns`
                        : t('hotelRoutes.pendingApproval')}
                    </span>
                    {!isApproved && (
                      <button
                        type="button"
                        data-testid={`approve-route-${id}`}
                        onClick={() => void approveRoute(id)}
                        className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                      >
                        {t('hotelRoutes.approveAction')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {report && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold">{t('ministry.tabReports')}</h3>
              <p className="text-xs text-slate-500">{t('ministry.noPii')}</p>
            </div>
            {STATIC_DEMO_MODE ? (
              <button
                type="button"
                onClick={() => downloadCsv('daily-report.csv', [report])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> {t('ministry.exportCsv')}
              </button>
            ) : (
              <a
                href="/api/v1/reports/daily/export"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> {t('ministry.exportCsv')}
              </a>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            {Object.entries(report).map(([k, v]) => (
              <div key={k} className="rounded bg-slate-50 p-2">
                <div className="text-[11px] text-slate-500">{k}</div>
                <div className="font-mono font-bold text-slate-900">{String(v ?? '—')}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {isAdm && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="mb-2 text-sm font-bold">{t('ministry.tabAdmin')} — PDPL</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input aria-label={t('ministry.pilgrimId')} value={pilgrimIdInput} onChange={(e) => setPilgrimIdInput(e.target.value)} className="rounded border border-slate-300 px-2 py-1 font-mono" />
              <button type="button" onClick={() => void toggleConsent(true)} className="rounded bg-emerald-700 px-3 py-1 text-white">{t('ministry.grantConsent')}</button>
              <button type="button" onClick={() => void toggleConsent(false)} className="rounded bg-amber-600 px-3 py-1 text-white">{t('ministry.revokeConsent')}</button>
              <button type="button" onClick={() => void anonymize()} className="rounded bg-red-600 px-3 py-1 text-white">{t('ministry.anonymize')}</button>
              <span className="ms-auto text-slate-600">
                {t('ministry.retentionCandidates')} ({retention?.retentionDays ?? 90}d): {retention?.candidates.length ?? 0}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold">{t('ministry.auditLog')} ({auditLogs.length})</h3>
              {STATIC_DEMO_MODE ? (
                <button
                  type="button"
                  onClick={() => downloadCsv('audit-logs.csv', auditLogs)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> {t('ministry.exportCsv')}
                </button>
              ) : (
                <a
                  href="/api/v1/audit-logs/export"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> {t('ministry.exportCsv')}
                </a>
              )}
            </div>
            <div className="max-h-60 overflow-y-auto text-[11px]">
              {auditLogs.slice(0, 30).map((l) => (
                <div key={String(l.id)} className="flex flex-wrap gap-2 border-b border-slate-100 py-1 font-mono">
                  <span className="font-semibold text-slate-700">{String(l.action)}</span>
                  <span className={l.outcome === 'denied' ? 'text-red-600' : l.outcome === 'conflict' ? 'text-amber-600' : 'text-emerald-700'}>
                    {String(l.outcome)}
                  </span>
                  <span className="text-slate-500">{String(l.actor_role ?? 'system')}</span>
                  <span className="text-slate-400">{String(l.target_id ?? '')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
