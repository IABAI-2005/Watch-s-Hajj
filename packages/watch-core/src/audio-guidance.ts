/**
 * Feature 002 — Offline Arabic Audio Guidance (Vertical Slices 1–3; T017).
 * Canonical reference: specs/002-ai-ritual-companion/contracts/watch-core-protocol.md §4.
 */

import type {
  AudioAssetDescriptor,
  AudioCuePlan,
  AudioPlaybackContext,
  QuickInteractionKey
} from './ritual-types.ts';

export interface DynamicAudioValues {
  distanceMeters?: number;
  count?: number;
}

const MAX_DISTANCE_METERS = 50_000;
const MAX_COUNT = 999;

const QUICK_INTERACTION_KEYS = new Set<QuickInteractionKey>([
  'where_am_i',
  'next_step',
  'repeat_instructions',
  'completed_step',
  'not_sure',
  'need_help'
]);

function buildDynamicFragments(dynamicValues?: DynamicAudioValues): string[] {
  if (!dynamicValues) return [];
  const fragments: string[] = [];

  if (
    typeof dynamicValues.distanceMeters === 'number' &&
    Number.isFinite(dynamicValues.distanceMeters) &&
    dynamicValues.distanceMeters >= 0 &&
    dynamicValues.distanceMeters <= MAX_DISTANCE_METERS
  ) {
    fragments.push(`num.${Math.round(dynamicValues.distanceMeters)}`, 'unit.meters');
  }

  if (
    typeof dynamicValues.count === 'number' &&
    Number.isFinite(dynamicValues.count) &&
    dynamicValues.count >= 0 &&
    dynamicValues.count <= MAX_COUNT
  ) {
    fragments.push(`num.${Math.round(dynamicValues.count)}`);
  }

  return fragments;
}

export function resolveOfflineAudioCue(
  asset: AudioAssetDescriptor,
  playbackContext: AudioPlaybackContext,
  dynamicValues?: DynamicAudioValues
): AudioCuePlan {
  if (asset.assetCategory === 'neutral_ui_tone' || asset.assetCategory === 'neutral_ui_prompt') {
    return {
      playable: true,
      assetCategory: asset.assetCategory,
      playbackContext,
      clipKeys: [asset.key, ...buildDynamicFragments(dynamicValues)],
      uiLabelBadge: 'neutral_ui'
    };
  }

  if (asset.assetCategory === 'synthetic_test_placeholder') {
    if (playbackContext === 'pilgrimage_guidance') {
      return {
        playable: false,
        assetCategory: asset.assetCategory,
        playbackContext,
        clipKeys: [],
        blockedReason: 'synthetic_placeholder_not_pilgrimage_guidance'
      };
    }
    return {
      playable: true,
      assetCategory: asset.assetCategory,
      playbackContext,
      clipKeys: [asset.key, ...buildDynamicFragments(dynamicValues)],
      uiLabelBadge: 'synthetic_test_fixture'
    };
  }

  if (asset.approvalStatus !== 'scholarly_approved') {
    return {
      playable: false,
      assetCategory: asset.assetCategory,
      playbackContext,
      clipKeys: [],
      blockedReason: 'unapproved_religious_audio_gate1'
    };
  }
  return {
    playable: true,
    assetCategory: asset.assetCategory,
    playbackContext,
    clipKeys: [asset.key, ...buildDynamicFragments(dynamicValues)],
    uiLabelBadge: 'scholarly_approved'
  };
}

export function buildQuickInteractionCue(
  key: QuickInteractionKey,
  playbackContext: AudioPlaybackContext = 'pilgrimage_guidance',
  dynamicValues?: DynamicAudioValues
): AudioCuePlan {
  if (!QUICK_INTERACTION_KEYS.has(key)) {
    throw new Error(`Unsupported quick interaction key: '${String(key)}'`);
  }
  return resolveOfflineAudioCue(
    {
      key: `ui.prompt.${key}`,
      assetCategory: 'neutral_ui_prompt',
      isReligiousContent: false
    },
    playbackContext,
    dynamicValues
  );
}
