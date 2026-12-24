import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiFetch, ApiError } from '../api/client.ts';
import type { JourneyAlertItem } from './JourneyAlertQueue.tsx';

export function HandoffDispositionModal({
  alert,
  onClose,
  onSaved
}: {
  alert: JourneyAlertItem;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [disposition, setDisposition] = useState<'resolved_with_assistance' | 'handed_over' | 'unresolved_escalated'>('handed_over');
  const [transferredToRole, setTransferredToRole] = useState('operations_room_operator');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!note.trim()) {
      setErr(t('ritual.handoff.noteRequiredError'));
      return;
    }
    setErr(null);
    setSaving(true);
    try {
      await apiFetch(`/api/v1/journey-alerts/${alert.id}/disposition`, {
        method: 'POST',
        body: JSON.stringify({
          disposition,
          transferredToRole: disposition === 'resolved_with_assistance' ? null : transferredToRole,
          note: note.trim()
        })
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof ApiError ? (isAr ? e.messageAr : e.messageEn) : t('ritual.handoff.submitFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="handoff-disposition-modal"
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl space-y-3 text-xs">
        <h3 className="text-sm font-bold text-slate-900">{t('ritual.handoff.title')}</h3>
        <p className="text-slate-600">{t('ritual.handoff.requiredNotice')}</p>
        <div className="rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-700">
          {alert.id} · {alert.type} · {alert.watch_id}
        </div>

        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">{t('ritual.handoff.dispositionLabel')}</span>
          <select
            data-testid="handoff-disposition-select"
            value={disposition}
            onChange={(e) => setDisposition(e.target.value as typeof disposition)}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          >
            <option value="resolved_with_assistance">{t('ritual.handoff.resolvedWithAssistance')}</option>
            <option value="handed_over">{t('ritual.handoff.handedOver')}</option>
            <option value="unresolved_escalated">{t('ritual.handoff.unresolvedEscalated')}</option>
          </select>
        </label>

        {disposition !== 'resolved_with_assistance' && (
          <label className="block space-y-1">
            <span className="font-semibold text-slate-700">{t('ritual.handoff.transferredToLabel')}</span>
            <select
              value={transferredToRole}
              onChange={(e) => setTransferredToRole(e.target.value)}
              className="w-full rounded border border-slate-300 px-2 py-1.5"
            >
              <option value="operations_room_operator">{t('ritual.handoff.roleOps')}</option>
              <option value="group_supervisor">{t('ritual.handoff.roleGs')}</option>
            </select>
          </label>
        )}

        <label className="block space-y-1">
          <span className="font-semibold text-slate-700">{t('ritual.handoff.noteLabel')}</span>
          <textarea
            data-testid="handoff-disposition-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('ritual.handoff.notePlaceholder')}
            className="w-full rounded border border-slate-300 px-2 py-1.5"
          />
        </label>

        {err && <p className="font-medium text-red-700">{err}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            data-testid="handoff-disposition-submit"
            disabled={saving}
            onClick={() => void submit()}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
