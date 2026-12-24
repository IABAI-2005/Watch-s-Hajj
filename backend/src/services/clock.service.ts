import { SimulationClock, type ClockSpeedMultiplier, type SimulationClockSnapshot } from '@spw/watch-core';
import type { SqliteDb } from '../db/client.ts';
import type { SseBroadcaster } from './sse.ts';

export type ClockTickListener = (simNowMs: number) => void;

export class ClockService {
  private readonly db: SqliteDb;
  private readonly sse: SseBroadcaster;
  private readonly clock: SimulationClock;
  private readonly listeners: ClockTickListener[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastWallMs = Date.now();

  constructor(db: SqliteDb, sse: SseBroadcaster) {
    this.db = db;
    this.sse = sse;
    const row = db
      .prepare('SELECT sim_now_ms, speed_multiplier, is_paused FROM simulation_clock_state WHERE id = 1')
      .get() as { sim_now_ms: number; speed_multiplier: ClockSpeedMultiplier; is_paused: number } | undefined;

    if (row) {
      this.clock = new SimulationClock({
        simNowMs: row.sim_now_ms,
        speedMultiplier: row.speed_multiplier,
        isPaused: row.is_paused === 1
      });
    } else {
      this.clock = new SimulationClock();
      this.persist();
    }
  }

  onTick(listener: ClockTickListener): void {
    this.listeners.push(listener);
  }

  startInterval(intervalMs = 1000): void {
    if (this.timer) return;
    this.lastWallMs = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - this.lastWallMs;
      this.lastWallMs = now;
      if (!this.clock.isPaused) {
        this.clock.tickWallElapsed(elapsed);
        this.persistAndNotify();
      }
    }, intervalMs);
    this.timer.unref?.();
  }

  stopInterval(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  nowMs(): number {
    return this.clock.simNowMs;
  }

  getSnapshot(): SimulationClockSnapshot {
    return this.clock.snapshot();
  }

  update(patch: {
    speedMultiplier?: ClockSpeedMultiplier;
    isPaused?: boolean;
    advanceMs?: number;
  }): SimulationClockSnapshot {
    if (patch.speedMultiplier !== undefined) {
      this.clock.setSpeed(patch.speedMultiplier);
    }
    if (patch.isPaused !== undefined) {
      if (patch.isPaused) this.clock.pause();
      else this.clock.resume();
    }
    if (patch.advanceMs !== undefined && patch.advanceMs > 0) {
      this.clock.advanceBy(patch.advanceMs);
    }
    this.persistAndNotify();
    return this.clock.snapshot();
  }

  private persist(): void {
    const snap = this.clock.snapshot();
    this.db
      .prepare(`
        INSERT INTO simulation_clock_state (id, sim_now_ms, speed_multiplier, is_paused, updated_at)
        VALUES (1, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          sim_now_ms = excluded.sim_now_ms,
          speed_multiplier = excluded.speed_multiplier,
          is_paused = excluded.is_paused,
          updated_at = excluded.updated_at
      `)
      .run(snap.simNowMs, snap.speedMultiplier, snap.isPaused ? 1 : 0, new Date().toISOString());
  }

  private persistAndNotify(): void {
    this.persist();
    const snap = this.clock.snapshot();
    for (const listener of this.listeners) {
      listener(snap.simNowMs);
    }
    this.sse.broadcast('clock_tick', snap);
  }
}
