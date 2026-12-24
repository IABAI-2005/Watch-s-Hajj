/**
 * Guided pilgrim walkthrough data ported from the standalone `watchhh.html` prototype.
 * Content is DRAFT / SYNTHETIC training material and is NOT scholarly approved.
 * This module is pure data + deterministic helpers (no network, no DOM).
 */

export type GuidedPathKey = 'tamattu' | 'qiran' | 'ifrad';
export type GuidedLocationKey = 'hotel' | 'haram' | 'jamarat' | 'mina' | 'muzd' | 'arafah';
export type GuidedStepKey =
  | 'ihram0'
  | 'umrah'
  | 'ihram'
  | 'mina'
  | 'arafah'
  | 'muzd'
  | 'aqaba'
  | 'hady'
  | 'halq'
  | 'ifadah'
  | 't11'
  | 't12'
  | 'wada';

export type GuidedText = { ar: string; en: string };

export interface GuidedLocation extends GuidedText {
  x: number;
  y: number;
}

export interface GuidedStep {
  key: GuidedStepKey;
  day: number;
  location: GuidedLocationKey;
  title: GuidedText;
  guidance: GuidedText;
}

export interface GuidedQuestionOption {
  label: GuidedText;
  next: string;
}

export interface GuidedQuestion {
  key: string;
  prompt: GuidedText;
  options: GuidedQuestionOption[];
}

export interface GuidedIssue {
  id: string;
  label: GuidedText;
  answer: GuidedText;
}

export interface GuidedPersona {
  id: string;
  label: GuidedText;
  /** Initial pathway selected by the persona, or null when not yet in Ihram / undecided. */
  path: GuidedPathKey | null;
  /** Female-specific Ihram prohibitions (face veil / gloves). */
  female: boolean;
  done: GuidedStepKey[];
  day: number;
  question: string | null;
}

export interface GuidedPersonaState {
  path: GuidedPathKey | null;
  female: boolean;
  done: GuidedStepKey[];
  day: number;
  question: string | null;
  returnedToMiqat?: boolean;
}

export interface GuidedStateSnapshot {
  activeId: string;
  personas: Record<string, GuidedPersonaState>;
}

export const GUIDED_LOCATIONS: Record<GuidedLocationKey, GuidedLocation> = {
  hotel: { ar: 'فندق A', en: 'Hotel A', x: 45, y: 30 },
  haram: { ar: 'الحرم', en: 'The Haram', x: 45, y: 110 },
  jamarat: { ar: 'الجمرات', en: 'Jamarat', x: 125, y: 40 },
  mina: { ar: 'منى', en: 'Mina', x: 165, y: 100 },
  muzd: { ar: 'مزدلفة', en: 'Muzdalifah', x: 240, y: 115 },
  arafah: { ar: 'عرفة', en: 'Arafat', x: 300, y: 50 }
};

