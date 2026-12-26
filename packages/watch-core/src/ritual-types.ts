/**
 * Feature 002 — Pure Zero-I/O Watch-Core Contracts for Ritual Engine, Audio, Assistant & Dual Channels.
 * Canonical reference: specs/002-ai-ritual-companion/contracts/watch-core-protocol.md
 */

export type PathwayType = 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
export type ContentApprovalStatus = 'draft_synthetic' | 'scholarly_approved';
export type ConfirmationChoice = 'completed' | 'not_completed' | 'not_sure';

export interface RitualStageException {
  exceptionId: string;
  noteEn: string;
  noteAr: string;
  autoApplyAllowed: false; // ALWAYS false (D-044)
  referToGuideRecommended: boolean;
}

export interface RitualStageNode {
  stageId: string;
  labelEn: string;
  labelAr: string;
  audioKey: string;
  requiresExplicitConfirmation: true; // ALWAYS true (D-045)
  allowedNextStageIds: string[];
  isVariation?: boolean;
  contextualZone?: { lat: number; lon: number; radiusMeters: number };
  exceptions: RitualStageException[];
}

export interface PathwayGraph {
  pathwayType: PathwayType;
  labelEn: string;
  labelAr: string;
  initialStageId: string;
  stages: RitualStageNode[];
}

export interface RitualContentPackage {
  id: string;
  packageKey: string;
  contentVersion: string;
  approvalStatus: ContentApprovalStatus;
  reviewerAuthority: string | null;
  approvedAt: string | null;
  provenance: string;
  pathways: Record<PathwayType, PathwayGraph>;
}

export interface ConfirmationHistoryEvent {
  eventId: string;
  stageId: string;
  eventType: 'confirmed_completed' | 'confirmed_incomplete' | 'marked_not_sure' | 'reversed_by_pilgrim';
  targetConfirmationEventId?: string;
  simTimestampMs: number;
  note?: string;
}

export interface ConflictWarning {
  detectedStageId: string;
  explanationAr: string;
  explanationEn: string;
  simTimestampMs: number;
}

export interface LocalRitualState {
  journeyId: string;
  pathwayType: PathwayType;
  packageId: string;
  contentVersion: string;
  approvalStatus: ContentApprovalStatus;
  currentStageId: string;
  confirmedStageIds: string[];
  uncertainStageIds: string[];
  activeConflictWarning: ConflictWarning | null;
  confirmationHistory: ConfirmationHistoryEvent[]; // append-only; original NEVER deleted (Q1)
}

export interface ContextualHint {
  kind: 'none' | 'suggest_confirmation' | 'sequence_conflict';
  stageId: string | null;
  distanceMeters: number | null;
  explanationAr: string | null;
  explanationEn: string | null;
  suggestGuideReferral: boolean;
  informationalExceptions: RitualStageException[];
  autoCompleted: false; // Structural invariant: GPS/dwell/sensors NEVER auto-complete a ritual (D-045, SC-003)
}

export type AudioAssetCategory =
  | 'neutral_ui_tone'
  | 'neutral_ui_prompt'
  | 'synthetic_test_placeholder'
  | 'scholarly_approved_religious';

export type AudioPlaybackContext = 'simulation_test' | 'pilgrimage_guidance';

export type AudioAssetDescriptor =
  | { key: string; assetCategory: 'neutral_ui_tone'; isReligiousContent: false }
  | { key: string; assetCategory: 'neutral_ui_prompt'; isReligiousContent: false }
  | { key: string; assetCategory: 'synthetic_test_placeholder'; isReligiousContent: false; label: 'draft_synthetic_fixture' }
  | { key: string; assetCategory: 'scholarly_approved_religious'; isReligiousContent: true; approvalStatus: ContentApprovalStatus };

export interface AudioCuePlan {
  playable: boolean;
  assetCategory: AudioAssetCategory;
  playbackContext: AudioPlaybackContext;
  clipKeys: string[];
  blockedReason?:
    | 'synthetic_placeholder_not_pilgrimage_guidance'
    | 'unapproved_religious_audio_gate1';
  uiLabelBadge?: 'neutral_ui' | 'synthetic_test_fixture' | 'scholarly_approved';
}

export type QuickInteractionKey =
  | 'where_am_i'
  | 'next_step'
  | 'repeat_instructions'
  | 'completed_step'
  | 'not_sure'
  | 'need_help';

export type PresetHelpEventType = 'pilgrim_lost' | 'pilgrim_exhausted' | 'pilgrim_need_help';
export type PresetMessageEventType = PresetHelpEventType | 'pilgrim_finished';

export interface FieldIoTPacket {
  watchId: string;
  clientEventId: string;
  stateEpoch: number;
  simTimestampMs: number;
  recordedAtMs?: number;
  gpsTimestampMs?: number | null;
  queuedOffline?: boolean;
  eventType:
    | 'stage_summary'
    | 'guide_referral'
    | 'ritual_sequence_conflict'
    | 'confirmation_reversal_notice'
    | 'operational_sync_ack'
    | PresetMessageEventType;
  compactPayload: {
    journeyId?: string;
    pathwayType?: PathwayType;
    stageCode?: string;
    noteCode?: string;
  }; // ZERO direct PII, ZERO raw audio, ZERO unrestricted conversation text (D-050)
}

/**
 * Runtime map operating mode — explicitly distinct from pilgrim visual accessibility preference
 * `pilgrim_journeys.pref_default_visual_mode` ('simple_primary' | 'high_contrast').
 */
export type DualModeMapState = 'primary' | 'on_demand_map';

export interface DualModeMapRuntime {
  mode: DualModeMapState;
  openedAtSimMs: number | null;
  lastInteractionSimMs: number | null;
  idleTimeoutMs: number;
  continuousMapPositioningActive: boolean;
}

export interface ProvisionedJourneyPlan {
  journeyId: string;
  templateId: string;
  pathwayType: PathwayType;
  packageId: string;
  contentVersion: string;
  approvalStatus: ContentApprovalStatus;
  prefLocale: 'ar' | 'en';
  prefVolumePct: number;
  prefDefaultVisualMode: 'simple_primary' | 'high_contrast';
}

export interface AssistantInteractionEntry {
  id: string;
  query: string;
  outcome: string;
  simTimestampMs: number;
}

export interface AssistantIntentTemplate {
  intentId: string;
  keywordsAr: string[];
  keywordsEn: string[];
  responseAr: string;
  responseEn: string;
  audioKey: string;
}
