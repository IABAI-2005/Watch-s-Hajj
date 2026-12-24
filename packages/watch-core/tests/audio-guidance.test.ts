import { describe, expect, it } from 'vitest';
import { buildQuickInteractionCue, resolveOfflineAudioCue } from '../src/index.ts';
import type { QuickInteractionKey } from '../src/index.ts';

describe('Offline Arabic Audio Guidance — Gate 1 Category Guard (Seam 1)', () => {
  it('blocks unapproved religious audio under Gate 1 and allows only scholarly_approved religious audio', () => {
    const unapproved = {
      key: 'religious.sample.unapproved',
      assetCategory: 'scholarly_approved_religious' as const,
      isReligiousContent: true as const,
      approvalStatus: 'draft_synthetic' as const
    };

    const blockedInPilgrimage = resolveOfflineAudioCue(unapproved, 'pilgrimage_guidance');
    expect(blockedInPilgrimage).toEqual({
      playable: false,
      assetCategory: 'scholarly_approved_religious',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: [],
      blockedReason: 'unapproved_religious_audio_gate1'
    });

    const blockedInSimulation = resolveOfflineAudioCue(unapproved, 'simulation_test');
    expect(blockedInSimulation).toEqual({
      playable: false,
      assetCategory: 'scholarly_approved_religious',
      playbackContext: 'simulation_test',
      clipKeys: [],
      blockedReason: 'unapproved_religious_audio_gate1'
    });

    const approved = {
      key: 'religious.sample.approved',
      assetCategory: 'scholarly_approved_religious' as const,
      isReligiousContent: true as const,
      approvalStatus: 'scholarly_approved' as const
    };

    const allowed = resolveOfflineAudioCue(approved, 'pilgrimage_guidance');
    expect(allowed).toEqual({
      playable: true,
      assetCategory: 'scholarly_approved_religious',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: ['religious.sample.approved'],
      uiLabelBadge: 'scholarly_approved'
    });
  });

  it('allows neutral_ui_tone and neutral_ui_prompt in both contexts without scholarly approval', () => {
    const tone = {
      key: 'ui.tone.confirm',
      assetCategory: 'neutral_ui_tone' as const,
      isReligiousContent: false as const
    };
    const prompt = {
      key: 'ui.prompt.where_am_i',
      assetCategory: 'neutral_ui_prompt' as const,
      isReligiousContent: false as const
    };

    expect(resolveOfflineAudioCue(tone, 'simulation_test')).toEqual({
      playable: true,
      assetCategory: 'neutral_ui_tone',
      playbackContext: 'simulation_test',
      clipKeys: ['ui.tone.confirm'],
      uiLabelBadge: 'neutral_ui'
    });
    expect(resolveOfflineAudioCue(tone, 'pilgrimage_guidance')).toEqual({
      playable: true,
      assetCategory: 'neutral_ui_tone',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: ['ui.tone.confirm'],
      uiLabelBadge: 'neutral_ui'
    });
    expect(resolveOfflineAudioCue(prompt, 'simulation_test')).toEqual({
      playable: true,
      assetCategory: 'neutral_ui_prompt',
      playbackContext: 'simulation_test',
      clipKeys: ['ui.prompt.where_am_i'],
      uiLabelBadge: 'neutral_ui'
    });
    expect(resolveOfflineAudioCue(prompt, 'pilgrimage_guidance')).toEqual({
      playable: true,
      assetCategory: 'neutral_ui_prompt',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: ['ui.prompt.where_am_i'],
      uiLabelBadge: 'neutral_ui'
    });
  });

  it('allows synthetic_test_placeholder only in simulation_test and blocks it in pilgrimage_guidance', () => {
    const placeholder = {
      key: 'placeholder.umrah.ihram',
      assetCategory: 'synthetic_test_placeholder' as const,
      isReligiousContent: false as const,
      label: 'draft_synthetic_fixture' as const
    };

    expect(resolveOfflineAudioCue(placeholder, 'simulation_test')).toEqual({
      playable: true,
      assetCategory: 'synthetic_test_placeholder',
      playbackContext: 'simulation_test',
      clipKeys: ['placeholder.umrah.ihram'],
      uiLabelBadge: 'synthetic_test_fixture'
    });
    expect(resolveOfflineAudioCue(placeholder, 'pilgrimage_guidance')).toEqual({
      playable: false,
      assetCategory: 'synthetic_test_placeholder',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: [],
      blockedReason: 'synthetic_placeholder_not_pilgrimage_guidance'
    });
  });

  it('resolves all six quick contextual interactions as non-religious offline neutral_ui_prompt cues', () => {
    const keys: QuickInteractionKey[] = [
      'where_am_i',
      'next_step',
      'repeat_instructions',
      'completed_step',
      'not_sure',
      'need_help'
    ];

    for (const key of keys) {
      const plan = buildQuickInteractionCue(key, 'pilgrimage_guidance');
      expect(plan).toEqual({
        playable: true,
        assetCategory: 'neutral_ui_prompt',
        playbackContext: 'pilgrimage_guidance',
        clipKeys: [`ui.prompt.${key}`],
        uiLabelBadge: 'neutral_ui'
      });
      for (const clip of plan.clipKeys) {
        expect(clip).not.toMatch(/^(https?:)?\/\//i);
      }
    }
  });

  it('composes validated discrete number/distance fragments only on playable cues and ignores invalid boundaries', () => {
    const prompt = {
      key: 'ui.prompt.next_step',
      assetCategory: 'neutral_ui_prompt' as const,
      isReligiousContent: false as const
    };

    expect(resolveOfflineAudioCue(prompt, 'pilgrimage_guidance', { distanceMeters: 150, count: 7 })).toEqual({
      playable: true,
      assetCategory: 'neutral_ui_prompt',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: ['ui.prompt.next_step', 'num.150', 'unit.meters', 'num.7'],
      uiLabelBadge: 'neutral_ui'
    });

    // Zero and rounding boundaries
    expect(resolveOfflineAudioCue(prompt, 'pilgrimage_guidance', { distanceMeters: 12.6, count: 0 }).clipKeys).toEqual([
      'ui.prompt.next_step',
      'num.13',
      'unit.meters',
      'num.0'
    ]);

    // Invalid / out-of-range values are safely ignored
    expect(
      resolveOfflineAudioCue(prompt, 'pilgrimage_guidance', { distanceMeters: -10, count: Number.NaN }).clipKeys
    ).toEqual(['ui.prompt.next_step']);
    expect(
      resolveOfflineAudioCue(prompt, 'pilgrimage_guidance', { distanceMeters: Number.POSITIVE_INFINITY, count: 1000 })
        .clipKeys
    ).toEqual(['ui.prompt.next_step']);
    expect(
      resolveOfflineAudioCue(prompt, 'pilgrimage_guidance', { distanceMeters: 50_001 }).clipKeys
    ).toEqual(['ui.prompt.next_step']);

    // Blocked cues MUST keep clipKeys empty even when dynamicValues are supplied
    const unapprovedReligious = {
      key: 'religious.sample.unapproved',
      assetCategory: 'scholarly_approved_religious' as const,
      isReligiousContent: true as const,
      approvalStatus: 'draft_synthetic' as const
    };
    expect(
      resolveOfflineAudioCue(unapprovedReligious, 'pilgrimage_guidance', { distanceMeters: 25, count: 3 })
    ).toEqual({
      playable: false,
      assetCategory: 'scholarly_approved_religious',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: [],
      blockedReason: 'unapproved_religious_audio_gate1'
    });

    const placeholder = {
      key: 'placeholder.umrah.ihram',
      assetCategory: 'synthetic_test_placeholder' as const,
      isReligiousContent: false as const,
      label: 'draft_synthetic_fixture' as const
    };
    expect(
      resolveOfflineAudioCue(placeholder, 'pilgrimage_guidance', { distanceMeters: 25 })
    ).toEqual({
      playable: false,
      assetCategory: 'synthetic_test_placeholder',
      playbackContext: 'pilgrimage_guidance',
      clipKeys: [],
      blockedReason: 'synthetic_placeholder_not_pilgrimage_guidance'
    });
  });
});
