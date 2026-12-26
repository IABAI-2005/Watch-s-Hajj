import type { LoRaPayload } from '@spw/watch-core';
import type { SqliteDb } from '../db/client.ts';

export interface TelemetryInsertInput {
  payload: LoRaPayload;
  assignmentId: string | null;
  pilgrimId: string | null;
}

export class TelemetryRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  insertIdempotent(input: TelemetryInsertInput): { inserted: boolean; id: number | null } {
    const p = input.payload;
    const res = this.db
      .prepare(`
        INSERT OR IGNORE INTO telemetry_events (
          watch_id, assignment_id, pilgrim_id, client_event_id, command_id, seq, state_epoch,
          lat, lon, battery_pct, connection_status, route_status, event_type,
          sim_timestamp_ms, ingested_wall_at, recorded_at_ms, gps_timestamp_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        p.watchId,
        input.assignmentId,
        input.pilgrimId,
        p.clientEventId,
        p.commandId ?? null,
        p.seq,
        p.stateEpoch,
        p.lat,
        p.lon,
        p.batteryPct,
        p.connectionStatus,
        p.routeStatus,
        p.eventType,
        p.simTimestampMs,
        new Date().toISOString(),
        typeof p.recordedAtMs === 'number' && Number.isFinite(p.recordedAtMs) ? p.recordedAtMs : p.simTimestampMs,
        typeof p.gpsTimestampMs === 'number' && Number.isFinite(p.gpsTimestampMs) ? p.gpsTimestampMs : null
      );
    const changes = Number(res.changes);
    return {
      inserted: changes > 0,
      id: changes > 0 ? Number(res.lastInsertRowid) : null
    };
  }

  listByPilgrimId(pilgrimId: string, limit = 500): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT t.*
        FROM telemetry_events t
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.id = t.assignment_id
        WHERE t.pilgrim_id = ?
        ORDER BY t.sim_timestamp_ms DESC, t.id DESC
        LIMIT ?
      `)
      .all(pilgrimId, Math.min(limit, 2000)) as Array<Record<string, unknown>>;
  }
}
