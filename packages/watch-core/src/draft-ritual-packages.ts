/**
 * Deterministic `draft_synthetic` ritual content fixtures for Feature 002 simulation.
 * IMPORTANT (D-044, D-051, Gate 1):
 * - All content below is SYNTHETIC / UNVERIFIED (`approvalStatus: 'draft_synthetic'`).
 * - It MUST NOT be promoted to production or presented as scholarly-approved religious guidance.
 */

import type {
  AssistantIntentTemplate,
  AudioAssetDescriptor,
  RitualContentPackage,
  RitualStageException
} from './ritual-types.ts';

const ELDERLY_ASSISTANCE_NOTE: RitualStageException = {
  exceptionId: 'EXC-ELDERLY-ASSIST-01',
  noteEn: 'Draft synthetic note: Elderly pilgrims or those needing assistance may ask an authorized guide about permitted accommodations. Never applied automatically.',
  noteAr: 'ملاحظة تجريبية: يمكن لكبار السن أو ذوي الاحتياج للمساعدة سؤال المرشد المخوّل حول التيسيرات المعتبرة. لا تُطبَّق تلقائياً أبداً.',
  autoApplyAllowed: false,
  referToGuideRecommended: true
};

export const DRAFT_HAJJ_UMRAH_PACKAGE_ID = 'PKG-HAJJ-UMRAH-V1-DRAFT';

