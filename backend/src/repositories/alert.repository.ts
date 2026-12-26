import crypto from 'node:crypto';
import type { SqliteDb } from '../db/client.ts';

export type AlertType = 'sos' | 'off_route' | 'low_battery' | 'lost_connection';
export type AlertStatus = 'active' | 'acknowledged' | 'escalated' | 'resolved' | 'false_alarm' | 'auto_cleared';
export type Tier1RoutingMode = 'supervisor_only' | 'hotel_only' | 'co_tier1' | 'tier2_fallback';

export interface AlertRow {
  id: string;
  type: AlertType;
  status: AlertStatus;
  watch_id: string;
  assignment_id: string | null;
  pilgrim_id: string;
  hotel_id: string | null;
  group_id: string;
  tier1_routing_mode: Tier1RoutingMode;
  owner_user_id: string | null;
  owner_role: string | null;
  opened_sim_ms: number;
  acknowledged_sim_ms: number | null;
  escalated_sim_ms: number | null;
  last_reflagged_sim_ms: number | null;
  closed_sim_ms: number | null;
  closed_by_user_id: string | null;
  closure_reason: string | null;
  fallback_to_tier2_reason: string | null;
  last_lat: number | null;
  last_lon: number | null;
  device_pressed_at_ms: number | null;
  is_late_sos: number;
}

export class AlertRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findOpenByWatchAndType(watchId: string, type: AlertType): AlertRow | undefined {
    return this.db
      .prepare(`
        SELECT * FROM alerts
        WHERE watch_id = ? AND type = ? AND status IN ('active', 'acknowledged', 'escalated')
        LIMIT 1
      `)
      .get(watchId, type) as unknown as AlertRow | undefined;
  }

  findById(alertId: string): AlertRow | undefined {
    return this.db
      .prepare(`
        SELECT a.*
        FROM alerts a
        LEFT JOIN hotels h ON h.id = a.hotel_id
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.id = a.assignment_id
        WHERE a.id = ?
      `)
      .get(alertId) as unknown as AlertRow | undefined;
  }

  create(input: {
    type: AlertType;
    watchId: string;
    assignmentId: string | null;
    pilgrimId: string;
    hotelId: string | null;
    groupId: string;
    tier1RoutingMode: Tier1RoutingMode;
    fallbackReason: string | null;
    lat: number | null;
    lon: number | null;
    simNowMs: number;
    devicePressedAtMs?: number | null;
    isLateSos?: boolean;
  }): AlertRow {
    const id = `ALT-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(`
        INSERT INTO alerts (
          id, type, status, watch_id, assignment_id, pilgrim_id, hotel_id, group_id,
          tier1_routing_mode, owner_user_id, owner_role, opened_sim_ms,
          fallback_to_tier2_reason, last_lat, last_lon, device_pressed_at_ms, is_late_sos
        ) VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        input.type,
        input.watchId,
        input.assignmentId,
        input.pilgrimId,
        input.hotelId,
        input.groupId,
        input.tier1RoutingMode,
        input.simNowMs,
        input.fallbackReason,
        input.lat,
        input.lon,
        input.devicePressedAtMs ?? null,
        input.isLateSos ? 1 : 0
      );
    return this.findById(id)!;
  }

  appendEvent(input: {
    alertId: string;
    eventType: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    lat?: number | null;
    lon?: number | null;
    note?: string | null;
    simNowMs: number;
  }): void {
    this.db
      .prepare(`
        INSERT INTO alert_events (
          alert_id, event_type, actor_user_id, actor_role, lat, lon, note, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.alertId,
        input.eventType,
        input.actorUserId ?? null,
        input.actorRole ?? null,
        input.lat ?? null,
        input.lon ?? null,
        input.note ?? null,
        input.simNowMs,
        new Date().toISOString()
      );
  }

  listEvents(alertId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare('SELECT * FROM alert_events WHERE alert_id = ? ORDER BY id ASC')
      .all(alertId) as Array<Record<string, unknown>>;
  }

  listAllWithJoins(): AlertRow[] {
    return this.db
      .prepare(`
        SELECT a.*
        FROM alerts a
        LEFT JOIN hotels h ON h.id = a.hotel_id
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.id = a.assignment_id
        ORDER BY a.opened_sim_ms DESC
      `)
      .all() as unknown as AlertRow[];
  }

  listForGroups(groupIds: string[]): AlertRow[] {
    if (groupIds.length === 0) return [];
    const ph = groupIds.map(() => '?').join(',');
    return this.db
      .prepare(`
        SELECT a.*
        FROM alerts a
        LEFT JOIN hotels h ON h.id = a.hotel_id
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.id = a.assignment_id
        WHERE a.group_id IN (${ph})
        ORDER BY a.opened_sim_ms DESC
      `)
      .all(...groupIds) as unknown as AlertRow[];
  }

  listForHotel(hotelId: string): AlertRow[] {
    return this.db
      .prepare(`
        SELECT a.*
        FROM alerts a
        JOIN hotel_stays hs ON hs.pilgrim_id = a.pilgrim_id
          AND hs.hotel_id = ? AND hs.hotel_view_active = 1
        WHERE a.hotel_id = ?
        ORDER BY a.opened_sim_ms DESC
      `)
      .all(hotelId, hotelId) as unknown as AlertRow[];
  }
}