export const GUIDED_STEPS: Record<GuidedStepKey, GuidedStep> = {
  ihram0: {
    key: 'ihram0',
    day: 7,
    location: 'hotel',
    title: { ar: 'الإحرام', en: 'Entering Ihram' },
    guidance: {
      ar: 'اغتسل إن تيسر والبس ملابس الإحرام، ثم انو النسك وقل: لبيك اللهم لبيك.',
      en: 'Perform ghusl if able, wear the garments of Ihram, then make your intention and say: Labbayk Allahumma Labbayk.'
    }
  },
  umrah: {
    key: 'umrah',
    day: 7,
    location: 'haram',
    title: { ar: 'العمرة', en: 'Umrah' },
    guidance: {
      ar: 'طف سبعة أشواط تبدأ من الحجر الأسود، وصل ركعتين، ثم اسع سبعة أشواط من الصفا إلى المروة، ثم احلق أو قصر.',
      en: 'Perform seven circuits starting from the Black Stone, pray two rak\u2019ahs, perform seven lengths of Sa\u2019i from Safa to Marwah, then shave or trim.'
    }
  },
  ihram: {
    key: 'ihram',
    day: 8,
    location: 'hotel',
    title: { ar: 'إحرام الحج', en: 'Ihram for Hajj' },
    guidance: {
      ar: 'أحرم بالحج من مكانك وقل: لبيك حجًا.',
      en: 'Enter Ihram for Hajj from your current place and say: Labbayk Hajjan.'
    }
  },
  mina: {
    key: 'mina',
    day: 8,
    location: 'mina',
    title: { ar: 'يوم التروية', en: 'Day of Tarwiyah' },
    guidance: {
      ar: 'توجه إلى منى وصل بها الظهر والعصر والمغرب والعشاء والفجر، مع قصر الرباعية دون جمع.',
      en: 'Go to Mina and pray Dhuhr, Asr, Maghrib, Isha and Fajr there, shortening the four-rak\u2019ah prayers without combining.'
    }
  },
  arafah: {
    key: 'arafah',
    day: 9,
    location: 'arafah',
    title: { ar: 'الوقوف بعرفة', en: 'Standing at Arafat' },
    guidance: {
      ar: 'توجه إلى عرفة وتأكد أنك داخل حدودها. صل الظهر والعصر جمعًا وقصرًا، وأكثر من الدعاء، ولا تغادر قبل الغروب. هذا ركن الحج.',
      en: 'Go to Arafat and make sure you are inside its boundaries. Combine and shorten Dhuhr and Asr, supplicate abundantly, and do not leave before sunset. This is a pillar of Hajj.'
    }
  },
  muzd: {
    key: 'muzd',
    day: 10,
    location: 'muzd',
    title: { ar: 'مزدلفة', en: 'Muzdalifah' },
    guidance: {
      ar: 'صل المغرب والعشاء جمعًا وبت بمزدلفة. وللضعفاء ومن معهم رخصة في الدفع بعد منتصف الليل.',
      en: 'Pray Maghrib and Isha combined and stay overnight in Muzdalifah. The weak and their companions may leave after midnight.'
    }
  },
  aqaba: {
    key: 'aqaba',
    day: 10,
    location: 'jamarat',
    title: { ar: 'جمرة العقبة', en: 'Jamrat al-Aqabah' },
    guidance: {
      ar: 'ارم جمرة العقبة بسبع حصيات واحدة بعد واحدة مع التكبير.',
      en: 'Stone Jamrat al-Aqabah with seven pebbles, one after another, saying Allahu Akbar with each.'
    }
  },
  hady: {
    key: 'hady',
    day: 10,
    location: 'mina',
    title: { ar: 'الهدي', en: 'Hady (offering)' },
    guidance: {
      ar: 'اذبح الهدي أو تأكد من توكيلك فيه.',
      en: 'Slaughter the Hady or confirm that you have authorized someone to do it.'
    }
  },
  halq: {
    key: 'halq',
    day: 10,
    location: 'mina',
    title: { ar: 'الحلق أو التقصير', en: 'Shaving or trimming' },
    guidance: {
      ar: 'احلق أو قصر. والمرأة تقصر قدر أنملة.',
      en: 'Shave or trim your hair; a woman trims about a fingertip\u2019s length.'
    }
  },
  ifadah: {
    key: 'ifadah',
    day: 10,
    location: 'haram',
    title: { ar: 'طواف الإفاضة', en: 'Tawaf al-Ifadah' },
    guidance: {
      ar: 'طف طواف الإفاضة وهو ركن، ثم اسع إن كان عليك سعي.',
      en: 'Perform Tawaf al-Ifadah, which is a pillar, then perform Sa\u2019i if it is due on you.'
    }
  },
  t11: {
    key: 't11',
    day: 11,
    location: 'jamarat',
    title: { ar: 'رمي يوم الحادي عشر', en: 'Stoning on the 11th' },
    guidance: {
      ar: 'بت بمنى، وبعد الزوال ارم الصغرى ثم الوسطى ثم العقبة، كل واحدة بسبع حصيات.',
      en: 'Spend the night in Mina; after noon, stone the small, then middle, then Aqabah Jamrah, seven pebbles each.'
    }
  },
  t12: {
    key: 't12',
    day: 12,
    location: 'jamarat',
    title: { ar: 'رمي يوم الثاني عشر', en: 'Stoning on the 12th' },
    guidance: {
      ar: 'بعد الزوال ارم الجمرات الثلاث بالترتيب. إن تعجلت فاخرج من منى قبل الغروب، وإلا فبت وارم يوم الثالث عشر.',
      en: 'After noon, stone the three Jamrahs in order. If you leave early, exit Mina before sunset; otherwise stay and stone on the 13th.'
    }
  },
  wada: {
    key: 'wada',
    day: 12,
    location: 'haram',
    title: { ar: 'طواف الوداع', en: 'Farewell Tawaf' },
    guidance: {
      ar: 'عند مغادرة مكة طف طواف الوداع. ولا يلزم الحائض والنفساء.',
      en: 'When leaving Makkah, perform the Farewell Tawaf. It is not required for menstruating or postpartum women.'
    }
  }
};

