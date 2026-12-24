import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ListChecks,
  MapPinned,
  ShieldAlert,
  Volume2
} from 'lucide-react';
import {
  buildGuidedMessage,
  createInitialGuidedState,
  getCurrentGuidedStep,
  getGuidedIhramStatus,
  getGuidedMapGeometry,
  getGuidedStepsForPath,
  GUIDED_ISSUES,
  GUIDED_LOCATIONS,
  GUIDED_PERSONAS,
  GUIDED_QUESTIONS,
  GUIDED_STEPS,
  sanitizeGuidedState,
  type GuidedLocationKey,
  type GuidedPathKey,
  type GuidedPersonaState,
  type GuidedStateSnapshot,
  type GuidedStepKey
} from '../data/guidedPilgrim.ts';

const STORAGE_KEY = 'spw_guided_pilgrim_v1';

function loadGuidedSnapshot(): GuidedStateSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return sanitizeGuidedState(JSON.parse(raw));
  } catch {
    // ignore storage errors
  }
  return createInitialGuidedState();
}

export function GuidedPilgrimJourney({
  onSpeak
}: {
  /** Speaks Arabic guidance through the watch's voice pipeline, with English fallback copy. */
  onSpeak: (arabicText: string, englishFallback?: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === 'ar';
  const [snapshot, setSnapshot] = useState<GuidedStateSnapshot>(() => loadGuidedSnapshot());
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // ignore storage errors
    }
  }, [snapshot]);

  const activePersona = GUIDED_PERSONAS.find((p) => p.id === snapshot.activeId) ?? GUIDED_PERSONAS[0];
  const activeState = snapshot.personas[activePersona.id];

  const buildCopy = (translator: typeof t) => ({
    answeredAll: String(translator('watch.guided.answeredAll')),
    nowAt: (place: string, day: number) => String(translator('watch.guided.nowAt', { place, day })),
    nothingToday: (day: number, title: string) => String(translator('watch.guided.nothingToday', { day, title })),
    requiredNow: (guidance: string) => String(translator('watch.guided.requiredNow', { guidance })),
    afterThat: (title: string) => String(translator('watch.guided.afterThat', { title })),
    completedSteps: (steps: string) => String(translator('watch.guided.completedSteps', { steps })),
    prohibitionsNow: (list: string) => String(translator('watch.guided.prohibitionsNow', { list })),
    prohibitionsAll: (list: string) => String(translator('watch.guided.prohibitionsAll', { list })),
    notInIhram: String(translator('watch.guided.notInIhram')),
    prohibitionsAfterHalq: String(translator('watch.guided.prohibitionsAfterHalq'))
  });

  const copy = useMemo(() => buildCopy(t), [t]);
  const englishT = useMemo(() => i18n.getFixedT('en'), [i18n]);
  const englishCopy = useMemo(() => buildCopy(englishT), [englishT]);
  const arabicT = useMemo(() => i18n.getFixedT('ar'), [i18n]);
  const arabicCopy = useMemo(() => buildCopy(arabicT), [arabicT]);
  const message = buildGuidedMessage({ state: activeState, isAr, copy });

  // The watch narrates in Arabic when an Arabic voice exists; the English copy is passed
  // as a temporary fallback for browsers where no Arabic voice is installed.
  const speakGuided = (state: GuidedPersonaState, extra?: { ar: string; en: string }) => {
    const arabicMessage = buildGuidedMessage({ state, isAr: true, copy: arabicCopy });
    const englishMessage = buildGuidedMessage({ state, isAr: false, copy: englishCopy });
    const disclaimerAr = String(arabicT('watch.guided.draftNote'));
    const disclaimerEn = String(englishT('watch.guided.draftNote'));
    if (extra) {
      onSpeak(
        `إرشاد تجريبي غير معتمد. ${extra.ar} ${disclaimerAr}`,
        `Unapproved draft guidance. ${extra.en} ${disclaimerEn}`
      );
      return;
    }
    onSpeak(`إرشاد تجريبي غير معتمد. ${arabicMessage}`, `Unapproved draft guidance. ${englishMessage}`);
  };
  const steps = getGuidedStepsForPath(activeState.path);
  const currentKey = getCurrentGuidedStep(activeState);
  const currentStep = currentKey ? GUIDED_STEPS[currentKey] : null;
  const geometry = getGuidedMapGeometry(activeState);
  const hereLoc = GUIDED_LOCATIONS[geometry.activeLocation];
  const targetLoc = GUIDED_LOCATIONS[geometry.targetLocation];
  const ihramStatus = getGuidedIhramStatus(activeState);

  const prohibitionText = useMemo(() => {
    if (ihramStatus === 'active') {
      const base = isAr
        ? 'قص الشعر والأظافر، والطيب، والصيد، وعقد النكاح، والجماع، '
        : 'cutting hair and nails, perfume, hunting, marriage contracts, intimacy, ';
      const extra = activeState.female
        ? isAr
          ? 'والنقاب والقفازين.'
          : 'and the face veil and gloves.'
        : isAr
          ? 'ولبس المخيط وتغطية الرأس.'
          : 'and wearing stitched clothing or covering the head.';
      return copy.prohibitionsNow(copy.prohibitionsAll(base + extra));
    }
    if (ihramStatus === 'partial') return copy.prohibitionsAfterHalq;
    if (ihramStatus === 'inactive') return copy.notInIhram;
    return '';
  }, [ihramStatus, activeState.female, isAr, copy]);

  const commit = (personaId: string, nextState: GuidedPersonaState, speak: boolean) => {
    const nextSnapshot: GuidedStateSnapshot = {
      ...snapshot,
      activeId: personaId,
      personas: { ...snapshot.personas, [personaId]: nextState }
    };
    setSnapshot(nextSnapshot);
    if (speak) {
      speakGuided(nextState);
    }
  };

  const selectPersona = (personaId: string) => {
    const nextState = snapshot.personas[personaId];
    setIssuesOpen(false);
    setSelectedIssueId(null);
    setSnapshot({ ...snapshot, activeId: personaId });
    speakGuided(nextState);
  };

  const answerQuestion = (nextValue: string) => {
    let updated: GuidedPersonaState = { ...activeState, done: [...activeState.done] };
    if (nextValue === 'back') {
      updated = { ...updated, done: ['ihram0'], returnedToMiqat: true, question: 'nusuk' };
    } else if (GUIDED_QUESTIONS[nextValue]) {
      updated = { ...updated, question: nextValue };
    } else {
      const nextPath = nextValue as GuidedPathKey;
      updated = { ...updated, path: nextPath, question: null };
      if (nextPath === 'tamattu' && !updated.returnedToMiqat) updated.done = [];
      if (nextPath !== 'tamattu' && updated.done.length === 0) updated.day = 7;
    }
    commit(activePersona.id, updated, true);
  };

  const markCurrentDone = () => {
    if (!currentKey) return;
    const nextDone: GuidedStepKey[] = [...activeState.done, currentKey];
    commit(activePersona.id, { ...activeState, done: nextDone }, true);
  };

  const advanceDay = () => {
    commit(activePersona.id, { ...activeState, day: Math.min(activeState.day + 1, 14) }, true);
  };

  const question = activeState.question ? GUIDED_QUESTIONS[activeState.question] : null;
  const stepStatus = (key: GuidedStepKey): 'done' | 'current' | 'upcoming' => {
    if (activeState.done.includes(key)) return 'done';
    if (key === currentKey) return 'current';
    return 'upcoming';
  };
  const statusLabel = (status: 'done' | 'current' | 'upcoming') =>
    String(t(`watch.guided.step_${status}`));
  const selectedIssue = GUIDED_ISSUES.find((issue) => issue.id === selectedIssueId) ?? null;
  const Chevron = isAr ? ChevronLeft : ChevronRight;

  return (
    <section data-testid="guided-journey" className="guided-card" aria-labelledby="guided-title">
      <header className="guided-head">
        <div className="guided-head-copy">
          <span className="guided-eyebrow">
            <MapPinned size={15} aria-hidden="true" />
            {String(t('watch.guided.eyebrow'))}
          </span>
          <h3 id="guided-title">{String(t('watch.guided.title'))}</h3>
          <p>{String(t('watch.guided.subtitle'))}</p>
        </div>
        <span className="guided-draft-badge">
          <ShieldAlert size={14} aria-hidden="true" />
          {String(t('watch.guided.draftBadge'))}
        </span>
      </header>

      <div className="guided-personas" role="group" aria-label={String(t('watch.guided.personaLabel'))}>
        {GUIDED_PERSONAS.map((persona) => (
          <button
            key={persona.id}
            type="button"
            data-testid={`guided-persona-${persona.id}`}
            aria-pressed={persona.id === activePersona.id}
            onClick={() => selectPersona(persona.id)}
            className={`guided-persona-btn ${persona.id === activePersona.id ? 'is-active' : ''}`}
          >
            <span className="guided-persona-avatar" aria-hidden="true">
              {(isAr ? persona.label.ar : persona.label.en).slice(0, 1)}
            </span>
            <span>{isAr ? persona.label.ar : persona.label.en}</span>
          </button>
        ))}
      </div>

      <div className="guided-stage">
        <div className="guided-map-panel">
          <div className="guided-map-head">
            <span className="guided-map-place">
              <MapPinned size={14} aria-hidden="true" />
              {isAr ? hereLoc.ar : hereLoc.en}
            </span>
            <span className="guided-day-chip">
              {String(t('watch.guided.dayLabel', { day: activeState.day }))}
            </span>
          </div>
          <svg
            data-testid="guided-map"
            className="guided-map"
            viewBox="0 0 340 155"
            role="img"
            aria-label={String(t('watch.guided.mapAria'))}
          >
            <path key={`${activePersona.id}-${String(activeState.path)}`} className="guided-route" d={geometry.routePath} />
            {(Object.keys(GUIDED_LOCATIONS) as GuidedLocationKey[]).map((locKey) => {
              const loc = GUIDED_LOCATIONS[locKey];
              const isActive = locKey === geometry.targetLocation;
              return (
                <g key={locKey}>
                  <circle
                    className={`guided-stop ${isActive ? 'is-target' : ''}`}
                    cx={loc.x}
                    cy={loc.y}
                    r={isActive ? 6 : 4.5}
                  />
                  <text className="guided-stop-label" x={loc.x} y={loc.y + 20}>
                    {isAr ? loc.ar : loc.en}
                  </text>
                </g>
              );
            })}
            <circle className="guided-ring" cx={targetLoc.x} cy={targetLoc.y} r={12} />
            <circle
              className="guided-me"
              r={7.5}
              style={{ transform: `translate(${hereLoc.x}px, ${hereLoc.y}px)` }}
            />
          </svg>
          {prohibitionText && (
            <div className={`guided-ihram-note is-${ihramStatus}`}>
              <ShieldAlert size={14} aria-hidden="true" />
              <span>{prohibitionText}</span>
            </div>
          )}
        </div>

        <div className="guided-message-panel">
          <div className="guided-step-kicker">
            <span className="guided-step-title">
              <span
                key={question ? `q-${question.key}` : currentStep ? currentStep.key : 'done'}
                className="guided-step-title-text"
              >
                {question
                  ? String(t('watch.guided.questionTitle'))
                  : currentStep
                    ? isAr
                      ? currentStep.title.ar
                      : currentStep.title.en
                    : String(t('watch.guided.completedTitle'))}
              </span>
            </span>
            {currentStep && (
              <span className="guided-step-day">
                {String(t('watch.guided.dayChip', { day: currentStep.day }))}
              </span>
            )}
          </div>

          <p data-testid="guided-message" className="guided-message" aria-live="polite">
            <span key={message} className="guided-message-text">{message}</span>
          </p>

          <div className="guided-actions">
            <button
              type="button"
              data-testid="guided-ask-btn"
              className="guided-btn guided-btn--primary"
              onClick={() => speakGuided(activeState)}
            >
              <Volume2 size={17} aria-hidden="true" />
              {String(t('watch.guided.askNow'))}
            </button>

            {question ? (
              <div className="guided-options">
                {question.options.map((option) => (
                  <button
                    key={option.next}
                    type="button"
                    data-testid={`guided-q-${option.next}`}
                    className="guided-btn"
                    onClick={() => answerQuestion(option.next)}
                  >
                    {isAr ? option.label.ar : option.label.en}
                    <Chevron size={15} aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : currentStep && currentStep.day > activeState.day ? (
              <button
                type="button"
                data-testid="guided-next-day-btn"
                className="guided-btn"
                onClick={advanceDay}
              >
                {String(t('watch.guided.nextDay'))}
              </button>
            ) : currentStep ? (
              <>
                <button
                  type="button"
                  data-testid="guided-complete-btn"
                  className="guided-btn guided-btn--done"
                  onClick={markCurrentDone}
                >
                  <Check size={17} aria-hidden="true" />
                  {String(t('watch.guided.markDone'))}
                </button>
                <button
                  type="button"
                  data-testid="guided-not-sure-btn"
                  className="guided-btn"
                  onClick={() =>
                    speakGuided(activeState, {
                      ar: String(arabicT('watch.guided.notSureMessage')),
                      en: String(englishT('watch.guided.notSureMessage'))
                    })
                  }
                >
                  <CircleHelp size={16} aria-hidden="true" />
                  {String(t('watch.guided.notSure'))}
                </button>
              </>
            ) : null}

            <button
              type="button"
              data-testid="guided-issues-btn"
              aria-expanded={issuesOpen}
              className={`guided-btn guided-btn--ghost ${issuesOpen ? 'is-active' : ''}`}
              onClick={() => {
                setIssuesOpen((open) => !open);
                setSelectedIssueId(null);
              }}
            >
              <ListChecks size={16} aria-hidden="true" />
              {String(t('watch.guided.issuesTitle'))}
            </button>
          </div>
        </div>
      </div>

      {issuesOpen && (
        <div className="guided-issues" data-testid="guided-issues-panel">
          <p className="guided-issues-hint">
            <AlertTriangle size={14} aria-hidden="true" />
            {String(t('watch.guided.issuesHint'))}
          </p>
          <div className="guided-issues-grid">
            {GUIDED_ISSUES.map((issue) => (
              <button
                key={issue.id}
                type="button"
                data-testid={`guided-issue-${issue.id}`}
                aria-pressed={selectedIssueId === issue.id}
                className={`guided-issue-btn ${selectedIssueId === issue.id ? 'is-active' : ''}`}
                onClick={() => {
                  setSelectedIssueId(issue.id);
                  onSpeak(
                    `إرشاد تجريبي غير معتمد. ${issue.answer.ar} ${String(arabicT('watch.guided.issuesHint'))}`,
                    `Unapproved draft guidance. ${issue.answer.en} ${String(englishT('watch.guided.issuesHint'))}`
                  );
                }}
              >
                {isAr ? issue.label.ar : issue.label.en}
              </button>
            ))}
          </div>
          {selectedIssue && (
            <p className="guided-issue-answer" role="note">
              <strong>{isAr ? selectedIssue.label.ar : selectedIssue.label.en}:</strong>{' '}
              {isAr ? selectedIssue.answer.ar : selectedIssue.answer.en}
            </p>
          )}
          <button
            type="button"
            data-testid="guided-issues-back"
            className="guided-btn guided-btn--ghost"
            onClick={() => {
              setIssuesOpen(false);
              setSelectedIssueId(null);
            }}
          >
            {String(t('watch.guided.issuesBack'))}
          </button>
        </div>
      )}

      <div className="guided-progress-wrap">
        <span className="guided-progress-title">
          {String(t('watch.guided.stepProgress'))} ({activeState.done.filter((k) => steps.includes(k)).length}/{steps.length})
        </span>
        <ol className="guided-stepper">
          {steps.map((key, index) => {
            const step = GUIDED_STEPS[key];
            const status = stepStatus(key);
            return (
              <li key={key} className={`guided-step is-${status}`} title={statusLabel(status)}>
                <span className="guided-step-dot" aria-hidden="true">
                  {status === 'done' ? <Check size={12} /> : index + 1}
                </span>
                <span className="guided-step-name">{isAr ? step.title.ar : step.title.en}</span>
                <span className="guided-step-meta">
                  {String(t('watch.guided.dayChip', { day: step.day }))}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <p className="guided-draft-note">{String(t('watch.guided.draftNote'))}</p>
    </section>
  );
}
