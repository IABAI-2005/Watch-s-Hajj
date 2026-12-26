import { useTranslation } from 'react-i18next';
import { CheckCircle2, Compass, HeartPulse, HelpCircle, Volume2 } from 'lucide-react';
import type { PresetMessageEventType } from '@spw/watch-core';

export interface HelpMessageStatus {
  eventType: PresetMessageEventType;
  clientEventId: string;
  delivered: boolean;
}

interface WatchHelpSheetProps {
  isAr: boolean;
  lastMessage: HelpMessageStatus | null;
  onSelect: (eventType: PresetMessageEventType) => void;
  onClose: () => void;
}

const HELP_OPTIONS: Array<{
  eventType: PresetMessageEventType;
  labelKey: string;
  icon: typeof Compass;
  tone: string;
  testId: string;
}> = [
  {
    eventType: 'pilgrim_lost',
    labelKey: 'watchHelp.lost',
    icon: Compass,
    tone: 'bg-red-700 hover:bg-red-800 text-white',
    testId: 'help-btn-pilgrim_lost'
  },
  {
    eventType: 'pilgrim_exhausted',
    labelKey: 'watchHelp.exhausted',
    icon: HeartPulse,
    tone: 'bg-amber-600 hover:bg-amber-700 text-white',
    testId: 'help-btn-pilgrim_exhausted'
  },
  {
    eventType: 'pilgrim_need_help',
    labelKey: 'watchHelp.needHelp',
    icon: HelpCircle,
    tone: 'bg-orange-700 hover:bg-orange-800 text-white',
    testId: 'help-btn-pilgrim_need_help'
  },
  {
    eventType: 'pilgrim_finished',
    labelKey: 'watchHelp.finished',
    icon: CheckCircle2,
    tone: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    testId: 'help-btn-pilgrim_finished'
  }
];

export function WatchHelpSheet({ isAr, lastMessage, onSelect, onClose }: WatchHelpSheetProps) {
  const { t } = useTranslation();

  return (
    <section
      data-testid="watch-help-sheet"
      dir={isAr ? 'rtl' : 'ltr'}
      className="mx-auto w-full max-w-[360px] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-md"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
          <Volume2 className="h-4 w-4 text-amber-700" aria-hidden="true" />
          <span>{t('watchHelp.title')}</span>
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
        >
          {t('watchFace.backToWatch')}
        </button>
      </div>

      <p className="text-[11px] text-slate-600">{t('watchHelp.subtitle')}</p>

      {/* Exactly four spoken preset icon buttons — ZERO free-text input (D-055) */}
      <div className="grid grid-cols-2 gap-2.5">
        {HELP_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          return (
            <button
              key={opt.eventType}
              type="button"
              data-testid={opt.testId}
              onClick={() => onSelect(opt.eventType)}
              className={`flex min-h-[78px] flex-col items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-bold shadow-sm transition ${opt.tone}`}
            >
              <Icon className="h-6 w-6" aria-hidden="true" />
              <span>{t(opt.labelKey)}</span>
            </button>
          );
        })}
      </div>

      <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 border border-slate-200">
        {t('watchHelp.finishedLogOnlyNote')}
      </p>

      {lastMessage && (
        <div
          role="status"
          data-testid="watch-help-status"
          className={`rounded-xl px-3 py-2 text-xs font-semibold ${
            lastMessage.delivered
              ? 'bg-emerald-100 text-emerald-900'
              : 'bg-amber-100 text-amber-950'
          }`}
        >
          {lastMessage.delivered ? t('pilgrim.delivered') : t('pilgrim.sosSavedSeekStaff')}
        </div>
      )}
    </section>
  );
}
