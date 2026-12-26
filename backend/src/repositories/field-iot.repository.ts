import type { SqliteDb } from '../db/client.ts';

export interface FieldIoTEventRow {
  id: number;
  watch_id: string;
  journey_id: string | null;
  pilgrim_id: string | null;
  client_event_id: string;
  state_epoch: number;
  event_type:
    | 'stage_summary'
    | 'guide_referral'
    | 'ritual_sequence_conflict'
    | 'confirmation_reversal_notice'
    | 'operational_sync_ack'
    | 'pilgrim_lost'
    | 'pilgrim_exhausted'
    | 'pilgrim_need_help'
    | 'pilgrim_finished';
  compact_payload_json: string;
  sim_timestamp_ms: number;
  ingested_wall_at: string;
  recorded_at_ms: number | null;
  gps_timestamp_ms: number | null;
}

export class FieldIoTRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findByClientEvent(watchId: string, clientEventId: string): FieldIoTEventRow | undefined {
    return this.db
      .prepare('SELECT * FROM field_iot_events WHERE watch_id = ? AND client_event_id = ? LIMIT 1')
      .get(watchId, clientEventId) as FieldIoTEventRow | undefined;
  }

  insert(input: {
    watchId: string;
    journeyId: string | null;
    pilgrimId: string | null;
    clientEventId: string;
    stateEpoch: number;
    eventType: FieldIoTEventRow['event_type'];
    compactPayload: Record<string, unknown>;
    simTimestampMs: number;
    recordedAtMs?: number | null;
    gpsTimestampMs?: number | null;
  }): { inserted: boolean; row: FieldIoTEventRow } {
    const existing = this.findByClientEvent(input.watchId, input.clientEventId);
    if (existing) {
      return { inserted: false, row: existing };
    }
    this.db
      .prepare(`
        INSERT INTO field_iot_events (
          watch_id, journey_id, pilgrim_id, client_event_id, state_epoch,
          event_type, compact_payload_json, sim_timestamp_ms, ingested_wall_at,
          recorded_at_ms, gps_timestamp_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.watchId,
        input.journeyId,
        input.pilgrimId,
        input.clientEventId,
        input.stateEpoch,
        input.eventType,
        JSON.stringify(input.compactPayload),
        input.simTimestampMs,
        new Date().toISOString(),
        typeof input.recordedAtMs === 'number' && Number.isFinite(input.recordedAtMs)
          ? input.recordedAtMs
          : input.simTimestampMs,
        typeof input.gpsTimestampMs === 'number' && Number.isFinite(input.gpsTimestampMs)
          ? input.gpsTimestampMs
          : null
      );
    return { inserted: true, row: this.findByClientEvent(input.watchId, input.clientEventId)! };
  }
}
