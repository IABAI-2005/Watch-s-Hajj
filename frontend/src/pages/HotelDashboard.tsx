import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2 } from 'lucide-react';
import { apiFetch, ApiError, type AuthUser } from '../api/client.ts';
import { useEventStream } from '../api/useEventStream.ts';
import { LifecycleTable, type GuestItem, type WatchItem } from '../components/LifecycleTable.tsx';
import { TelemetryPanel } from '../components/TelemetryPanel.tsx';
import { AlertQueue, type AlertItem } from '../components/AlertQueue.tsx';
import { NotificationLogPanel, type NotificationItem } from '../components/NotificationLogPanel.tsx';
import { OfflineMapView } from '../components/OfflineMapView.tsx';
import { JourneyProvisioningPanel } from '../components/JourneyProvisioningPanel.tsx';
import { JourneyAlertQueue, type JourneyAlertItem } from '../components/JourneyAlertQueue.tsx';
import { WatchLinkPanel, canGenerateWatchLink } from '../components/WatchLinkPanel.tsx';
import {
  HotelRouteEditor,
  type HotelPackageSummary,
  type HotelRouteItem
} from '../components/HotelRouteEditor.tsx';

interface JourneySummaryItem {
  id: string;
  watch_id: string;
  group_id: string;
  pathway_type: string;
  status: string;
  assigned_route_id: string | null;
  assigned_assembly_point_id: string | null;
  pref_locale: 'ar' | 'en';
  pref_volume_pct: number;
  pref_default_visual_mode: 'simple_primary' | 'high_contrast';
  current_stage_summary: string | null;
}