export const DRAFT_HAJJ_UMRAH_PACKAGE: RitualContentPackage = {
  id: DRAFT_HAJJ_UMRAH_PACKAGE_ID,
  packageKey: 'makkah-core-hajj-umrah',
  contentVersion: '1.0.0-draft',
  approvalStatus: 'draft_synthetic',
  reviewerAuthority: null,
  approvedAt: null,
  provenance: JSON.stringify({
    source: 'synthetic_simulation_fixture',
    synthetic_only: true,
    note: 'Pending External Gate 1 qualified scholarly review before any production use.'
  }),
  pathways: {
    umrah: {
      pathwayType: 'umrah',
      labelEn: 'Umrah (Draft Synthetic)',
      labelAr: 'العمرة (مسودة تجريبية)',
      initialStageId: 'umrah_ihram',
      stages: [
        {
          stageId: 'umrah_ihram',
          labelEn: 'Ihram & Intention (Miqat)',
          labelAr: 'الإحرام والنية (الميقات)',
          audioKey: 'placeholder.umrah.ihram',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['umrah_tawaf'],
          // Distinct synthetic Miqat zone so umrah_ihram is not conflated with umrah_tawaf
          contextualZone: { lat: 21.4010, lon: 39.8050, radiusMeters: 150 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'umrah_tawaf',
          labelEn: 'Tawaf around the Kaaba',
          labelAr: 'الطواف حول الكعبة',
          audioKey: 'placeholder.umrah.tawaf',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['umrah_sai'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 80 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'umrah_sai',
          labelEn: 'Sa\'i (Safa & Marwa)',
          labelAr: 'السعي بين الصفا والمروة',
          audioKey: 'placeholder.umrah.sai',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['umrah_halq_taqsir'],
          contextualZone: { lat: 21.4234, lon: 39.8270, radiusMeters: 90 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'umrah_halq_taqsir',
          labelEn: 'Halq / Taqsir (Hair Shaving or Trimming)',
          labelAr: 'الحلق أو التقصير',
          audioKey: 'placeholder.umrah.halq',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: [],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        }
      ]
    },
    hajj_tamattu: {
      pathwayType: 'hajj_tamattu',
      labelEn: 'Hajj Tamattu (Draft Synthetic)',
      labelAr: 'حج التمتع (مسودة تجريبية)',
      initialStageId: 'tamattu_umrah_ihram',
      stages: [
        {
          stageId: 'tamattu_umrah_ihram',
          labelEn: 'Ihram for Umrah',
          labelAr: 'الإحرام للعمرة',
          audioKey: 'placeholder.tamattu.umrah_ihram',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_umrah_complete'],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_umrah_complete',
          labelEn: 'Complete Umrah & Exit Ihram',
          labelAr: 'إتمام العمرة والتحلل',
          audioKey: 'placeholder.tamattu.umrah_complete',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_tarwiyah_variation', 'tamattu_arafat'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_tarwiyah_variation',
          labelEn: 'Day of Tarwiyah in Mina (Approved Variation)',
          labelAr: 'يوم التروية في منى (مسار فرعي)',
          audioKey: 'placeholder.tamattu.tarwiyah',
          requiresExplicitConfirmation: true,
          isVariation: true,
          allowedNextStageIds: ['tamattu_arafat'],
          contextualZone: { lat: 21.4133, lon: 39.8933, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_arafat',
          labelEn: 'Standing at Arafat (9th Dhul-Hijjah)',
          labelAr: 'الوقوف بعرفة (9 ذو الحجة)',
          audioKey: 'placeholder.tamattu.arafat',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_muzdalifah'],
          contextualZone: { lat: 21.3549, lon: 39.9841, radiusMeters: 300 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_muzdalifah',
          labelEn: 'Stay at Muzdalifah',
          labelAr: 'المبيت بمزدلفة',
          audioKey: 'placeholder.tamattu.muzdalifah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_jamarat_nahr'],
          contextualZone: { lat: 21.3925, lon: 39.9367, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_jamarat_nahr',
          labelEn: 'Jamarat Aqabah, Hadi & Halq/Taqsir',
          labelAr: 'رمي جمرة العقبة والهدي والحلق/التقصير',
          audioKey: 'placeholder.tamattu.jamarat_nahr',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_tawaf_ifadah'],
          contextualZone: { lat: 21.4133, lon: 39.8933, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_tawaf_ifadah',
          labelEn: 'Tawaf al-Ifadah & Sa\'i',
          labelAr: 'طواف الإفاضة والسعي',
          audioKey: 'placeholder.tamattu.ifadah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['tamattu_tashreeq_taajjul', 'tamattu_tawaf_wada'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_tashreeq_taajjul',
          labelEn: 'Days of Tashreeq (Ta\'ajjul Variation)',
          labelAr: 'أيام التشريق (خيار التعجل)',
          audioKey: 'placeholder.tamattu.tashreeq',
          requiresExplicitConfirmation: true,
          isVariation: true,
          allowedNextStageIds: ['tamattu_tawaf_wada'],
          contextualZone: { lat: 21.4133, lon: 39.8933, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'tamattu_tawaf_wada',
          labelEn: 'Farewell Tawaf (al-Wada)',
          labelAr: 'طواف الوداع',
          audioKey: 'placeholder.tamattu.wada',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: [],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        }
      ]
    },
    hajj_qiran: {
      pathwayType: 'hajj_qiran',
      labelEn: 'Hajj Qiran (Draft Synthetic)',
      labelAr: 'حج القران (مسودة تجريبية)',
      initialStageId: 'qiran_ihram',
      stages: [
        {
          stageId: 'qiran_ihram',
          labelEn: 'Combined Ihram (Umrah & Hajj)',
          labelAr: 'إحرام القران (العمرة والحج معاً)',
          audioKey: 'placeholder.qiran.ihram',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['qiran_tawaf_qudum', 'qiran_arafat'],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_tawaf_qudum',
          labelEn: 'Tawaf al-Qudum (Arrival Variation)',
          labelAr: 'طواف القدوم (مسار فرعي)',
          audioKey: 'placeholder.qiran.qudum',
          requiresExplicitConfirmation: true,
          isVariation: true,
          allowedNextStageIds: ['qiran_arafat'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_arafat',
          labelEn: 'Standing at Arafat',
          labelAr: 'الوقوف بعرفة',
          audioKey: 'placeholder.qiran.arafat',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['qiran_muzdalifah'],
          contextualZone: { lat: 21.3549, lon: 39.9841, radiusMeters: 300 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_muzdalifah',
          labelEn: 'Stay at Muzdalifah',
          labelAr: 'المبيت بمزدلفة',
          audioKey: 'placeholder.qiran.muzdalifah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['qiran_jamarat_nahr'],
          contextualZone: { lat: 21.3925, lon: 39.9367, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_jamarat_nahr',
          labelEn: 'Jamarat Aqabah, Hadi & Halq/Taqsir',
          labelAr: 'رمي جمرة العقبة والهدي والحلق/التقصير',
          audioKey: 'placeholder.qiran.jamarat_nahr',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['qiran_tawaf_ifadah'],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_tawaf_ifadah',
          labelEn: 'Tawaf al-Ifadah',
          labelAr: 'طواف الإفاضة',
          audioKey: 'placeholder.qiran.ifadah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['qiran_tawaf_wada'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'qiran_tawaf_wada',
          labelEn: 'Farewell Tawaf (al-Wada)',
          labelAr: 'طواف الوداع',
          audioKey: 'placeholder.qiran.wada',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: [],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        }
      ]
    },
    hajj_ifrad: {
      pathwayType: 'hajj_ifrad',
      labelEn: 'Hajj Ifrad (Draft Synthetic)',
      labelAr: 'حج الإفراد (مسودة تجريبية)',
      initialStageId: 'ifrad_ihram',
      stages: [
        {
          stageId: 'ifrad_ihram',
          labelEn: 'Ihram for Hajj Only',
          labelAr: 'إحرام الحج فقط (الإفراد)',
          audioKey: 'placeholder.ifrad.ihram',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['ifrad_tawaf_qudum', 'ifrad_arafat'],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_tawaf_qudum',
          labelEn: 'Tawaf al-Qudum (Arrival Variation)',
          labelAr: 'طواف القدوم (مسار فرعي)',
          audioKey: 'placeholder.ifrad.qudum',
          requiresExplicitConfirmation: true,
          isVariation: true,
          allowedNextStageIds: ['ifrad_arafat'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_arafat',
          labelEn: 'Standing at Arafat',
          labelAr: 'الوقوف بعرفة',
          audioKey: 'placeholder.ifrad.arafat',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['ifrad_muzdalifah'],
          contextualZone: { lat: 21.3549, lon: 39.9841, radiusMeters: 300 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_muzdalifah',
          labelEn: 'Stay at Muzdalifah',
          labelAr: 'المبيت بمزدلفة',
          audioKey: 'placeholder.ifrad.muzdalifah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['ifrad_jamarat_halq'],
          contextualZone: { lat: 21.3925, lon: 39.9367, radiusMeters: 250 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_jamarat_halq',
          labelEn: 'Jamarat Aqabah & Halq/Taqsir',
          labelAr: 'رمي جمرة العقبة والحلق/التقصير',
          audioKey: 'placeholder.ifrad.jamarat_halq',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['ifrad_tawaf_ifadah'],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_tawaf_ifadah',
          labelEn: 'Tawaf al-Ifadah',
          labelAr: 'طواف الإفاضة',
          audioKey: 'placeholder.ifrad.ifadah',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: ['ifrad_tawaf_wada'],
          contextualZone: { lat: 21.4225, lon: 39.8262, radiusMeters: 120 },
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        },
        {
          stageId: 'ifrad_tawaf_wada',
          labelEn: 'Farewell Tawaf (al-Wada)',
          labelAr: 'طواف الوداع',
          audioKey: 'placeholder.ifrad.wada',
          requiresExplicitConfirmation: true,
          allowedNextStageIds: [],
          exceptions: [ELDERLY_ASSISTANCE_NOTE]
        }
      ]
    }
  }
};

export const DRAFT_ASSISTANT_INTENTS: AssistantIntentTemplate[] = [
  {
    intentId: 'where_am_i',
    keywordsAr: ['أين أنا', 'وين أنا', 'موقعي'],
    keywordsEn: ['where am i', 'current stage', 'my location'],
    responseAr: 'أنت الآن في المرحلة الحالية الموضحة على الشاشة. (محتوى تجريبي)',
    responseEn: 'You are currently at the active stage shown on screen. (Draft synthetic)',
    audioKey: 'ui.prompt.where_am_i'
  },
  {
    intentId: 'next_step',
    keywordsAr: ['الخطوة التالية', 'ماذا بعد', 'التالي'],
    keywordsEn: ['next step', 'what is next', 'after this'],
    responseAr: 'الخطوة التالية المسموح بها هي المعروضة وفق خطة رحلتك. (محتوى تجريبي)',
    responseEn: 'The permitted next step follows your provisioned journey pathway. (Draft synthetic)',
    audioKey: 'ui.prompt.next_step'
  }
];

/**
 * 4-category audio manifest for simulation & Gate 1 blocking tests.
 * Notice the sample religious clip is explicitly `draft_synthetic` so Gate 1 blocks playback.
 */
export const DRAFT_AUDIO_MANIFEST: AudioAssetDescriptor[] = [
  { key: 'ui.tone.confirm', assetCategory: 'neutral_ui_tone', isReligiousContent: false },
  { key: 'ui.tone.alert', assetCategory: 'neutral_ui_tone', isReligiousContent: false },
  { key: 'ui.prompt.where_am_i', assetCategory: 'neutral_ui_prompt', isReligiousContent: false },
  { key: 'ui.prompt.next_step', assetCategory: 'neutral_ui_prompt', isReligiousContent: false },
  { key: 'placeholder.umrah.ihram', assetCategory: 'synthetic_test_placeholder', isReligiousContent: false, label: 'draft_synthetic_fixture' },
  { key: 'religious.sample.unapproved', assetCategory: 'scholarly_approved_religious', isReligiousContent: true, approvalStatus: 'draft_synthetic' }
];
