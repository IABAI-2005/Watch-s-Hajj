import { describe, expect, it } from 'vitest';
import { createBrowserAudioAdapter, PROTOTYPE_AUDIO_SCRIPTS } from '../src/watch/adapters/audio.adapter.ts';
import { createBrowserBatteryAdapter } from '../src/watch/adapters/battery.adapter.ts';
import { getEffectiveLocalSamplingMs } from '../src/watch/outbox-sync.ts';

describe('Feature 003 Phase 2 T2.2 — Hardware-Neutral Adapters & Low-Battery Policy', () => {
  it('lists missing pre-recorded Arabic scripts honestly and never pretends a missing clip played', async () => {
    const audio = createBrowserAudioAdapter({ availableClipKeys: [] });
    const missing = audio.listMissingScripts();
    expect(missing.length).toBe(PROTOTYPE_AUDIO_SCRIPTS.length);
    expect(missing.every((s) => s.approvalStatus === 'draft_synthetic')).toBe(true);

    const res = await audio.playClip('off_route');
    expect(res.played).toBe(false);
    expect(res.missingScript?.cueKey).toBe('off_route');
    expect(res.fallbackTextAr.length).toBeGreaterThan(0);
    expect(res.approvalStatus).toBe('draft_synthetic');
  });

  it('does not speak Arabic numbers when no Arabic speech voice is available', () => {
    const audio = createBrowserAudioAdapter();
    expect(audio.isArabicVoiceAvailable()).toBe(false);
    expect(audio.speakNumber(35, 'ar')).toBe(false);
  });

  it('reports battery as unknown when unsupported rather than fabricating a percentage', async () => {
    const battery = createBrowserBatteryAdapter();
    const reading = await battery.read();
    expect(reading.supported).toBe(false);
    expect(reading.pct).toBeNull();
  });

  it.each([
    { batteryPct: null, sosActive: false, expectedMs: 10_000 },
    { batteryPct: 85, sosActive: false, expectedMs: 10_000 },
    { batteryPct: 21, sosActive: false, expectedMs: 10_000 },
    { batteryPct: 20, sosActive: false, expectedMs: 60_000 },
    { batteryPct: 12, sosActive: false, expectedMs: 60_000 },
    { batteryPct: 12, sosActive: true, expectedMs: 10_000 }
  ])(
    'getEffectiveLocalSamplingMs($batteryPct, sos=$sosActive) -> $expectedMs',
    ({ batteryPct, sosActive, expectedMs }) => {
      expect(getEffectiveLocalSamplingMs(batteryPct, sosActive)).toBe(expectedMs);
    }
  );
});