export const GUIDED_STEP_ORDER: GuidedStepKey[] = [
  'ihram0',
  'umrah',
  'ihram',
  'mina',
  'arafah',
  'muzd',
  'aqaba',
  'hady',
  'halq',
  'ifadah',
  't11',
  't12',
  'wada'
];

export const GUIDED_QUESTIONS: Record<string, GuidedQuestion> = {
  miqat: {
    key: 'miqat',
    prompt: {
      ar: 'هل مررت بالميقات وأنت تنوي الحج أو العمرة ولم تحرم؟',
      en: 'Did you pass the Miqat while intending Hajj or Umrah without entering Ihram?'
    },
    options: [
      { label: { ar: 'نعم', en: 'Yes' }, next: 'alert' },
      { label: { ar: 'لا', en: 'No' }, next: 'intend' }
    ]
  },
  intend: {
    key: 'intend',
    prompt: { ar: 'هل تنوي الحج الآن؟', en: 'Do you intend to perform Hajj now?' },
    options: [
      { label: { ar: 'نعم', en: 'Yes' }, next: 'nusuk' },
      { label: { ar: 'لا', en: 'No' }, next: 'none' }
    ]
  },
  nusuk: {
    key: 'nusuk',
    prompt: { ar: 'ما نسكك؟', en: 'Which Hajj rite (Nusuk) are you performing?' },
    options: [
      { label: { ar: 'تمتع', en: 'Tamattu\u2019' }, next: 'tamattu' },
      { label: { ar: 'قران', en: 'Qiran' }, next: 'qiran' },
      { label: { ar: 'إفراد', en: 'Ifrad' }, next: 'ifrad' }
    ]
  },
  alert: {
    key: 'alert',
    prompt: {
      ar: 'تنبيه: تجاوزت الميقات بلا إحرام. لا تبدأ أي نسك وتواصل مع مرشدك الآن، فقد يلزمك الرجوع إلى الميقات أو فدية.',
      en: 'Alert: you passed the Miqat without Ihram. Do not start any rite and contact your guide now; returning to the Miqat or an offering may be required.'
    },
    options: [{ label: { ar: 'رجعت للميقات وأحرمت', en: 'I returned to the Miqat and entered Ihram' }, next: 'back' }]
  },
  none: {
    key: 'none',
    prompt: {
      ar: 'لا يلزمك إحرام ولا نسك الآن. إذا نويت الحج فاضغط.',
      en: 'No Ihram or rite is required on you now. If you intend Hajj, continue.'
    },
    options: [{ label: { ar: 'نويت الحج', en: 'I intend Hajj' }, next: 'nusuk' }]
  }
};

export const GUIDED_ISSUES: GuidedIssue[] = [
  {
    id: 'circuits',
    label: { ar: 'شككت في عدد الأشواط', en: 'I doubted the number of circuits' },
    answer: {
      ar: 'ابن على العدد الأقل المتيقن وأكمل.',
      en: 'Build on the lesser number you are certain of, then continue.'
    }
  },
  {
    id: 'prayer',
    label: { ar: 'أقيمت الصلاة وأنا أطوف', en: 'Prayer started while I was in Tawaf' },
    answer: {
      ar: 'صل مع الجماعة ثم أكمل طوافك.',
      en: 'Pray with the congregation, then continue your Tawaf.'
    }
  },
  {
    id: 'prohibition',
    label: { ar: 'فعلت محظورًا', en: 'I did something prohibited in Ihram' },
    answer: {
      ar: 'أخبر مرشدك، فالحكم يختلف بين العمد والنسيان ونوع المحظور.',
      en: 'Tell your guide; the ruling differs by intent, forgetfulness and type of prohibition.'
    }
  },
  {
    id: 'missed-duty',
    label: { ar: 'تركت واجبًا', en: 'I missed a required act' },
    answer: {
      ar: 'قد تلزمك فدية. راجع مرشدك.',
      en: 'An offering may be required. Consult your guide.'
    }
  },
  {
    id: 'stoning',
    label: { ar: 'لا أستطيع الرمي', en: 'I cannot perform the stoning' },
    answer: {
      ar: 'لك التوكيل في الرمي عند العجز. راجع مرشدك.',
      en: 'You may appoint someone to stone on your behalf when unable. Consult your guide.'
    }
  },
  {
    id: 'menstruation',
    label: { ar: 'حيض أو نفاس', en: 'Menstruation or postpartum bleeding' },
    answer: {
      ar: 'تؤدين أعمال الحج كلها غير الطواف حتى تطهري. راجعي المرشدة.',
      en: 'Perform all Hajj rites except Tawaf until you are pure. Consult your female guide.'
    }
  },
  {
    id: 'missed-arafah',
    label: { ar: 'فاتني الوقوف بعرفة', en: 'I missed the standing at Arafat' },
    answer: {
      ar: 'أمر عاجل. تواصل مع مرشدك فورًا.',
      en: 'This is urgent. Contact your guide immediately.'
    }
  }
];

