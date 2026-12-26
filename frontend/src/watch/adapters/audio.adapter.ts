/**
 * Feature 003 Phase 2 (T2.2, T2.7) — Hardware-Neutral Offline Arabic Audio Adapter.
 * - Pre-recorded clips under `/audio/*.mp3` labelled unapproved prototype (`draft_synthetic`, D-044/D-047).
 * - Web Speech API used ONLY for variable numbers when an Arabic voice (`ar*`) exists.
 * - Honestly lists missing scripts and never pretends a missing clip played.
 */

import { withBase } from '../../basePath.ts';

export interface AudioClipScript {
  cueKey: string;
  filePath: string;
  approvalStatus: 'draft_synthetic';
  textAr: string;
  textEn: string;
}

export interface ClipPlayResult {
  played: boolean;
  cueKey: string;
  missingScript: AudioClipScript | null;
  fallbackTextAr: string;
  fallbackTextEn: string;
  approvalStatus: 'draft_synthetic';
}

export interface AudioAdapter {
  isUnlocked(): boolean;
  unlockOnUserGesture(): boolean;
  isArabicVoiceAvailable(): boolean;
  listMissingScripts(): AudioClipScript[];
  playClip(cueKey: string): Promise<ClipPlayResult>;
  playNeutralTone(kind?: 'sos' | 'alert' | 'confirm'): void;
  speakNumber(value: number, locale?: 'ar' | 'en'): boolean;
  markAvailableClips(keys: string[]): void;
}

/** Canonical prototype clip manifest — unapproved draft scripts (D-047, Gate 1 OPEN). */
export const PROTOTYPE_AUDIO_SCRIPTS: readonly AudioClipScript[] = [
  {
    cueKey: 'stage_change',
    filePath: '/audio/stage_change.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'إرشاد تجريبي غير معتمد: انتقلت إلى مرحلة جديدة. اتبع تعليمات مرشدك.',
    textEn: 'Unapproved prototype script: Stage updated. Follow your guide.'
  },
  {
    cueKey: 'off_route',
    filePath: '/audio/off_route.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'تنبيه: أنت خارج المسار المعتمد. اتجه حسب السهم أو اطلب المساعدة.',
    textEn: 'Warning: You appear off the approved route. Follow the arrow or ask for help.'
  },
  {
    cueKey: 'where_am_i',
    filePath: '/audio/where_am_i.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'هذا ملخص موقعك والمرحلة الحالية المسجّلة على الساعة.',
    textEn: 'Here is your current position and recorded stage summary.'
  },
  {
    cueKey: 'next_step',
    filePath: '/audio/next_step.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'الخطوة التالية تُعرض على الشاشة. لا تُسجَّل أي خطوة إلا بتأكيدك.',
    textEn: 'The next step is shown on screen. No step is completed without your confirmation.'
  },
  {
    cueKey: 'repeat_instructions',
    filePath: '/audio/repeat_instructions.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'إعادة الإرشادات الحالية المعروضة على الساعة.',
    textEn: 'Repeating the current guidance shown on the watch.'
  },
  {
    cueKey: 'pilgrim_lost',
    filePath: '/audio/pilgrim_lost.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'أنا تائه.',
    textEn: 'I am lost.'
  },
  {
    cueKey: 'pilgrim_exhausted',
    filePath: '/audio/pilgrim_exhausted.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'تعبت.',
    textEn: 'I am exhausted.'
  },
  {
    cueKey: 'pilgrim_need_help',
    filePath: '/audio/pilgrim_need_help.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'أحتاج مساعدة.',
    textEn: 'I need help.'
  },
  {
    cueKey: 'pilgrim_finished',
    filePath: '/audio/pilgrim_finished.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'انتهيت.',
    textEn: 'I am finished.'
  },
  {
    cueKey: 'missing_day_script',
    filePath: '/audio/missing_day_script.mp3',
    approvalStatus: 'draft_synthetic',
    textAr: 'نص إرشاد اليوم غير متوفر في هذه الحزمة. راجع مرشدك.',
    textEn: 'The script for this day is missing from this package. Ask your guide.'
  }
] as const;

export function findArabicVoice(
  synth: Pick<SpeechSynthesis, 'getVoices'> | null | undefined
): SpeechSynthesisVoice | null {
  if (!synth || typeof synth.getVoices !== 'function') return null;
  try {
    const voices = synth.getVoices();
    return voices.find((v) => /^ar\b/i.test(v.lang)) ?? null;
  } catch {
    return null;
  }
}

