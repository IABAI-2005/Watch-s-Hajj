import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { ActivityTimeWindow, LatLon } from '@spw/watch-core';
import { apiFetch, ApiError } from '../api/client.ts';
import { OfflineMapView } from './OfflineMapView.tsx';

export interface HotelRouteWaypoint {
  lat: number;
  lon: number;
  labelAr?: string;
  labelEn?: string;
}

export interface HotelRouteItem {
  id: string;
  hotel_id: string | null;
  name_en: string;
  name_ar: string;
  version: number;
  is_approved: number;
  waypoints?: HotelRouteWaypoint[];
  activityTimes?: ActivityTimeWindow[];
  turnPoints?: unknown[];
}

export interface HotelPackageSummary {
  id: string;
  hotelId: string;
  version: number;
  checksumSha256: string;
  mapVersion: string | null;
  audioPackVersion: string | null;
  createdAt: string;
}

interface WaypointDraft {
  lat: string;
  lon: string;
  labelAr: string;
  labelEn: string;
}

interface ActivityDraft {
  labelAr: string;
  labelEn: string;
  startLocal: string;
  endLocal: string;
}

const EMPTY_WAYPOINTS = (): WaypointDraft[] => [
  { lat: '', lon: '', labelAr: '', labelEn: '' },
  { lat: '', lon: '', labelAr: '', labelEn: '' }
];

