export type ClockSpeedMultiplier = 1 | 10 | 60;

export interface SimulationClockSnapshot {
  simNowMs: number;
  speedMultiplier: ClockSpeedMultiplier;
  isPaused: boolean;
}

/**
 * Deterministic virtual clock shared identically across Virtual Watch UI and
 * Scenario Simulator / backend timer evaluation (D-034, D-039).
 */
export class SimulationClock {
  private _simNowMs: number;
  private _speedMultiplier: ClockSpeedMultiplier;
  private _isPaused: boolean;

  constructor(initial: Partial<SimulationClockSnapshot> = {}) {
    this._simNowMs = initial.simNowMs ?? Date.UTC(2026, 5, 1, 6, 0, 0);
    this._speedMultiplier = initial.speedMultiplier ?? 1;
    this._isPaused = initial.isPaused ?? false;
  }

  get simNowMs(): number {
    return this._simNowMs;
  }

  get speedMultiplier(): ClockSpeedMultiplier {
    return this._speedMultiplier;
  }

  get isPaused(): boolean {
    return this._isPaused;
  }

  setSpeed(speedMultiplier: ClockSpeedMultiplier): void {
    this._speedMultiplier = speedMultiplier;
  }

  pause(): void {
    this._isPaused = true;
  }

  resume(): void {
    this._isPaused = false;
  }

  sync(snapshot: SimulationClockSnapshot): void {
    this._simNowMs = snapshot.simNowMs;
    this._speedMultiplier = snapshot.speedMultiplier;
    this._isPaused = snapshot.isPaused;
  }

  advanceBy(simDeltaMs: number): number {
    if (simDeltaMs < 0) {
      throw new Error('SimulationClock cannot move backwards');
    }
    this._simNowMs += Math.round(simDeltaMs);
    return this._simNowMs;
  }

  tickWallElapsed(wallElapsedMs: number): number {
    if (this._isPaused || wallElapsedMs <= 0) {
      return this._simNowMs;
    }
    return this.advanceBy(wallElapsedMs * this._speedMultiplier);
  }

  snapshot(): SimulationClockSnapshot {
    return {
      simNowMs: this._simNowMs,
      speedMultiplier: this._speedMultiplier,
      isPaused: this._isPaused
    };
  }
}
