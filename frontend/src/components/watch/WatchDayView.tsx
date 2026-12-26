import { useTranslation } from 'react-i18next';
import { CheckCircle2, HelpCircle, Repeat, XCircle } from 'lucide-react';
import type {
  ConfirmationChoice,
  LocalRitualState,
  PathwayGraph
} from '@spw/watch-core';

interface WatchDayViewProps {
  isAr: boolean;
  pathway: PathwayGraph | null;
  ritualState: LocalRitualState | null;
  missingDayScript: boolean;
  onConfirm: (choice: ConfirmationChoice) => void;
  onRepeat: () => void;
  onClose: () => void;
}

export function WatchDayView({
  isAr,
  pathway,
  ritualState,
  missingDayScript,
  onConfirm,
  onRepeat,
  onClose
}: WatchDayViewProps) {
  const { t } = useTranslation();

  return (
    <section
      data-testid="watch-day-view"
      dir={isAr ? 'rtl' : 'ltr'}
      className="mx-auto w-full max-w-[360px] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-md"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">{t('watchDay.title')}</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
        >
          {t('watchFace.backToWatch')}
        </button>
      </div>

      {missingDayScript || !pathway || !ritualState ? (
        <div
          role="alert"
          data-testid="day-missing-script"
          className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-950"
        >
          {t('watchDay.missingScript')}
        </div>
      ) : (
        <>
          <div className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 border border-amber-200">
            {t('ritual.badge.draft_synthetic')} · {t('watchDay.manualOnlyNote')}
          </div>

          <ol className="space-y-2" data-testid="day-stages-list">
            {pathway.stages.map((stage, idx) => {
              const isCurrent = ritualState.currentStageId === stage.stageId;
              const isConfirmed = ritualState.confirmedStageIds.includes(stage.stageId);
              const isUncertain = ritualState.uncertainStageIds.includes(stage.stageId);
              return (
                <li
                  key={stage.stageId}
                  data-testid={`day-stage-${stage.stageId}`}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    isCurrent
                      ? 'border-emerald-600 bg-emerald-50 font-bold text-emerald-950'
                      : isConfirmed
                        ? 'border-slate-200 bg-slate-50 text-slate-700'
                        : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <span>
                    {idx + 1}. {isAr ? stage.labelAr : stage.labelEn}
                  </span>
                  <span className="text-[10px] font-semibold">
                    {isConfirmed
                      ? t('watchDay.statusDone')
                      : isUncertain
                        ? t('watchDay.statusUnsure')
                        : isCurrent
                          ? t('watchDay.statusCurrent')
                          : ''}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              data-testid="day-confirm-completed"
              onClick={() => onConfirm('completed')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-emerald-700 px-2 py-2 text-xs font-bold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('watchDay.confirmDone')}</span>
            </button>
            <button
              type="button"
              data-testid="day-confirm-not_completed"
              onClick={() => onConfirm('not_completed')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-slate-700 px-2 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              <span>{t('watchDay.confirmNotDone')}</span>
            </button>
            <button
              type="button"
              data-testid="day-confirm-not_sure"
              onClick={() => onConfirm('not_sure')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-amber-600 px-2 py-2 text-xs font-bold text-white hover:bg-amber-700"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>{t('watchDay.confirmUnsure')}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="day-repeat-guidance"
            onClick={onRepeat}
            className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Repeat className="h-4 w-4" aria-hidden="true" />
            <span>{t('watchDay.repeat')}</span>
          </button>
        </>
      )}
    </section>
  );
}