export const GUIDED_PERSONAS: GuidedPersona[] = [
  {
    id: 'ahmad',
    label: { ar: 'أحمد: متمتع أنهى العمرة', en: 'Ahmad: Tamattu\u2019 pilgrim who finished Umrah' },
    path: 'tamattu',
    female: false,
    done: ['ihram0', 'umrah'],
    day: 7,
    question: null
  },
  {
    id: 'mahmoud',
    label: { ar: 'محمود: لم يحرم ولم ينو', en: 'Mahmoud: has not entered Ihram or intended yet' },
    path: null,
    female: false,
    done: [],
    day: 7,
    question: 'miqat'
  },
  {
    id: 'fatima',
    label: { ar: 'فاطمة: قارنة محرمة', en: 'Fatimah: Qiran pilgrim in Ihram' },
    path: 'qiran',
    female: true,
    done: ['ihram0'],
    day: 7,
    question: null
  }
];

export function createInitialGuidedState(): GuidedStateSnapshot {
  const personas: Record<string, GuidedPersonaState> = {};
  for (const persona of GUIDED_PERSONAS) {
    personas[persona.id] = {
      path: persona.path,
      female: persona.female,
      done: [...persona.done],
      day: persona.day,
      question: persona.question
    };
  }
  return { activeId: GUIDED_PERSONAS[0].id, personas };
}

export function isGuidedStepKey(value: unknown): value is GuidedStepKey {
  return typeof value === 'string' && (GUIDED_STEP_ORDER as string[]).includes(value);
}

export function sanitizeGuidedState(raw: unknown): GuidedStateSnapshot {
  const base = createInitialGuidedState();
  if (!raw || typeof raw !== 'object') return base;
  const candidate = raw as { activeId?: unknown; personas?: unknown };
  const activeId =
    typeof candidate.activeId === 'string' && candidate.activeId in base.personas
      ? candidate.activeId
      : base.activeId;
  const personas = { ...base.personas };
  if (candidate.personas && typeof candidate.personas === 'object') {
    for (const persona of GUIDED_PERSONAS) {
      const entry = (candidate.personas as Record<string, unknown>)[persona.id];
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const path =
        e.path === 'tamattu' || e.path === 'qiran' || e.path === 'ifrad' || e.path === null
          ? (e.path as GuidedPathKey | null)
          : base.personas[persona.id].path;
      const done = Array.isArray(e.done)
        ? GUIDED_STEP_ORDER.filter((key) => (e.done as unknown[]).includes(key))
        : base.personas[persona.id].done;
      const day = typeof e.day === 'number' && e.day >= 7 && e.day <= 14 ? e.day : base.personas[persona.id].day;
      const question =
        e.question === null
          ? null
          : typeof e.question === 'string' && e.question in GUIDED_QUESTIONS
            ? e.question
            : base.personas[persona.id].question;
      personas[persona.id] = {
        path,
        female: persona.female,
        done: [...done],
        day,
        question,
        returnedToMiqat: e.returnedToMiqat === true
      };
    }
  }
  return { activeId, personas };
}

/** Ordered steps applicable to the current pathway (mirrors watchhh.html rules). */
export function getGuidedStepsForPath(path: GuidedPathKey | null): GuidedStepKey[] {
  return GUIDED_STEP_ORDER.filter((key) => {
    if (path === 'tamattu') return true;
    if (key === 'umrah' || key === 'ihram') return false;
    if (path === 'ifrad' && key === 'hady') return false;
    return true;
  });
}

export function getCurrentGuidedStep(state: GuidedPersonaState): GuidedStepKey | null {
  const steps = getGuidedStepsForPath(state.path);
  return steps.find((key) => !state.done.includes(key)) ?? null;
}

export function getActiveGuidedLocation(state: GuidedPersonaState): GuidedLocationKey {
  if (state.done.length > 0) {
    return GUIDED_STEPS[state.done[state.done.length - 1]].location;
  }
  return 'hotel';
}

