import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BatteryCharging,
  ClipboardList,
  Compass,
  HelpCircle,
  Map as MapIcon,
  Radio,
  ShieldAlert,
  Volume2
} from 'lucide-react';
import type { DecisionEngineOutput, DutyCycleMode } from '@spw/watch-core';

interface WatchFacePilgrimPlan {
  room: string | null;
  camp: string | null;
  tent: string | null;
  assemblyPoint: { nameAr?: string; nameEn?: string; labelAr?: string; labelEn?: string } | null;
}

interface WatchFaceProps {
  watchId: string;
  isAr: boolean;
  nowTickMs: number;
  stageLabel: string | null;
  isDraftStage: boolean;
  decision: DecisionEngineOutput;
  batteryPct: number | null;
  batterySupported: boolean;
  batteryCharging: boolean;
  lowBatteryBannerVisible: boolean;
  onDismissLowBattery: () => void;
  dutyCycleMode: DutyCycleMode;
  onToggleStandby: () => void;
  pilgrimPlan: WatchFacePilgrimPlan | null;
  verifiedPackage: { id: string; version: number; checksumSha256: string } | null;
  online: boolean;
  latestAgeSec: number | null;
  fixIsStale: boolean;
  positionSimulated: boolean;
  positionCoords: { lat: number; lon: number; accuracy: number } | null;
  pendingCount: number;
  lastReportSummary: string | null;
  reportNote: string | null;
  sosAlarmActive: boolean;
  sosStatus: 'idle' | 'sending' | 'sent' | 'queued' | 'error';
  sosMessage: string | null;
  holdProgress: number;
  tapOrientationOpen: boolean;
  onTapFace: () => void;
  onStartSosHold: () => void;
  onCancelSosHold: () => void;
  onOpenDayView: () => void;
  onOpenHelp: () => void;
  onToggleMap: () => void;
  onOpenAudio: () => void;
  mapOpen: boolean;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function WatchFace({
  watchId,
  isAr,
  nowTickMs,
  stageLabel,
  isDraftStage,
  decision,
  batteryPct,
  batterySupported,
  batteryCharging,
  lowBatteryBannerVisible,
  onDismissLowBattery,
  dutyCycleMode,
  onToggleStandby,
  pilgrimPlan,
  verifiedPackage,
  online,
  latestAgeSec,
  fixIsStale,
  positionSimulated,
  positionCoords,
  pendingCount,
  lastReportSummary,
  reportNote,
  sosAlarmActive,
  sosStatus,
  sosMessage,
  holdProgress,
  tapOrientationOpen,
  onTapFace,
  onStartSosHold,
  onCancelSosHold,
  onOpenDayView,
  onOpenHelp,
  onToggleMap,
  onOpenAudio,
  mapOpen
}: WatchFaceProps) {
  const { t } = useTranslation();
  const timeText = new Date(nowTickMs).toLocaleTimeString(isAr ? 'ar-SA' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  const batteryKnown = batterySupported && batteryPct !== null;
  const warningText = isAr ? decision.warningAr : decision.warningEn;
  const instructionText = isAr ? decision.instructionAr : decision.instructionEn;
  const directionLabel = isAr ? decision.directionLabelAr : decision.directionLabelEn;

  return (
    <div className="mx-auto flex w-full max-w-[360px] flex-col items-center gap-3" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Circular watch bezel framing an inscribed square safe area */}
      <div
        data-testid="watch-face-bezel"
        className="relative flex aspect-square w-full items-center justify-center rounded-full border-[10px] border-slate-900 bg-slate-950 p-[13%] shadow-2xl"
      >
        <div className="flex h-full w-full flex-col justify-between rounded-2xl bg-slate-900/95 p-3 text-slate-50 ring-1 ring-slate-700/80">
          {/* Top bar: time, watch ID, battery, gateway */}
          <div className="flex items-center justify-between gap-1 text-[10px]">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-sm font-bold text-white" data-testid="watch-clock-time">
                {timeText}
              </span>
              <span className="font-mono text-[9px] text-slate-400" data-testid="pilgrim-watch-id">
                {watchId}
              </span>
            </div>
            <div className="flex items-center gap-1.5" data-testid="pilgrim-battery-status">
              <BatteryCharging className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              <span className="font-semibold text-slate-100">
                {batteryKnown
                  ? `${batteryPct}%${batteryCharging ? '⚡' : ''}`
                  : t('watchFace.batteryUnknownShort')}
              </span>
            </div>
          </div>

          {/* Gateway & simulation indicators */}
          <div className="flex flex-wrap items-center justify-between gap-1 text-[9px]">
            <span
              data-testid="gateway-status"
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-semibold ${
                online ? 'bg-emerald-900/80 text-emerald-200' : 'bg-amber-900/90 text-amber-200'
              }`}
            >
              <Radio className="h-2.5 w-2.5" aria-hidden="true" />
              {online ? t('pilgrim.online') : t('pilgrim.offline')}
            </span>
            {positionSimulated && (
              <span
                data-testid="watch-simulated-badge"
                className="rounded-full bg-sky-900/90 px-1.5 py-0.5 font-semibold text-sky-200"
              >
                {t('watchFace.simulatedTrack')}
              </span>
            )}
          </div>

          {/* Tap-the-face central area: stage, next action, countdown, direction arrow */}
          <button
            type="button"
            data-testid="watch-face-tap"
            onClick={onTapFace}
            className="flex flex-1 flex-col items-center justify-center rounded-xl bg-slate-800/70 px-2 py-1.5 text-center transition hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            {isDraftStage && (
              <span className="mb-0.5 rounded-full border border-amber-400/50 bg-amber-900/70 px-1.5 py-0.2 text-[8px] font-semibold text-amber-200">
                {t('ritual.badge.draft_synthetic')}
              </span>
            )}
            <div className="line-clamp-2 text-base font-bold leading-snug text-white" data-testid="pilgrim-current-stage">
              {stageLabel ?? t('pilgrim.noStage')}
            </div>
            <div className="mt-1 line-clamp-2 text-[11px] leading-tight text-emerald-200" data-testid="watch-next-instruction">
              {instructionText}
            </div>

            {decision.countdownSeconds !== null && (
              <div
                data-testid="watch-countdown"
                className="mt-1 rounded-full bg-emerald-950 px-2 py-0.5 font-mono text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/40"
              >
                {formatCountdown(decision.countdownSeconds)}
              </div>
            )}

            {decision.navigationMode === 'straight_line_direction' && directionLabel && (
              <div
                data-testid="watch-direction-mode"
                className="mt-1 flex items-center gap-1 rounded-lg bg-sky-950/90 px-2 py-0.5 text-[10px] font-semibold text-sky-200 ring-1 ring-sky-500/40"
              >
                <Compass
                  className="h-3.5 w-3.5 shrink-0"
                  style={{
                    transform: decision.directionBearingDeg !== null ? `rotate(${decision.directionBearingDeg}deg)` : undefined
                  }}
                  aria-hidden="true"
                />
                <span>{directionLabel}</span>
              </div>
            )}

            <span className="mt-1 text-[8px] text-slate-400">{t('watchFace.tapHint')}</span>
          </button>

          {/* Bottom freshness line inside bezel */}
          <div className="flex flex-col items-center gap-0.5 text-center text-[9px] text-slate-300">
            <div data-testid="last-update-ago" className={fixIsStale ? 'text-amber-300' : 'text-emerald-300'}>
              {latestAgeSec !== null
                ? t('pilgrim.lastUpdateAgo', { seconds: latestAgeSec })
                : t('pilgrim.lastUpdateNone')}
            </div>
            {positionCoords && !fixIsStale && (
              <div className="font-mono text-[8px] text-slate-400" dir="ltr">
                {positionCoords.lat.toFixed(4)}, {positionCoords.lon.toFixed(4)} · ±{Math.round(positionCoords.accuracy)}m
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tap-face orientation answer ("Where am I?" & "What is next?") */}
      {tapOrientationOpen && (
        <div
          data-testid="watch-tap-orientation"
          className="w-full rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950 space-y-1"
        >
          <div className="font-bold">{t('watchFace.whereAmI')}</div>
          <p>
            {stageLabel ?? t('pilgrim.noStage')}
            {fixIsStale ? ` — ${t('pilgrim.positionStale')}` : ''}
          </p>
          {pilgrimPlan?.assemblyPoint && (
            <div data-testid="watch-plan-assembly" className="text-[11px]">
              <strong>{t('watchFace.assemblyLabel')}:</strong>{' '}
              {isAr
                ? (pilgrimPlan.assemblyPoint.nameAr ?? pilgrimPlan.assemblyPoint.labelAr)
                : (pilgrimPlan.assemblyPoint.nameEn ?? pilgrimPlan.assemblyPoint.labelEn)}
            </div>
          )}
          {(pilgrimPlan?.room || pilgrimPlan?.camp || pilgrimPlan?.tent) && (
            <div data-testid="watch-plan-lodging" className="flex flex-wrap gap-2 text-[11px]">
              {pilgrimPlan.room && (
                <span><strong>{t('watchFace.roomLabel')}:</strong> {pilgrimPlan.room}</span>
              )}
              {pilgrimPlan.camp && (
                <span><strong>{t('watchFace.campLabel')}:</strong> {pilgrimPlan.camp}</span>
              )}
              {pilgrimPlan.tent && (
                <span><strong>{t('watchFace.tentLabel')}:</strong> {pilgrimPlan.tent}</span>
              )}
            </div>
          )}
          {verifiedPackage && (
            <div data-testid="watch-verified-package" className="font-mono text-[10px] text-emerald-900">
              {t('watchFace.packageVerifiedLabel', {
                version: verifiedPackage.version,
                shaPrefix: verifiedPackage.checksumSha256.slice(0, 10)
              })}
            </div>
          )}
          <div className="pt-1 font-bold">{t('watchFace.whatNext')}</div>
          <p>{instructionText}</p>
        </div>
      )}

      {/* R31: Persistent dismissible one-time low-battery warning (<= 20%) */}
      {lowBatteryBannerVisible && (
        <div
          role="alert"
          data-testid="watch-low-battery-warning"
          className="flex w-full items-start justify-between gap-2 rounded-xl border border-amber-500 bg-amber-100 p-3 text-xs font-semibold text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
            <span>{t('watchFace.lowBatteryBanner')}</span>
          </div>
          <button
            type="button"
            data-testid="watch-low-battery-dismiss"
            onClick={onDismissLowBattery}
            className="shrink-0 rounded border border-amber-700 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-900"
          >
            {t('watchFace.dismissWarning')}
          </button>
        </div>
      )}

      {/* Active Decision Engine warning (off-route, poor accuracy, missing script, stale) */}
      {decision.warningKind !== 'none' && decision.warningKind !== 'low_battery' && warningText && (
        <div
          role="alert"
          data-testid="watch-decision-warning"
          data-warning-kind={decision.warningKind}
          className="flex w-full items-start gap-2 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs font-semibold text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>{warningText}</span>
        </div>
      )}

      {/* Visible SOS alarm banner (no pilgrim cancel once triggered) */}
      {sosAlarmActive && (
        <div
          role="alert"
          data-testid="pilgrim-sos-alarm"
          className="w-full rounded-xl border-2 border-red-700 bg-red-600 p-3 text-white shadow-md space-y-1"
        >
          <div className="flex items-center gap-2 text-sm font-bold">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            <span>{t('pilgrim.sosAlarmTitle')}</span>
          </div>
          <p className="text-xs font-medium">
            {sosStatus === 'sent' ? t('pilgrim.delivered') : t('pilgrim.sosSavedSeekStaff')}
          </p>
          <p className="text-[11px] opacity-90">{t('pilgrim.sosNoCancelNote')}</p>
        </div>
      )}

      {/* Outbox / ack summary & R15 duty-cycle toggle */}
      <div
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 space-y-1"
        data-testid="pilgrim-report-status"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-slate-500" data-testid="watch-duty-cycle-badge">
            {t('watchFace.dutyCycleLabel', {
              mode: dutyCycleMode === 'sos' ? '30s (SOS)' : dutyCycleMode === 'standby' ? '60m (standby)' : '5m (normal)'
            })}
          </span>
          <button
            type="button"
            data-testid="watch-standby-toggle"
            disabled={sosAlarmActive}
            onClick={onToggleStandby}
            className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            {dutyCycleMode === 'standby' ? t('watchFace.standbyToggleOff') : t('watchFace.standbyToggleOn')}
          </button>
        </div>
        {pendingCount > 0 && (
          <div className="font-semibold text-amber-800" data-testid="pilgrim-pending-count">
            {t('pilgrim.queuedCount', { count: pendingCount })}
          </div>
        )}
        <div>{lastReportSummary ?? t('pilgrim.noReportYet')}</div>
        {reportNote && <div className="text-amber-800">{reportNote}</div>}
      </div>

      {/* Large watch action buttons */}
      <div className="grid w-full grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="watch-tab-day"
          onClick={onOpenDayView}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 shadow-sm hover:bg-slate-50"
        >
          <ClipboardList className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <span>{t('watchFace.dayView')}</span>
        </button>
        <button
          type="button"
          data-testid="watch-help-button"
          onClick={onOpenHelp}
          className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-amber-700"
        >
          <HelpCircle className="h-4 w-4" aria-hidden="true" />
          <span>{t('watchFace.helpButton')}</span>
        </button>
        <button
          type="button"
          data-testid="watch-map-toggle"
          onClick={onToggleMap}
          className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold shadow-sm ${
            mapOpen
              ? 'border-emerald-700 bg-emerald-700 text-white'
              : 'border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
          }`}
        >
          <MapIcon className="h-4 w-4" aria-hidden="true" />
          <span>{mapOpen ? t('watchFace.hideMap') : t('watchFace.openMap')}</span>
        </button>
        <button
          type="button"
          data-testid="watch-audio-toggle"
          onClick={onOpenAudio}
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 shadow-sm hover:bg-slate-50"
        >
          <Volume2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          <span>{t('watchFace.audioButton')}</span>
        </button>
      </div>

      {/* Hardened 3-second SOS hold — no confirmation, no pilgrim cancel */}
      <button
        type="button"
        data-testid="pilgrim-sos-button"
        disabled={sosStatus === 'sending'}
        aria-pressed={holdProgress > 0}
        onPointerDown={(event) => {
          event.preventDefault();
          try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch {
            // pointer capture is best-effort
          }
          onStartSosHold();
        }}
        onPointerUp={onCancelSosHold}
        onPointerCancel={onCancelSosHold}
        onPointerLeave={onCancelSosHold}
        onLostPointerCapture={onCancelSosHold}
        onKeyDown={(event) => {
          if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
            event.preventDefault();
            onStartSosHold();
          }
        }}
        onKeyUp={(event) => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            onCancelSosHold();
          }
        }}
        onBlur={onCancelSosHold}
        onContextMenu={(event) => event.preventDefault()}
        className="relative w-full touch-none select-none overflow-hidden rounded-2xl bg-red-700 px-4 py-4 text-base font-bold text-white shadow-md disabled:opacity-60"
        style={{ touchAction: 'none' }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 start-0 bg-red-900/60"
          style={{ width: `${Math.round(holdProgress * 100)}%` }}
        />
        <span className="relative flex items-center justify-center gap-2">
          <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          <span>{sosStatus === 'sending' ? t('pilgrim.sosSending') : t('pilgrim.sosButton')}</span>
        </span>
      </button>

      {sosMessage && (
        <div
          role={sosStatus === 'sent' || sosStatus === 'queued' ? 'status' : 'alert'}
          data-testid="pilgrim-sos-message"
          className={`w-full rounded-lg px-3 py-2 text-xs font-medium ${
            sosStatus === 'sent'
              ? 'bg-emerald-100 text-emerald-900'
              : sosStatus === 'error'
                ? 'bg-red-100 text-red-900'
                : 'bg-amber-100 text-amber-950'
          }`}
        >
          {sosMessage}
        </div>
      )}
    </div>
  );
}
