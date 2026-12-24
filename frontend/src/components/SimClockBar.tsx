import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Pause, Play, FastForward, ChevronDown, ChevronUp } from 'lucide-react';
import { apiFetch, type UserRole } from '../api/client.ts';

export interface ClockState {
  simNowMs: number;
  speedMultiplier: 1 | 10 | 60;
  isPaused: boolean;
}

export function SimClockBar({
  clock,
  role,
  onChange
}: {
  clock: ClockState | null;
  role: UserRole;
  onChange: (next: ClockState) => void;
}) {
  const { t } = useTranslation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [error, setError] = useState(false);
  const canControl = role === 'operations_room_operator' || role === 'system_admin';

  if (!clock) return null;

  const update = async (patch: { speedMultiplier?: 1 | 10 | 60; isPaused?: boolean; advanceMs?: number }) => {
    setError(false);
    try {
      const next = await apiFetch<ClockState>('/api/v1/simulation/clock', {
        method: 'POST',
        body: JSON.stringify(patch)
      });
      onChange(next);
    } catch {
      setError(true);
    }
  };

  const formatted = new Date(clock.simNowMs).toISOString().replace('T', ' ').slice(0, 19) + 'Z';

  return (
    <div data-testid="sim-clock-bar" className="sim-clock-bar">
      <div className="sim-clock-current">
        <Clock className="sim-clock-icon" aria-hidden="true" />
        <span className="sim-clock-label">{t('clock.label')}</span>
        <bdi dir="ltr" className="sim-clock-time">{formatted}</bdi>
        <span className={`sim-clock-speed ${clock.isPaused ? 'is-paused' : ''}`}>
          {clock.isPaused ? t('clock.paused') : `${clock.speedMultiplier}×`}
        </span>
      </div>

      {canControl ? (
        <>
          <button
            type="button"
            className="sim-clock-mobile-toggle"
            aria-expanded={mobileOpen}
            aria-controls="sim-clock-controls"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {mobileOpen ? t('clock.hideControls') : t('clock.showControls')}
          </button>
          <div id="sim-clock-controls" className={`sim-clock-controls ${mobileOpen ? 'is-open' : ''}`}>
            <button
              type="button"
              onClick={() => void update({ isPaused: !clock.isPaused })}
              className="clock-control-button"
            >
              {clock.isPaused ? <Play size={13} /> : <Pause size={13} />}
              {clock.isPaused ? t('clock.resume') : t('clock.pause')}
            </button>
            {([1, 10, 60] as const).map((speed) => (
              <button
                key={speed}
                type="button"
                onClick={() => void update({ speedMultiplier: speed })}
                aria-pressed={clock.speedMultiplier === speed}
                className={`clock-control-button clock-speed-button ${clock.speedMultiplier === speed ? 'is-selected' : ''}`}
              >
                {speed}×
              </button>
            ))}
            <button type="button" onClick={() => void update({ advanceMs: 60_000 })} className="clock-control-button">
              <FastForward size={13} />{t('clock.step1m')}
            </button>
            <button type="button" onClick={() => void update({ advanceMs: 5 * 60_000 })} className="clock-control-button">{t('clock.step5m')}</button>
            <button type="button" onClick={() => void update({ advanceMs: 86_400_000 })} className="clock-control-button">{t('clock.step1d')}</button>
          </div>
        </>
      ) : (
        <span className="sim-clock-readonly">{t('clock.readOnly')}</span>
      )}
      {error && <span className="sim-clock-error" role="alert">{t('clock.updateError')}</span>}
    </div>
  );
}