/** Ihram prohibitions status (mirrors watchhh.html `forbid()`). */
export function getGuidedIhramStatus(state: GuidedPersonaState): 'completed' | 'partial' | 'active' | 'inactive' {
  const has = (key: GuidedStepKey) => state.done.includes(key);
  if (has('ifadah') && has('halq')) return 'completed';
  if (has('halq')) return 'partial';
  const active =
    state.path === 'tamattu'
      ? has('ihram') || (has('ihram0') && !has('umrah'))
      : has('ihram0');
  return active ? 'active' : 'inactive';
}

export interface GuidedMessageInput {
  state: GuidedPersonaState;
  isAr: boolean;
  /** Localized message templates. */
  copy: {
    answeredAll: string;
    nowAt: (place: string, day: number) => string;
    nothingToday: (day: number, title: string) => string;
    requiredNow: (guidance: string) => string;
    afterThat: (title: string) => string;
    completedSteps: (steps: string) => string;
    prohibitionsNow: (list: string) => string;
    prohibitionsAll: (list: string) => string;
    notInIhram: string;
    prohibitionsAfterHalq: string;
  };
}

export function buildGuidedMessage({ state, isAr, copy }: GuidedMessageInput): string {
  if (state.question && GUIDED_QUESTIONS[state.question]) {
    const q = GUIDED_QUESTIONS[state.question].prompt;
    return isAr ? q.ar : q.en;
  }
  const steps = getGuidedStepsForPath(state.path);
  const currentKey = steps.find((key) => !state.done.includes(key)) ?? null;
  if (!currentKey) return copy.answeredAll;

  const step = GUIDED_STEPS[currentKey];
  const currentIndex = steps.indexOf(currentKey);
  const nextKey = currentIndex >= 0 ? steps[currentIndex + 1] : undefined;
  const here = GUIDED_LOCATIONS[getActiveGuidedLocation(state)];
  const lines: string[] = [copy.nowAt(isAr ? here.ar : here.en, state.day)];

  lines.push(
    step.day > state.day
      ? copy.nothingToday(step.day, isAr ? step.title.ar : step.title.en)
      : copy.requiredNow(isAr ? step.guidance.ar : step.guidance.en)
  );

  const prohibition = getGuidedIhramStatus(state);
  if (prohibition === 'active') {
    const base = isAr
      ? 'قص الشعر والأظافر، والطيب، والصيد، وعقد النكاح، والجماع، '
      : 'cutting hair and nails, perfume, hunting, marriage contracts, intimacy, ';
    const extra = state.female
      ? isAr
        ? 'والنقاب والقفازين.'
        : 'and the face veil and gloves.'
      : isAr
        ? 'ولبس المخيط وتغطية الرأس.'
        : 'and wearing stitched clothing or covering the head.';
    lines.push(copy.prohibitionsNow(copy.prohibitionsAll(base + extra)));
  } else if (prohibition === 'partial') {
    lines.push(copy.prohibitionsAfterHalq);
  } else if (prohibition === 'inactive') {
    lines.push(copy.notInIhram);
  }

  if (nextKey) {
    const next = GUIDED_STEPS[nextKey];
    lines.push(copy.afterThat(isAr ? next.title.ar : next.title.en));
  }
  if (state.done.length > 0) {
    const doneLabels = state.done.map((key) => {
      const step = GUIDED_STEPS[key];
      return isAr ? step.title.ar : step.title.en;
    });
    lines.push(copy.completedSteps(doneLabels.join(isAr ? '، ' : ', ')));
  }
  return lines.join('\n');
}

export interface GuidedMapGeometry {
  routePath: string;
  activeLocation: GuidedLocationKey;
  targetLocation: GuidedLocationKey;
}

export function getGuidedMapGeometry(state: GuidedPersonaState): GuidedMapGeometry {
  const steps = getGuidedStepsForPath(state.path);
  const activeLocation = getActiveGuidedLocation(state);
  const currentKey = state.question ? null : getCurrentGuidedStep(state);
  const targetLocation = currentKey ? GUIDED_STEPS[currentKey].location : activeLocation;
  const points: GuidedLocationKey[] = ['hotel', ...(state.path ? steps.map((key) => GUIDED_STEPS[key].location) : [])];
  const routePath = points
    .map((key, index) => {
      const loc = GUIDED_LOCATIONS[key];
      return `${index === 0 ? 'M' : 'L'}${loc.x} ${loc.y}`;
    })
    .join(' ');
  return { routePath, activeLocation, targetLocation };
}
