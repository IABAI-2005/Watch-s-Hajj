import { useTranslation } from 'react-i18next';
import { ShieldAlert } from 'lucide-react';

const GATE_KEYS: Array<{ id: string; titleKey: string }> = [
  { id: 'Gate 1', titleKey: 'ritual.gates.gate1' },
  { id: 'Gate 2', titleKey: 'ritual.gates.gate2' },
  { id: 'Gate 3', titleKey: 'ritual.gates.gate3' },
  { id: 'Gate 4', titleKey: 'ritual.gates.gate4' },
  { id: 'Gate 5', titleKey: 'ritual.gates.gate5' }
];

/**
 * Read-only External Readiness Gates Banner (Feature 002 US6 / T044, FR-018, FR-036, SC-012).
 * Explicitly separates Technical Completion (Software Simulation) from production readiness.
 */
export function ExternalGatesBanner() {
  const { t } = useTranslation();
  return (
    <section
      data-testid="external-gates-banner"
      className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2 text-xs text-amber-950"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold">
          <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
          <span>{t('ritual.gates.header')}</span>
        </div>
        <span className="rounded-full border border-amber-400 bg-amber-200 px-2.5 py-0.5 text-[10px] font-extrabold">
          {t('ritual.gates.badge')}
        </span>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {GATE_KEYS.map((g) => (
          <div key={g.id} className="rounded border border-amber-200 bg-white/80 px-2.5 py-1.5">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold">
              <span>{g.id}</span>
              <span className="text-amber-800">{t('ritual.gates.statusOpen')}</span>
            </div>
            <div className="text-[11px] text-slate-800">{t(g.titleKey)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
