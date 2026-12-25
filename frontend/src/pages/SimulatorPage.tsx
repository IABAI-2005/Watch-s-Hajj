import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Activity, Play, RotateCcw } from 'lucide-react';
import { ApiError, apiFetch } from '../api/client.ts';

const RESULT_KEYS = [
  'pilgrimCount',
  'emittedCount',
  'ingestedCount',
  'deduplicatedCount',
  'sosTriggered',
  'offRouteTriggered',
  'duplicateRetriesSimulated',
  'elapsedTickMs',
  'totalIngestMs'
] as const;

export function SimulatorPage() {
  const { t, i18n } = useTranslation();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run50 = async () => {
    setRunning(true);
    setError(null);
    try {
      const response = await apiFetch<Record<string, unknown>>('/api/v1/simulation/scenarios/run', {
        method: 'POST',
        body: JSON.stringify({ preset: '50-pilgrim-lossless' })
      });
      setResult(response);
    } catch (cause) {
      if (cause instanceof ApiError) {
        const serverMessage = i18n.language === 'ar' ? cause.messageAr : cause.messageEn;
        setError(`${serverMessage} ${t('simulator.retryHint')}`);
      } else {
        setError(t('simulator.networkError'));
      }
    } finally {
      setRunning(false);
    }
  };

  const resetResult = () => {
    setResult(null);
    setError(null);
  };

  return (
    <div className="simulator-page space-y-5 stagger-enter">
      <div className="page-heading-row">
        <div className="page-heading-copy">
          <span className="page-heading-icon"><Activity size={20} aria-hidden="true" /></span>
          <div>
            <h2>{t('simulator.title')}</h2>
            <p>{t('simulator.description')}</p>
          </div>
        </div>
      </div>

      <section className="simulator-run-panel" aria-labelledby="scenario-title">
        <div className="simulator-run-copy">
          <span className="simulator-run-icon"><Activity size={20} aria-hidden="true" /></span>
          <div>
            <h3 id="scenario-title">{t('simulator.scenarioTitle')}</h3>
            <p>{t('simulator.scenarioDescription')}</p>
          </div>
        </div>
        <button type="button" disabled={running} onClick={() => void run50()} className="simulator-run-button">
          <Play size={16} fill="currentColor" aria-hidden="true" />
          {running ? t('simulator.running') : t('simulator.run50')}
        </button>
      </section>

      {error && (
        <div className="simulator-error" role="alert">
          <div><strong>{t('simulator.errorTitle')}</strong><p>{error}</p></div>
          <button type="button" onClick={() => void run50()} disabled={running} className="simulator-retry-button">
            {t('common.refresh')}
          </button>
        </div>
      )}

      {result && (
        <section className="simulator-results" aria-labelledby="simulation-results-title" aria-live="polite">
          <div className="simulator-results-heading">
            <div><h3 id="simulation-results-title">{t('simulator.summary')}</h3><p>{t('simulator.resultsNote')}</p></div>
            <button type="button" onClick={resetResult} className="simulator-clear-button">
              <RotateCcw size={14} aria-hidden="true" />{t('simulator.clear')}
            </button>
          </div>
          <dl className="simulator-metrics">
            {RESULT_KEYS.map((key) => (
              <div key={key} className="simulator-metric">
                <dt>{t(`simulator.metrics.${key}`)}</dt>
                <dd><bdi dir="ltr">{typeof result[key] === 'number' ? new Intl.NumberFormat(i18n.language).format(result[key] as number) : '—'}</bdi></dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}
