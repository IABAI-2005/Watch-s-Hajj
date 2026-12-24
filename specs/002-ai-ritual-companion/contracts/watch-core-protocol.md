# Watch Core Protocol Extensions: Feature 002 (`packages/watch-core`)

**Feature**: `002-ai-ritual-companion` | **Date**: 2026-12-23 | **Spec**: [spec.md](spec.md)

These additive, **pure, zero-I/O TypeScript contracts** extend `packages/watch-core` while preserving every existing Feature 001 export (`tickWatch`, `startSosPress`, `applyCommand`, `wipeWatchData`, `LoRaPayload`, `SimulationClock`) backwards-compatible (`D-041`).

---

## 1. Ritual Types & Content Approval (`packages/watch-core/src/ritual-types.ts`)

```ts
export type PathwayType = 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
export type ContentApprovalStatus = 'draft_synthetic' | 'scholarly_approved';
export type ConfirmationChoice = 'completed' | 'not_completed' | 'not_sure';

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

export interface RitualStageNode {
  stageId: string;
  labelEn: string;
  labelAr: string;
  audioKey: string;
  requiresExplicitConfirmation: true; // ALWAYS true (D-045)
  allowedNextStageIds: string[];
  contextualZone?: { lat: number; lon: number; radiusMeters: number };
  exceptions: Array<{
    exceptionId: string;
    noteEn: string;
    noteAr: string;
    autoApplyAllowed: false; // ALWAYS false (D-044)
    referToGuideRecommended: boolean;
  }>;
}

export interface ConfirmationHistoryEvent {
  eventId: string;
  stageId: string;
  eventType: 'confirmed_completed' | 'confirmed_incomplete' | 'marked_not_sure' | 'reversed_by_pilgrim';
  targetConfirmationEventId?: string;
  simTimestampMs: number;
  note?: string;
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
  activeConflictWarning: {
    detectedStageId: string;
    explanationAr: string;
    explanationEn: string;
    simTimestampMs: number;
  } | null;
  confirmationHistory: ConfirmationHistoryEvent[]; // append-only; original never deleted (Q1)
}
```

---

## 2. Deterministic Ritual Rules Engine (`packages/watch-core/src/ritual-engine.ts`)

- `evaluateContextualSignals(state: Readonly<LocalRitualState>, pkg: Readonly<RitualContentPackage>, position: LatLon, simNowMs: number): ContextualHint`
  - Computes zone proximity / possible out-of-order movement hints **read-only**.
  - **MUST NEVER** mutate `confirmedStageIds` or mark any stage completed (`D-045`, `SC-003`).
- `getAllowedNextStages(state: Readonly<LocalRitualState>, pkg: Readonly<RitualContentPackage>): RitualStageNode[]`
  - Sole source of truth for permitted next steps (`D-046`).
- `confirmRitualStep(state: LocalRitualState, pkg: Readonly<RitualContentPackage>, stageId: string, choice: ConfirmationChoice, simNowMs: number): { state: LocalRitualState; event: ConfirmationHistoryEvent; suggestGuideReferral: boolean }`
  - Appends an immutable `ConfirmationHistoryEvent` and advances `currentStageId` only when permitted by the graph.
- `reverseLastConfirmation(state: LocalRitualState, pkg: Readonly<RitualContentPackage>, simNowMs: number, correctionWindowMs: number): { allowed: boolean; state: LocalRitualState; reason?: string; suggestGuideReferral: boolean }`
  - Enforces **Q1 Custom Policy**: allows reversing **only the most recently confirmed step** within `correctionWindowMs` (default `120_000 ms`) when zero subsequent steps or dependent transitions exist. Original event is **never** deleted; appends `reversed_by_pilgrim`. Otherwise returns `allowed: false, suggestGuideReferral: true`.

---

## 3. Bounded Closed-Domain Assistant (`packages/watch-core/src/bounded-assistant.ts`)