export function createBrowserAudioAdapter(options?: {
  availableClipKeys?: string[];
  scripts?: readonly AudioClipScript[];
}): AudioAdapter {
  const scripts = options?.scripts ?? PROTOTYPE_AUDIO_SCRIPTS;
  const availableKeys = new Set<string>(options?.availableClipKeys ?? []);
  let unlocked = false;

  const getSynth = (): SpeechSynthesis | null => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    return window.speechSynthesis;
  };

  const playNeutralTone = (kind: 'sos' | 'alert' | 'confirm' = 'confirm') => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        if (kind === 'sos') navigator.vibrate([250, 120, 250, 120, 400]);
        else if (kind === 'alert') navigator.vibrate([160, 80, 160]);
        else navigator.vibrate(70);
      }
    } catch {
      // Vibration best-effort
    }
    try {
      if (typeof window === 'undefined') return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = kind === 'sos' ? 880 : kind === 'alert' ? 520 : 660;
      gain.gain.value = kind === 'sos' ? 0.08 : 0.04;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (kind === 'sos' ? 0.35 : 0.14));
      osc.onended = () => {
        void ctx.close().catch(() => undefined);
      };
    } catch {
      // Audio playback best-effort
    }
  };

  return {
    isUnlocked() {
      return unlocked;
    },
    unlockOnUserGesture() {
      unlocked = true;
      playNeutralTone('confirm');
      return true;
    },
    isArabicVoiceAvailable() {
      return findArabicVoice(getSynth()) !== null;
    },
    listMissingScripts() {
      return scripts.filter((s) => !availableKeys.has(s.cueKey));
    },
    markAvailableClips(keys: string[]) {
      availableKeys.clear();
      for (const k of keys) availableKeys.add(k);
    },
    async playClip(cueKey: string): Promise<ClipPlayResult> {
      const script = scripts.find((s) => s.cueKey === cueKey) ?? {
        cueKey,
        filePath: `/audio/${cueKey}.mp3`,
        approvalStatus: 'draft_synthetic' as const,
        textAr: cueKey,
        textEn: cueKey
      };

      // Honest reporting: if the pre-recorded file is not installed/cached, NEVER pretend it played.
      if (!availableKeys.has(cueKey)) {
        if (unlocked && (cueKey === 'off_route' || cueKey === 'pilgrim_lost' || cueKey === 'pilgrim_need_help')) {
          playNeutralTone('alert');
        }
        return {
          played: false,
          cueKey,
          missingScript: script,
          fallbackTextAr: script.textAr,
          fallbackTextEn: script.textEn,
          approvalStatus: 'draft_synthetic'
        };
      }

      try {
        if (typeof Audio === 'undefined') {
          return {
            played: false,
            cueKey,
            missingScript: script,
            fallbackTextAr: script.textAr,
            fallbackTextEn: script.textEn,
            approvalStatus: 'draft_synthetic'
          };
        }
        const audio = new Audio(withBase(script.filePath));
        await audio.play();
        return {
          played: true,
          cueKey,
          missingScript: null,
          fallbackTextAr: script.textAr,
          fallbackTextEn: script.textEn,
          approvalStatus: 'draft_synthetic'
        };
      } catch {
        return {
          played: false,
          cueKey,
          missingScript: script,
          fallbackTextAr: script.textAr,
          fallbackTextEn: script.textEn,
          approvalStatus: 'draft_synthetic'
        };
      }
    },
    playNeutralTone,
    speakNumber(value: number, locale: 'ar' | 'en' = 'ar'): boolean {
      const synth = getSynth();
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
      if (!Number.isFinite(value)) return false;

      // D-047: Web Speech is used strictly for variable numbers, and in Arabic only when an Arabic voice exists.
      if (locale === 'ar') {
        const arVoice = findArabicVoice(synth);
        if (!arVoice) return false;
        const utter = new SpeechSynthesisUtterance(String(Math.round(value)));
        utter.voice = arVoice;
        utter.lang = arVoice.lang || 'ar-SA';
        synth.speak(utter);
        return true;
      }

      const utter = new SpeechSynthesisUtterance(String(Math.round(value)));
      utter.lang = 'en-US';
      synth.speak(utter);
      return true;
    }
  };
}
