import { useTranslation } from 'react-i18next';
import { AlertTriangle, Volume2, VolumeX } from 'lucide-react';
import type { AudioClipScript } from '../../watch/adapters/audio.adapter.ts';

interface WatchAudioPanelProps {
  isAr: boolean;
  unlocked: boolean;
  arabicVoiceAvailable: boolean;
  wakeLockActive: boolean;
  missingScripts: AudioClipScript[];
  lastCueText: string | null;
  hiddenGapSeconds: number | null;
  onUnlock: () => void;
  onClose: () => void;
}

export function WatchAudioPanel({
  isAr,
  unlocked,
  arabicVoiceAvailable,
  wakeLockActive,
  missingScripts,
  lastCueText,
  hiddenGapSeconds,
  onUnlock,
  onClose
}: WatchAudioPanelProps) {
  const { t } = useTranslation();

  return (
    <section
      data-testid="watch-audio-panel"
      dir={isAr ? 'rtl' : 'ltr'}
      className="mx-auto w-full max-w-[360px] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-md"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
          {unlocked ? (
            <Volume2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
          ) : (
            <VolumeX className="h-4 w-4 text-amber-700" aria-hidden="true" />
          )}
          <span>{t('watchAudio.title')}</span>
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700"
        >
          {t('watchFace.backToWatch')}
        </button>
      </div>

      <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-950">
        {t('watchAudio.unapprovedNotice')}
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="watch-audio-unlock"
          onClick={onUnlock}
          className="rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800"
        >
          {unlocked ? t('watchAudio.unlocked') : t('watchAudio.unlockTap')}
        </button>
        <span
          data-testid="watch-wakelock-status"
          className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-700"
        >
          {wakeLockActive ? t('watchAudio.wakeLockOn') : t('watchAudio.wakeLockOff')}
        </span>
      </div>

      <div className="text-[11px] text-slate-600">
        {arabicVoiceAvailable ? t('watchAudio.arabicVoiceReady') : t('watchAudio.arabicVoiceMissing')}
      </div>

      {hiddenGapSeconds !== null && (
        <div
          role="alert"
          data-testid="hidden-page-gap"
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-950"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <span>{t('watchAudio.hiddenGapDisclosure', { seconds: hiddenGapSeconds })}</span>
        </div>
      )}

      {lastCueText && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-800">
          <div className="mb-1 text-[10px] font-semibold text-slate-500">{t('watchAudio.textFallbackLabel')}</div>
          {lastCueText}
        </div>
      )}

      <div className="space-y-1.5" data-testid="missing-audio-scripts">
        <div className="text-xs font-bold text-slate-800">
          {t('watchAudio.missingScriptsTitle', { count: missingScripts.length })}
        </div>
        {missingScripts.length === 0 ? (
          <p className="text-xs text-emerald-700">{t('watchAudio.allScriptsPresent')}</p>
        ) : (
          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-700">
            {missingScripts.map((script) => (
              <li key={script.cueKey} className="border-b border-slate-200/70 pb-1 last:border-b-0">
                <span className="font-mono text-[10px] text-slate-500">{script.filePath}</span>
                <div>{isAr ? script.textAr : script.textEn}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
