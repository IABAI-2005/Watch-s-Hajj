import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PackagePlus, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client.ts';
import type { GuestItem, WatchItem } from './LifecycleTable.tsx';

interface JourneyTemplateItem {
  id: string;
  name_en: string;
  name_ar: string;
  pathway_type: string;
  ritual_package_id: string;
  approval_status?: string;
}

interface ProvisioningJobItem {
  id: string;
  watch_id: string;
  journey_id: string | null;
  template_id: string | null;
  channel_mode: string;
  status: string;
  created_sim_ms: number;
}

/**
 * HIS Checkout Journey Provisioning Panel (Feature 002 US4 / T033).
 * Strictly limited to selecting an approved template + permitted non-religious preferences
 * and viewing non-PII provisioning job manifest status (zero ritual progress, monitoring, or SOS).
 */
export function JourneyProvisioningPanel({
  watches,
  guests,
  onProvisioned
}: {
  watches: WatchItem[];
  guests: GuestItem[];
  onProvisioned?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const [templates, setTemplates] = useState<JourneyTemplateItem[]>([]);
  const [selectedWatchId, setSelectedWatchId] = useState<string>('');
  const [selectedPilgrimId, setSelectedPilgrimId] = useState<string>('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [prefLocale, setPrefLocale] = useState<'ar' | 'en'>('ar');
  const [prefVolumePct, setPrefVolumePct] = useState<number>(80);
  const [prefVisualMode, setPrefVisualMode] = useState<'simple_primary' | 'high_contrast'>('simple_primary');
  const [jobs, setJobs] = useState<ProvisioningJobItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const eligibleWatches = watches.filter((w) => w.pool_status === 'available' || w.pool_status === 'assigned');

  const loadTemplates = useCallback(async () => {
    try {
      const res = await apiFetch<{ templates: JourneyTemplateItem[] }>('/api/v1/journey-templates');
      setTemplates(res.templates);
      if (!selectedTemplateId && res.templates.length > 0) {
        setSelectedTemplateId(res.templates[0].id);
      }
    } catch {
      // ignore load failure
    }
  }, [selectedTemplateId]);

  const loadJobs = useCallback(async (watchId: string) => {
    if (!watchId) {
      setJobs([]);
      return;
    }
    try {
      const res = await apiFetch<{ jobs: ProvisioningJobItem[] }>(`/api/v1/watches/${watchId}/provisioning-jobs`);
      setJobs(res.jobs);
    } catch {
      setJobs([]);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  useEffect(() => {
    if (!selectedWatchId && eligibleWatches.length > 0) {
      setSelectedWatchId(eligibleWatches[0].id);
    }
  }, [eligibleWatches, selectedWatchId]);

  useEffect(() => {
    if (!selectedPilgrimId && guests.length > 0) {
      setSelectedPilgrimId(guests[0].id);
    }
  }, [guests, selectedPilgrimId]);

  useEffect(() => {
    void loadJobs(selectedWatchId);
  }, [selectedWatchId, loadJobs]);

  const handleProvision = async () => {
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/api/v1/watches/${selectedWatchId}/provision-journey`, {
        method: 'POST',
        body: JSON.stringify({
          pilgrimId: selectedPilgrimId,
          templateId: selectedTemplateId,
          pref_locale: prefLocale,
          pref_volume_pct: prefVolumePct,
          pref_default_visual_mode: prefVisualMode
        })
      });
      setMsg(t('ritual.provisioning.provisionedSuccess', { watchId: selectedWatchId }));
      await loadJobs(selectedWatchId);
      onProvisioned?.();
    } catch (e) {
      setErr(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('ritual.provisioning.provisionFailed'));
    }
  };

  const selectedTemplate = templates.find((tpl) => tpl.id === selectedTemplateId);
  const isDraft = (selectedTemplate?.approval_status ?? 'draft_synthetic') === 'draft_synthetic';

  return (
    <section
      data-testid="journey-provisioning-panel"
      className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackagePlus className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-bold text-slate-900">{t('ritual.provisioning.title')}</h3>
        </div>
        {selectedTemplate && (
          <span
            data-testid="provisioning-approval-badge"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              isDraft
                ? 'border border-amber-300 bg-amber-100 text-amber-900'
                : 'border border-emerald-300 bg-emerald-100 text-emerald-900'
            }`}
          >
            {isDraft ? <ShieldAlert className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
            {isDraft ? t('ritual.badge.draft_synthetic') : t('ritual.badge.scholarly_approved')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs">
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.watchLabel')}</span>
          <select
            value={selectedWatchId}
            onChange={(e) => setSelectedWatchId(e.target.value)}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            {eligibleWatches.map((w) => (
              <option key={w.id} value={w.id}>
                {w.id} ({w.pool_status})
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.activeGuestLabel')}</span>
          <select
            value={selectedPilgrimId}
            onChange={(e) => setSelectedPilgrimId(e.target.value)}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            {guests.map((g) => (
              <option key={g.id} value={g.id}>
                {g.id} ({g.name ?? t('ritual.provisioning.guestFallback')})
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.selectTemplate')}</span>
          <select
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(e.target.value)}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {isAr ? tpl.name_ar : tpl.name_en} ({tpl.pathway_type})
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Non-religious checkout preferences only */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs items-end">
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.languageLabel')}</span>
          <select
            value={prefLocale}
            onChange={(e) => setPrefLocale(e.target.value as 'ar' | 'en')}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            <option value="ar">العربية (ar)</option>
            <option value="en">English (en)</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.audioVolumeLabel')}</span>
          <input
            type="number"
            min={0}
            max={100}
            value={prefVolumePct}
            onChange={(e) => setPrefVolumePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          />
        </label>

        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{t('ritual.provisioning.accessibilityContrastLabel')}</span>
          <select
            value={prefVisualMode}
            onChange={(e) => setPrefVisualMode(e.target.value as 'simple_primary' | 'high_contrast')}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            <option value="simple_primary">simple_primary</option>
            <option value="high_contrast">high_contrast</option>
          </select>
        </label>

        <button
          type="button"
          data-testid="provision-journey-btn"
          disabled={!selectedWatchId || !selectedPilgrimId || !selectedTemplateId}
          onClick={() => void handleProvision()}
          className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
        >
          {t('ritual.provisioning.initiate')}
        </button>
      </div>

      {msg && <p className="text-xs font-medium text-emerald-700">{msg}</p>}
      {err && <p className="text-xs font-medium text-red-700">{err}</p>}

      {jobs.length > 0 && (
        <div className="border-t border-slate-100 pt-2 text-[11px] space-y-1">
          <div className="font-semibold text-slate-600">{t('ritual.provisioning.jobsTitle', { count: jobs.length })}</div>
          {jobs.slice(0, 5).map((j) => (
            <div key={j.id} className="flex flex-wrap gap-2 rounded bg-slate-50 px-2 py-1 font-mono">
              <span>{j.id}</span>
              <span className="text-slate-500">{j.channel_mode}</span>
              <span className="font-semibold text-emerald-700">{j.status}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