- `queryBoundedAssistant(query: string, ritualState: Readonly<LocalRitualState>, pkg: Readonly<RitualContentPackage>, enabled: boolean): AssistantResponse`
  - **Read-Only Contract:** Accepts `Readonly<LocalRitualState>` and returns **no** updated state — structurally incapable of mutating ritual state (`D-046`, `SC-005`).
  - **Stage 1 (Safety Firewall):** Deterministic refusal of religious-ruling / fatwa prompts and state-mutation prompts → `{ outcome: 'refused_ruling' | 'refused_mutation', messageAr, messageEn, audioKey, referToGuide: true }`.
  - **Stage 2 (Closed-Domain Retrieval):** Matches supported Arabic/English intents to approved pre-authored response templates enriched strictly with read-only context from `ritualState` / `getAllowedNextStages`.
  - **Stage 3 (Fallback):** When `enabled === false` returns `{ outcome: 'assistant_unavailable_deterministic_fallback', ... }` with zero error thrown, keeping all watch controls functional (`SC-006`).

---

## 4. Offline Arabic Audio Guidance (`packages/watch-core/src/audio-guidance.ts`)

```ts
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
```

- Six quick contextual interactions (`D-047`):
  `where_am_i` | `next_step` | `repeat_instructions` | `completed_step` | `not_sure` | `need_help`.
- `resolveOfflineAudioCue(asset: AudioAssetDescriptor, playbackContext: AudioPlaybackContext, dynamicValues?: { distanceMeters?: number; count?: number }): AudioCuePlan`
  - Resolves strictly to local clip keys + validated discrete number/unit fragments — zero network URLs.
  - **Category-Specific Approval & Playback Guard (NEVER applies `approvalStatus !== 'scholarly_approved'` indiscriminately):**
    1. **`neutral_ui_tone`**: Permitted (`playable: true`) in both `simulation_test` and `pilgrimage_guidance` **without** scholarly approval. Cannot be classified as religious content (`isReligiousContent: false`).
    2. **`neutral_ui_prompt`**: Permitted (`playable: true`) in both `simulation_test` and `pilgrimage_guidance` **without** scholarly approval (neutral non-religious operational UI prompts only; MUST NOT contain religious instructions, ritual guidance, or rulings).
    3. **`synthetic_test_placeholder`**: Permitted (`playable: true`, `uiLabelBadge: 'synthetic_test_fixture'`) **strictly** when `playbackContext === 'simulation_test'`. **Blocked** (`playable: false`, `blockedReason: 'synthetic_placeholder_not_pilgrimage_guidance'`) whenever requested as `pilgrimage_guidance`.
    4. **`scholarly_approved_religious`**: **Blocked** (`playable: false`, `blockedReason: 'unapproved_religious_audio_gate1'`) unless `approvalStatus === 'scholarly_approved'` (with complete Gate 1 metadata). Permitted as actual religious guidance ONLY when explicitly `scholarly_approved`.

---

## 5. Dual-Channel Packet Contract (`FieldIoTPacket`) & Extended Wipe

```ts
export interface FieldIoTPacket {
  watchId: string;
  clientEventId: string;
  stateEpoch: number;
  simTimestampMs: number;
  eventType:
    | 'stage_summary'
    | 'guide_referral'
    | 'ritual_sequence_conflict'
    | 'confirmation_reversal_notice'
    | 'operational_sync_ack';
  compactPayload: {
    journeyId?: string;
    pathwayType?: PathwayType;
    stageCode?: string;
    noteCode?: string;
  }; // ZERO direct PII, ZERO raw audio, ZERO unrestricted conversation text (D-050)
}
```
- **Pseudonymous-on-wire / server-identifiable:** Never labeled "anonymous" while linkable to a pilgrim on the server (`D-050`).
- **Backwards compatibility:** Feature 001's `LoRaPayload` remains untouched.
- **Extended Watch Wipe (`wipeWatchDataV2`):** Clears `storedRoutes`, `activeRouteId`, `offlineQueue`, `sosActive`, **AND** `journeyPlan`, `ritualState`, `assistantHistory`, `fieldIoTQueue`, sets `hasPilgrimData = false`, increments `stateEpoch`. Never called on same-pilgrim `Keep-the-Watch` transfer (`D-036`, `D-050`).
