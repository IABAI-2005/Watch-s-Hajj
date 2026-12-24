import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  RotateCcw,
  ShieldAlert,
  UserCheck
} from 'lucide-react';
import type {
  ConfirmationChoice,
  LocalRitualState,
  RitualContentPackage,
  RitualStageNode
} from '@spw/watch-core';

export interface RitualGuidancePanelProps {
  ritualState: LocalRitualState;
  contentPackage: RitualContentPackage;
  allowedNextStages: RitualStageNode[];
  onConfirmStep: (stageId: string, choice: ConfirmationChoice) => void;
  onReverseLastConfirmation: () => void;
  onRequestGuideReferral: (reason: string) => void;
  onSpeakCurrentStage: () => void;
  guidanceText: string;
  reversalBlockedMessage?: string | null;
}

/**
 * Standalone accessible Ritual Guidance Panel (Feature 002 US1 / T014).
 * Displays current stage, permitted next steps, explicit scholarly verification badge
 * (`draft_synthetic` warning when unverified), explicit confirmation controls, bounded Q1
 * last-step reversal, simple Arabic conflict warning, and guide-referral trigger.
 */
export function RitualGuidancePanel({
  ritualState,
  contentPackage,
  allowedNextStages,
  onConfirmStep,
  onReverseLastConfirmation,
  onRequestGuideReferral,
  onSpeakCurrentStage,
  guidanceText,
  reversalBlockedMessage
}: RitualGuidancePanelProps): React.ReactElement {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';

  const pathway = contentPackage.pathways[ritualState.pathwayType];
  const currentStage = pathway.stages.find((s) => s.stageId === ritualState.currentStageId);
  const isDraft = ritualState.approvalStatus === 'draft_synthetic';
  const currentConfirmed = ritualState.confirmedStageIds.includes(ritualState.currentStageId);
  const isUncertain = ritualState.uncertainStageIds.includes(ritualState.currentStageId);

  return (
    <section
      aria-label={t('ritual.title')}
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4"
    >
      {/* Header & Verification Status Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {t('ritual.title')} — {t(`ritual.pathway.${ritualState.pathwayType}`)}
          </h2>
          <p className="text-xs text-slate-500">
            {ritualState.contentVersion} · {t('ritual.status.confirmedCount')}:{' '}
            {ritualState.confirmedStageIds.length}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            isDraft
              ? 'bg-amber-100 text-amber-900 border border-amber-300'
              : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
          }`}
        >
          {isDraft ? <ShieldAlert className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          {isDraft ? t('ritual.badge.draft_synthetic') : t('ritual.badge.scholarly_approved')}
        </span>
      </div>

      {/* Conflict Warning Banner (Simple Arabic explanation + guide referral, zero rulings) */}
      {ritualState.activeConflictWarning && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 space-y-1.5"
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t('ritual.conflict.title')}</span>
          </div>
          <p>
            {isAr
              ? ritualState.activeConflictWarning.explanationAr
              : ritualState.activeConflictWarning.explanationEn}
          </p>
          <p className="text-xs text-red-800">{t('ritual.conflict.noRulingNotice')}</p>
        </div>
      )}

      {/* Current Stage Card */}
      {currentStage && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-slate-500">
                {t('ritual.status.currentStage')}
              </div>
              <div className="text-lg font-bold text-slate-900">
                {isAr ? currentStage.labelAr : currentStage.labelEn}
              </div>
            </div>
            {currentConfirmed && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t('ritual.confirm.completed')}
              </span>
            )}
            {isUncertain && !currentConfirmed && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900">
                <HelpCircle className="h-3.5 w-3.5" />
                {t('ritual.status.uncertain')}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            <p className="min-w-56 flex-1 leading-relaxed">{guidanceText}</p>
            <button type="button" data-testid="ritual-speak-guidance" onClick={onSpeakCurrentStage} className="inline-flex min-h-10 items-center gap-2 rounded-md border border-amber-300 bg-white px-3 font-semibold hover:bg-amber-100">
              {isAr ? 'اسمع إرشاد الخطوة' : 'Play step guidance'}
            </button>
          </div>

          {/* Explicit Confirmation Buttons (D-045) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onConfirmStep(currentStage.stageId, 'completed')}
              className="flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-3 text-sm font-semibold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4" />
              {t('ritual.confirm.completed')}
            </button>
            <button
              type="button"
              onClick={() => onConfirmStep(currentStage.stageId, 'not_completed')}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {t('ritual.confirm.notCompleted')}
            </button>
            <button
              type="button"
              onClick={() => onConfirmStep(currentStage.stageId, 'not_sure')}
              className="flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-3 py-3 text-sm font-semibold text-white hover:bg-amber-700"
            >
              <HelpCircle className="h-4 w-4" />
              {t('ritual.confirm.notSure')}
            </button>
          </div>

          {/* Informational Elderly / Assistance Exceptions (never auto-applied) */}
          {currentStage.exceptions.length > 0 && (
            <div className="rounded-md border border-sky-200 bg-sky-50 p-2.5 text-xs text-sky-900 space-y-1">
              <div className="font-semibold">{t('ritual.exceptions.title')}</div>
              {currentStage.exceptions.map((exc) => (
                <p key={exc.exceptionId}>{isAr ? exc.noteAr : exc.noteEn}</p>
              ))}
              <p className="font-medium text-sky-800">{t('ritual.exceptions.neverAutoApplied')}</p>
            </div>
          )}
        </div>
      )}

      {/* Permitted Next Stages */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-600">{t('ritual.status.allowedNext')}</div>
        {allowedNextStages.length === 0 ? (
          <p className="text-xs text-slate-500">{t('ritual.status.noNextStages')}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {allowedNextStages.map((next) => (
              <button
                key={next.stageId}
                type="button"
                disabled={!currentConfirmed}
                onClick={() => onConfirmStep(next.stageId, 'not_completed')}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isAr ? next.labelAr : next.labelEn}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bounded Reversal (Q1) & Guide Referral */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={onReverseLastConfirmation}
          disabled={ritualState.confirmedStageIds.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          title={t('ritual.confirm.reverseHint')}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t('ritual.confirm.reverseLast')}
        </button>

        <button
          type="button"
          onClick={() => onRequestGuideReferral(currentStage?.stageId ?? 'general')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
        >
          <UserCheck className="h-3.5 w-3.5" />
          {t('ritual.guideReferral.button')}
        </button>
      </div>

      {reversalBlockedMessage && (
        <p className="text-xs font-medium text-amber-800">{reversalBlockedMessage}</p>
      )}
    </section>
  );
}