function msToDatetimeLocal(ms: number | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isValidCoord(latRaw: string, lonRaw: string): { lat: number; lon: number } | null {
  if (!latRaw.trim() || !lonRaw.trim()) return null;
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function HotelRouteEditor({
  userHotelId,
  routes,
  latestPackage,
  onBuildPackage,
  onSaved
}: {
  userHotelId: string | null;
  routes: HotelRouteItem[];
  latestPackage: HotelPackageSummary | null;
  onBuildPackage: () => Promise<void>;
  onSaved: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [editingRouteId, setEditingRouteId] = useState<string | null>(null);
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [waypoints, setWaypoints] = useState<WaypointDraft[]>(EMPTY_WAYPOINTS);
  const [activities, setActivities] = useState<ActivityDraft[]>([]);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewWaypoints: LatLon[] = useMemo(() => {
    const pts: LatLon[] = [];
    for (const wp of waypoints) {
      const parsed = isValidCoord(wp.lat, wp.lon);
      if (parsed) pts.push(parsed);
    }
    return pts;
  }, [waypoints]);

  const resetForm = () => {
    setEditingRouteId(null);
    setNameAr('');
    setNameEn('');
    setWaypoints(EMPTY_WAYPOINTS());
    setActivities([]);
  };

  const startEditing = (route: HotelRouteItem) => {
    setError(null);
    setMsg(null);
    setEditingRouteId(route.id);
    setNameAr(route.name_ar);
    setNameEn(route.name_en);
    const loadedWps = Array.isArray(route.waypoints) && route.waypoints.length >= 2
      ? route.waypoints.map((w) => ({
          lat: String(w.lat),
          lon: String(w.lon),
          labelAr: w.labelAr ?? '',
          labelEn: w.labelEn ?? ''
        }))
      : EMPTY_WAYPOINTS();
    setWaypoints(loadedWps);
    const loadedActs = Array.isArray(route.activityTimes)
      ? route.activityTimes.map((a) => ({
          labelAr: a.labelAr,
          labelEn: a.labelEn,
          startLocal: msToDatetimeLocal(a.startsAtMs),
          endLocal: msToDatetimeLocal(a.endsAtMs)
        }))
      : [];
    setActivities(loadedActs);
  };

  const handleMapClick = (point: LatLon) => {
    setWaypoints((prev) => {
      const emptyIdx = prev.findIndex((w) => !w.lat.trim() && !w.lon.trim());
      if (emptyIdx >= 0) {
        return prev.map((w, i) =>
          i === emptyIdx ? { ...w, lat: String(point.lat), lon: String(point.lon) } : w
        );
      }
      return [...prev, { lat: String(point.lat), lon: String(point.lon), labelAr: '', labelEn: '' }];
    });
  };

  const updateWaypoint = (idx: number, patch: Partial<WaypointDraft>) => {
    setWaypoints((prev) => prev.map((w, i) => (i === idx ? { ...w, ...patch } : w)));
  };

  const removeWaypoint = (idx: number) => {
    setWaypoints((prev) => (prev.length <= 2 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const updateActivity = (idx: number, patch: Partial<ActivityDraft>) => {
    setActivities((prev) => prev.map((a, i) => (i === idx ? { ...a, ...patch } : a)));
  };

  const removeActivity = (idx: number) => {
    setActivities((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async () => {
    setError(null);
    setMsg(null);

    const trimmedNameAr = nameAr.trim();
    const trimmedNameEn = nameEn.trim();
    if (!trimmedNameAr || !trimmedNameEn) {
      setError(t('hotelRoutes.nameRequired'));
      return;
    }

    if (waypoints.length < 2) {
      setError(t('hotelRoutes.waypointsMinError'));
      return;
    }

    const validatedWaypoints: HotelRouteWaypoint[] = [];
    for (let i = 0; i < waypoints.length; i += 1) {
      const wp = waypoints[i];
      const coords = isValidCoord(wp.lat, wp.lon);
      if (!coords) {
        setError(t('hotelRoutes.waypointInvalidError', { index: i + 1 }));
        return;
      }
      validatedWaypoints.push({
        lat: coords.lat,
        lon: coords.lon,
        ...(wp.labelAr.trim() ? { labelAr: wp.labelAr.trim() } : {}),
        ...(wp.labelEn.trim() ? { labelEn: wp.labelEn.trim() } : {})
      });
    }

    const validatedActivities: ActivityTimeWindow[] = [];
    for (let i = 0; i < activities.length; i += 1) {
      const act = activities[i];
      const labelAr = act.labelAr.trim();
      const labelEn = act.labelEn.trim();
      const startsAtMs = act.startLocal ? Date.parse(act.startLocal) : NaN;
      if (!labelAr || !labelEn || !Number.isFinite(startsAtMs)) {
        setError(t('hotelRoutes.activityInvalidError', { index: i + 1 }));
        return;
      }
      let endsAtMs: number | undefined;
      if (act.endLocal.trim()) {
        const parsedEnd = Date.parse(act.endLocal);
        if (!Number.isFinite(parsedEnd) || parsedEnd < startsAtMs) {
          setError(t('hotelRoutes.activityEndInvalidError', { index: i + 1 }));
          return;
        }
        endsAtMs = parsedEnd;
      }
      validatedActivities.push({
        labelAr,
        labelEn,
        startsAtMs,
        ...(endsAtMs !== undefined ? { endsAtMs } : {})
      });
    }

    setSubmitting(true);
    try {
      const payload = {
        name_ar: trimmedNameAr,
        name_en: trimmedNameEn,
        waypoints: validatedWaypoints,
        activityTimes: validatedActivities.length > 0 ? validatedActivities : null
      };
      if (editingRouteId) {
        await apiFetch(`/api/v1/routes/${editingRouteId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
        setMsg(t('hotelRoutes.draftUpdated', { routeId: editingRouteId }));
      } else {
        await apiFetch('/api/v1/routes', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        setMsg(t('hotelRoutes.draftSaved'));
      }
      resetForm();
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('hotelRoutes.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3" data-testid="hos-hotel-routes-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{t('hotelRoutes.title')}</h3>
          <p className="text-[11px] text-slate-500">{t('hotelRoutes.subtitle')}</p>
        </div>
        <button
          type="button"
          data-testid="build-hotel-package-btn"
          onClick={() => {
            setError(null);
            setMsg(null);
            void onBuildPackage().catch((e) => {
              setError(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('hotelRoutes.error'));
            });
          }}
          className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800"
        >
          {t('hotelRoutes.buildPackage')}
        </button>
      </div>

      {error && (
        <p role="alert" data-testid="route-editor-error" className="rounded bg-red-50 px-2.5 py-1.5 text-xs text-red-900">
          {error}
        </p>
      )}
      {msg && <p role="status" className="rounded bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-900">{msg}</p>}

      {latestPackage && (
        <div
          data-testid="hotel-latest-package"
          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px] text-slate-700"
        >
          <div>
            <strong>{latestPackage.id}</strong> · v{latestPackage.version} · map={latestPackage.mapVersion} · audio={latestPackage.audioPackVersion}
          </div>
          <div className="truncate text-[10px] text-slate-500">sha256: {latestPackage.checksumSha256}</div>
        </div>
      )}

      {/* Route name & editor mode header */}
      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-800">
            {editingRouteId
              ? t('hotelRoutes.editingTitle', { routeId: editingRouteId })
              : t('hotelRoutes.newDraftTitle')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="route-toggle-map-picker"
              onClick={() => setShowMapPicker((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {showMapPicker ? t('hotelRoutes.hideMapPicker') : t('hotelRoutes.showMapPicker')}
            </button>
            {editingRouteId && (
              <button
                type="button"
                data-testid="cancel-route-edit-btn"
                onClick={resetForm}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                {t('hotelRoutes.cancelEdit')}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
          <label className="space-y-0.5">
            <span className="font-semibold text-slate-600">{t('hotelRoutes.nameAr')}</span>
            <input
              type="text"
              data-testid="route-draft-name-ar"
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1"
            />
          </label>
          <label className="space-y-0.5">
            <span className="font-semibold text-slate-600">{t('hotelRoutes.nameEn')}</span>
            <input
              type="text"
              data-testid="route-draft-name-en"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2 py-1"
            />
          </label>
        </div>

        {showMapPicker && (
          <div className="space-y-1">
            <p className="text-[11px] text-slate-600">{t('hotelRoutes.mapPickerHint')}</p>
            <OfflineMapView
              watches={[]}
              route={previewWaypoints}
              onMapClick={handleMapClick}
              heightClass="h-64"
            />
          </div>
        )}

        {/* Waypoints list editor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              {t('hotelRoutes.waypointsTitle', { count: waypoints.length })}
            </span>
            <button
              type="button"
              data-testid="route-add-waypoint-btn"
              onClick={() =>
                setWaypoints((prev) => [...prev, { lat: '', lon: '', labelAr: '', labelEn: '' }])
              }
              className="inline-flex items-center gap-1 rounded border border-emerald-700 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              {t('hotelRoutes.addWaypoint')}
            </button>
          </div>

          <div className="space-y-1.5">
            {waypoints.map((wp, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-1.5 rounded border border-slate-200 bg-white p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] items-end text-[11px]"
              >
                <label className="space-y-0.5">
                  <span className="text-slate-500">{t('hotelRoutes.waypointLat')}</span>
                  <input
                    type="number"
                    step="any"
                    min={-90}
                    max={90}
                    data-testid={`route-wp-lat-${idx}`}
                    value={wp.lat}
                    onChange={(e) => updateWaypoint(idx, { lat: e.target.value })}
                    placeholder="21.4225"
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">{t('hotelRoutes.waypointLon')}</span>
                  <input
                    type="number"
                    step="any"
                    min={-180}
                    max={180}
                    data-testid={`route-wp-lon-${idx}`}
                    value={wp.lon}
                    onChange={(e) => updateWaypoint(idx, { lon: e.target.value })}
                    placeholder="39.8262"
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">{t('hotelRoutes.waypointLabelAr')}</span>
                  <input
                    type="text"
                    data-testid={`route-wp-label-ar-${idx}`}
                    value={wp.labelAr}
                    onChange={(e) => updateWaypoint(idx, { labelAr: e.target.value })}
                    className="w-full rounded border border-slate-300 px-2 py-1"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-slate-500">{t('hotelRoutes.waypointLabelEn')}</span>
                  <input
                    type="text"
                    data-testid={`route-wp-label-en-${idx}`}
                    value={wp.labelEn}
                    onChange={(e) => updateWaypoint(idx, { labelEn: e.target.value })}
                    className="w-full rounded border border-slate-300 px-2 py-1"
                  />
                </label>
                <button
                  type="button"
                  data-testid={`route-wp-remove-${idx}`}
                  disabled={waypoints.length <= 2}
                  onClick={() => removeWaypoint(idx)}
                  aria-label={t('hotelRoutes.removeWaypoint')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Activity schedule editor */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">
              {t('hotelRoutes.activitiesTitle', { count: activities.length })}
            </span>
            <button
              type="button"
              data-testid="route-add-activity-btn"
              onClick={() =>
                setActivities((prev) => [...prev, { labelAr: '', labelEn: '', startLocal: '', endLocal: '' }])
              }
              className="inline-flex items-center gap-1 rounded border border-indigo-700 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              {t('hotelRoutes.addActivity')}
            </button>
          </div>

          {activities.map((act, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-1.5 rounded border border-slate-200 bg-white p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto] items-end text-[11px]"
            >
              <label className="space-y-0.5">
                <span className="text-slate-500">{t('hotelRoutes.activityAr')}</span>
                <input
                  type="text"
                  data-testid={`route-act-label-ar-${idx}`}
                  value={act.labelAr}
                  onChange={(e) => updateActivity(idx, { labelAr: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-slate-500">{t('hotelRoutes.activityEn')}</span>
                <input
                  type="text"
                  data-testid={`route-act-label-en-${idx}`}
                  value={act.labelEn}
                  onChange={(e) => updateActivity(idx, { labelEn: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-slate-500">{t('hotelRoutes.activityStart')}</span>
                <input
                  type="datetime-local"
                  data-testid={`route-act-start-${idx}`}
                  value={act.startLocal}
                  onChange={(e) => updateActivity(idx, { startLocal: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <label className="space-y-0.5">
                <span className="text-slate-500">{t('hotelRoutes.activityEnd')}</span>
                <input
                  type="datetime-local"
                  data-testid={`route-act-end-${idx}`}
                  value={act.endLocal}
                  onChange={(e) => updateActivity(idx, { endLocal: e.target.value })}
                  className="w-full rounded border border-slate-300 px-2 py-1"
                />
              </label>
              <button
                type="button"
                data-testid={`route-act-remove-${idx}`}
                onClick={() => removeActivity(idx)}
                aria-label={t('hotelRoutes.removeActivity')}
                className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-300 text-slate-600 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={submitting}
            data-testid="create-route-draft-btn"
            onClick={() => void handleSubmit()}
            className="rounded bg-slate-800 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
          >
            {editingRouteId ? t('hotelRoutes.updateDraft') : t('hotelRoutes.saveDraft')}
          </button>
        </div>
      </div>

      {/* Existing routes list */}
      <div className="space-y-1.5 text-xs">
        {routes.map((r) => {
          const canEditOwn = Boolean(r.hotel_id && userHotelId && r.hotel_id === userHotelId);
          return (
            <div
              key={r.id}
              data-testid={`hotel-route-row-${r.id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-1.5"
            >
              <div>
                <span className="font-mono font-bold">{r.id}</span> · {isAr ? r.name_ar : r.name_en} (v{r.version})
                {Array.isArray(r.waypoints) && (
                  <span className="ms-2 text-[10px] text-slate-500">
                    {t('hotelRoutes.waypointCount', { count: r.waypoints.length })}
                  </span>
                )}
                {Array.isArray(r.activityTimes) && r.activityTimes.length > 0 && (
                  <span className="ms-2 text-[10px] text-slate-500">
                    {t('hotelRoutes.activityCount', { count: r.activityTimes.length })}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {canEditOwn && (
                  <button
                    type="button"
                    data-testid={`edit-hotel-route-${r.id}`}
                    onClick={() => startEditing(r)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    {t('hotelRoutes.editDraft')}
                  </button>
                )}
                <span
                  className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                    r.is_approved === 1 ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {r.is_approved === 1
                    ? `${t('hotelRoutes.approved')} · ${r.turnPoints?.length ?? 0} turns`
                    : t('hotelRoutes.pendingApproval')}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