export function HotelDashboard({ user }: { user: AuthUser }) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const isInventory = user.role === 'hotel_inventory_staff';
  const caps = user.hotelCapabilities;

  // HIS NEVER inherits monitoring, location, SOS, or journey-operations capabilities (D-020, D-027, D-043)
  const canMonitoring = !isInventory && Boolean(caps && (caps.cap_device_health || caps.cap_live_location || caps.cap_route_compliance_off_route));
  const canSos = !isInventory && Boolean(caps && (caps.cap_sos_awareness_readonly || caps.cap_sos_response));
  const canMap = !isInventory && Boolean(caps && (caps.cap_live_location || caps.cap_route_compliance_off_route || caps.cap_sos_response));
  const canJourneys = !isInventory && Boolean(caps?.cap_journey_operations);

  const [tab, setTab] = useState<'inventory' | 'monitoring' | 'sos' | 'map' | 'journeys'>('inventory');
  const [watches, setWatches] = useState<WatchItem[]>([]);
  const [guests, setGuests] = useState<GuestItem[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [journeys, setJourneys] = useState<JourneySummaryItem[]>([]);
  const [journeyAlerts, setJourneyAlerts] = useState<JourneyAlertItem[]>([]);
  const [journeyMsg, setJourneyMsg] = useState<string | null>(null);
  const [hotelRoutes, setHotelRoutes] = useState<HotelRouteItem[]>([]);
  const [latestPackage, setLatestPackage] = useState<HotelPackageSummary | null>(null);
  const [journeyDrafts, setJourneyDrafts] = useState<
    Record<
      string,
      {
        assigned_route_id: string;
        assigned_assembly_point_id: string;
        pref_volume_pct: number;
        pref_default_visual_mode: 'simple_primary' | 'high_contrast';
      }
    >
  >({});

  const load = useCallback(async () => {
    const [wRes, gRes] = await Promise.all([
      apiFetch<{ watches: WatchItem[] }>('/api/v1/watches'),
      apiFetch<{ pilgrims: GuestItem[] }>('/api/v1/pilgrims')
    ]);
    setWatches(wRes.watches);
    setGuests(gRes.pilgrims);

    if (canMonitoring || canSos) {
      const [aRes, nRes] = await Promise.all([
        apiFetch<{ alerts: AlertItem[] }>('/api/v1/alerts'),
        apiFetch<{ notifications: NotificationItem[] }>('/api/v1/notifications')
      ]);
      setAlerts(aRes.alerts);
      setNotifications(nRes.notifications);
    }

    if (canJourneys) {
      const [jRes, jaRes, rRes, pRes] = await Promise.all([
        apiFetch<{ journeys: JourneySummaryItem[] }>('/api/v1/journeys'),
        apiFetch<{ alerts: JourneyAlertItem[] }>('/api/v1/journey-alerts'),
        apiFetch<{ routes: HotelRouteItem[] }>('/api/v1/routes'),
        user.hotelId
          ? apiFetch<{ package: HotelPackageSummary | null }>(`/api/v1/hotels/${user.hotelId}/packages/latest`)
          : Promise.resolve({ package: null })
      ]);
      setJourneys(jRes.journeys);
      setJourneyAlerts(jaRes.alerts);
      setHotelRoutes(rRes.routes);
      setLatestPackage(pRes.package);
      setJourneyDrafts((prev) => {
        const next = { ...prev };
        for (const j of jRes.journeys) {
          if (!next[j.id]) {
            next[j.id] = {
              assigned_route_id: j.assigned_route_id ?? '',
              assigned_assembly_point_id: j.assigned_assembly_point_id ?? '',
              pref_volume_pct: j.pref_volume_pct,
              pref_default_visual_mode: j.pref_default_visual_mode
            };
          }
        }
        return next;
      });
    }
  }, [canMonitoring, canSos, canJourneys]);

  const buildHotelPackage = async () => {
    if (!user.hotelId) return;
    const res = await apiFetch<{ package: HotelPackageSummary }>(`/api/v1/hotels/${user.hotelId}/packages`, {
      method: 'POST'
    });
    setLatestPackage(res.package);
  };

  const updateJourneyAllowlist = async (journeyId: string, patch: Record<string, unknown>) => {
    setJourneyMsg(null);
    try {
      await apiFetch(`/api/v1/journeys/${journeyId}/operational`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setJourneyMsg(t('ritual.hos.updatedSuccess', { journeyId }));
      await load();
    } catch (e) {
      setJourneyMsg(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('ritual.hos.updateFailed'));
    }
  };

  useEffect(() => {
    void load();
  }, [load]);

  useEventStream(true, {
    onAlertUpdated: () => void load(),
    onJourneyAlertUpdated: () => void load(),
    onTelemetry: () => void load(),
    onWatchStateReset: () => void load()
  });

  return (
    <div className="space-y-4 stagger-enter">
      <div className="page-heading-row">
        <div className="page-heading-copy">
          <span className="page-heading-icon"><Building2 size={20} aria-hidden="true" /></span>
          <div>
            <h2>{t('hotel.title')} — <bdi dir="ltr" className="font-mono text-emerald-700">{user.hotelId}</bdi></h2>
            <p>{t(`roles.${user.role}`)}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-sm">
        <button
          type="button"
          onClick={() => setTab('inventory')}
          className={`rounded-lg px-3 py-1.5 font-medium ${tab === 'inventory' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
        >
          {t('hotel.tabInventory')}
        </button>
        {canMonitoring && (
          <button
            type="button"
            data-testid="hotel-tab-monitoring"
            onClick={() => setTab('monitoring')}
            className={`rounded-lg px-3 py-1.5 font-medium ${tab === 'monitoring' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
          >
            {t('hotel.tabMonitoring')}
          </button>
        )}
        {canSos && (
          <button
            type="button"
            data-testid="hotel-tab-sos"
            onClick={() => setTab('sos')}
            className={`rounded-lg px-3 py-1.5 font-medium ${tab === 'sos' ? 'bg-red-700 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
          >
            {t('hotel.tabSos')}
          </button>
        )}
        {canMap && (
          <button
            type="button"
            data-testid="hotel-tab-map"
            onClick={() => setTab('map')}
            className={`rounded-lg px-3 py-1.5 font-medium ${tab === 'map' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
          >
            {t('hotel.tabMap')}
          </button>
        )}
        {canJourneys && (
          <button
            type="button"
            data-testid="hotel-tab-journeys"
            onClick={() => setTab('journeys')}
            className={`rounded-lg px-3 py-1.5 font-medium ${tab === 'journeys' ? 'bg-indigo-700 text-white' : 'bg-white text-slate-700 border border-slate-200'}`}
          >
            {t('ritual.hos.tabTitle')}
          </button>
        )}
      </div>

      {tab === 'inventory' && (
        <div className="space-y-4">
          <LifecycleTable watches={watches} guests={guests} canManage={isInventory} onChanged={() => void load()} />
          {canGenerateWatchLink(user) && <WatchLinkPanel user={user} watches={watches} />}
          {isInventory && (
            <JourneyProvisioningPanel watches={watches} guests={guests} onProvisioned={() => void load()} />
          )}
        </div>
      )}
      {tab === 'monitoring' && canMonitoring && (
        <div className="space-y-4">
          <TelemetryPanel watches={watches} caps={caps} />
          <AlertQueue alerts={alerts.filter((a) => a.type !== 'sos')} user={user} onChanged={() => void load()} />
        </div>
      )}
      {tab === 'sos' && canSos && (
        <div className="space-y-4">
          <AlertQueue alerts={alerts.filter((a) => a.type === 'sos')} user={user} onChanged={() => void load()} />
          <NotificationLogPanel items={notifications} />
        </div>
      )}
      {tab === 'map' && canMap && <OfflineMapView watches={watches} />}
      {tab === 'journeys' && canJourneys && (
        <div className="space-y-4" data-testid="hos-journeys-panel">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{t('ritual.hos.panelTitle', { count: journeys.length })}</h3>
              <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">cap_journey_operations = 1</span>
            </div>
            {journeyMsg && <p className="rounded bg-slate-100 px-2 py-1 font-mono text-slate-700">{journeyMsg}</p>}
            {journeys.length === 0 ? (
              <p className="text-slate-500">{t('ritual.hos.empty')}</p>
            ) : (
              <div className="space-y-2">
                {journeys.map((j) => {
                  const draft = journeyDrafts[j.id] ?? {
                    assigned_route_id: j.assigned_route_id ?? '',
                    assigned_assembly_point_id: j.assigned_assembly_point_id ?? '',
                    pref_volume_pct: j.pref_volume_pct,
                    pref_default_visual_mode: j.pref_default_visual_mode
                  };
                  const setDraft = (patch: Partial<typeof draft>) =>
                    setJourneyDrafts((prev) => ({
                      ...prev,
                      [j.id]: { ...draft, ...patch }
                    }));

                  return (
                    <div key={j.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono text-[11px] space-y-0.5">
                          <div className="font-bold text-slate-900">{j.id} · {j.watch_id} · {j.pathway_type}</div>
                          <div className="text-slate-600">
                            group: {j.group_id} · stage: {j.current_stage_summary ?? '—'} · locale: {j.pref_locale} · vol: {j.pref_volume_pct}% · contrast: {j.pref_default_visual_mode}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void updateJourneyAllowlist(j.id, { pref_locale: j.pref_locale === 'ar' ? 'en' : 'ar' })}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium hover:bg-slate-100"
                          >
                            {t('ritual.hos.toggleLocale')}
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateJourneyAllowlist(j.id, { triggerOperationalSync: true })}
                            className="rounded bg-indigo-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-800"
                          >
                            {t('ritual.hos.operationalSync')}
                          </button>
                        </div>
                      </div>

                      {/* T034: Exclusive 4-item HOS operational allowlist controls (zero religious/completion editing) */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 items-end text-[11px] border-t border-slate-200 pt-2">
                        <label className="space-y-0.5">
                          <span className="font-semibold text-slate-600">{t('ritual.hos.routeId')}</span>
                          <input
                            type="text"
                            data-testid={`hos-journey-route-${j.id}`}
                            value={draft.assigned_route_id}
                            onChange={(e) => setDraft({ assigned_route_id: e.target.value })}
                            placeholder="e.g. R-HARAM-01"
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="font-semibold text-slate-600">{t('ritual.hos.assemblyPoint')}</span>
                          <input
                            type="text"
                            data-testid={`hos-journey-ap-${j.id}`}
                            value={draft.assigned_assembly_point_id}
                            onChange={(e) => setDraft({ assigned_assembly_point_id: e.target.value })}
                            placeholder="e.g. AP-G-1"
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="font-semibold text-slate-600">{t('ritual.hos.volumePct')}</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            data-testid={`hos-journey-volume-${j.id}`}
                            value={draft.pref_volume_pct}
                            onChange={(e) => setDraft({ pref_volume_pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="font-semibold text-slate-600">{t('ritual.hos.visualMode')}</span>
                          <select
                            data-testid={`hos-journey-contrast-${j.id}`}
                            value={draft.pref_default_visual_mode}
                            onChange={(e) => setDraft({ pref_default_visual_mode: e.target.value as 'simple_primary' | 'high_contrast' })}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1"
                          >
                            <option value="simple_primary">simple_primary</option>
                            <option value="high_contrast">high_contrast</option>
                          </select>
                        </label>
                        <button
                          type="button"
                          data-testid={`hos-journey-save-${j.id}`}
                          onClick={() =>
                            void updateJourneyAllowlist(j.id, {
                              assigned_route_id: draft.assigned_route_id.trim() || null,
                              assigned_assembly_point_id: draft.assigned_assembly_point_id.trim() || null,
                              pref_volume_pct: draft.pref_volume_pct,
                              pref_default_visual_mode: draft.pref_default_visual_mode
                            })
                          }
                          className="rounded bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
                        >
                          {t('ritual.hos.saveAllowlist')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <JourneyAlertQueue alerts={journeyAlerts} onChanged={() => void load()} />

          {/* T3.3 / D-053: HOS own-hotel walking route drafts & versioned SHA-256 package builder */}
          <HotelRouteEditor
            userHotelId={user.hotelId ?? null}
            routes={hotelRoutes}
            latestPackage={latestPackage}
            onBuildPackage={buildHotelPackage}
            onSaved={load}
          />
        </div>
      )}
    </div>
  );
}
