import { randomUUID } from 'node:crypto';
import { buildFiftyPilgrimScenario } from '@spw/watch-core';
import type { SqliteDb } from '../db/client.ts';
import type { CommandService } from './command.service.ts';
import type { ClockService } from './clock.service.ts';
import type { TimerService } from './timer.service.ts';

export class SimulationService {
  private readonly db: SqliteDb;
  private readonly commandService: CommandService;
  private readonly clockService: ClockService;
  private readonly timerService: TimerService;

  constructor(
    db: SqliteDb,
    commandService: CommandService,
    clockService: ClockService,
    timerService: TimerService
  ) {
    this.db = db;
    this.commandService = commandService;
    this.clockService = clockService;
    this.timerService = timerService;
  }

  runFiftyPilgrimScenario() {
    const baseMs = this.clockService.nowMs();
    const scenario = buildFiftyPilgrimScenario(baseMs);
    const runId = randomUUID();
    let ingested = 0;
    let deduplicated = 0;

    const startWall = performance.now();
    for (const pkt of scenario.emittedPackets) {
      const watch = this.db.prepare('SELECT state_epoch FROM watches WHERE id = ?').get(pkt.watchId) as
        | { state_epoch: number }
        | undefined;
      if (!watch) throw new Error(`Scenario watch ${pkt.watchId} is missing from the demo database.`);

      // This server-generated scenario is a fresh run, not a stale browser packet.
      // Use current epochs after a previous lifecycle reset and a unique event namespace
      // so retries within this run deduplicate while later runs remain reproducible.
      const resp = this.commandService.ingestUplink({
        ...pkt,
        clientEventId: `scenario:${runId}:${pkt.clientEventId}`,
        stateEpoch: watch.state_epoch
      });
      if (resp.deduplicated) deduplicated++;
      else ingested++;
    }
    this.timerService.evaluate(baseMs + 95_000);
    const totalIngestMs = performance.now() - startWall;

    return {
      pilgrimCount: scenario.pilgrimCount,
      emittedCount: scenario.emittedPackets.length,
      ingestedCount: ingested,
      deduplicatedCount: deduplicated,
      sosTriggered: scenario.sosCount,
      offRouteTriggered: scenario.offRouteCount,
      duplicateRetriesSimulated: scenario.duplicateRetryCount,
      elapsedTickMs: Number(scenario.elapsedTickMs.toFixed(2)),
      totalIngestMs: Number(totalIngestMs.toFixed(2))
    };
  }
}
