import type { SqliteDb } from '../db/client.ts';

export type JourneyAlertType = 'guide_referral' | 'ritual_sequence_conflict';
export type JourneyAlertStatus = 'active' | 'acknowledged' | 'escalated' | 'disposed';
export type JourneyDispositionKind = 'resolved_with_assistance' | 'handed_over' | 'unresolved_escalated';
export type PresetHelpType = 'pilgrim_lost' | 'pilgrim_exhausted' | 'pilgrim_need_help';
export type JourneyTier1RoutingMode = 'supervisor_only' | 'hotel_only' | 'co_tier1' | 'tier2_fallback';

export interface JourneyAlertRow {
  id: string;
  type: JourneyAlertType;
  status: JourneyAlertStatus;
  watch_id: string;
  journey_id: string | null;
  pilgrim_id: string;
  hotel_id: string | null;
  hotel_view_active: number;
  group_id: string;
  compact_summary_en: string;
  compact_summary_ar: string;
  owner_user_id: string | null;
  owner_role: string | null;
  opened_sim_ms: number;
  acknowledged_sim_ms: number | null;
  escalated_sim_ms: number | null;
  closed_sim_ms: number | null;
  preset_help_type: PresetHelpType | null;
  recorded_at_ms: number | null;
  escalation_timeout_minutes: number | null;
  tier1_routing_mode: JourneyTier1RoutingMode | null;
}

export class JourneyAlertRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findById(id: string): JourneyAlertRow | undefined {
    return this.db
      .prepare('SELECT * FROM journey_alerts WHERE id = ?')
      .get(id) as JourneyAlertRow | undefined;
  }

  create(input: {
    id: string;
    type: JourneyAlertType;
    watchId: string;
    journeyId: string | null;
    pilgrimId: string;
    hotelId: string | null;
    hotelViewActive: number;
    groupId: string;
    compactSummaryEn: string;
    compactSummaryAr: string;
    openedSimMs: number;
    presetHelpType?: PresetHelpType | null;
    recordedAtMs?: number | null;
    escalationTimeoutMinutes?: number | null;
    tier1RoutingMode?: JourneyTier1RoutingMode | null;
  }): JourneyAlertRow {
    this.db
      .prepare(`
        INSERT INTO journey_alerts (
          id, type, status, watch_id, journey_id, pilgrim_id, hotel_id, hotel_view_active,
          group_id, compact_summary_en, compact_summary_ar, opened_sim_ms,
          preset_help_type, recorded_at_ms, escalation_timeout_minutes, tier1_routing_mode
        ) VALUES (?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id,
        input.type,
        input.watchId,
        input.journeyId,
        input.pilgrimId,
        input.hotelId,
        input.hotelViewActive,
        input.groupId,
        input.compactSummaryEn,
        input.compactSummaryAr,
        input.openedSimMs,
        input.presetHelpType ?? null,
        typeof input.recordedAtMs === 'number' && Number.isFinite(input.recordedAtMs)
          ? input.recordedAtMs
          : null,
        typeof input.escalationTimeoutMinutes === 'number' && Number.isFinite(input.escalationTimeoutMinutes)
          ? input.escalationTimeoutMinutes
          : null,
        input.tier1RoutingMode ?? null
      );
    return this.findById(input.id)!;
  }

  appendEvent(input: {
    alertId: string;
    eventType: 'opened' | 'acknowledged' | 'manual_escalated' | 'auto_escalated_tier2' | 'disposition_recorded';
    actorUserId?: string | null;
    actorRole?: string | null;
    note?: string | null;
    simNowMs: number;
  }): void {
    this.db
      .prepare(`
        INSERT INTO journey_alert_events (
          alert_id, event_type, actor_user_id, actor_role, note, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.alertId,
        input.eventType,
        input.actorUserId ?? null,
        input.actorRole ?? null,
        input.note ?? null,
        input.simNowMs,
        new Date().toISOString()
      );
  }

  insertDisposition(input: {
    id: string;
    alertId: string;
    disposition: JourneyDispositionKind;
    transferredToRole: string | null;
    actorUserId: string;
    actorRole: string;
    note: string;
    simNowMs: number;
  }): void {
    this.db
      .prepare(`
        INSERT INTO journey_alert_dispositions (
          id, alert_id, disposition, transferred_to_role, actor_user_id, actor_role, note, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id,
        input.alertId,
        input.disposition,
        input.transferredToRole,
        input.actorUserId,
        input.actorRole,
        input.note,
        input.simNowMs,
        new Date().toISOString()
      );
  }

  listOpenWithoutDispositionForWatch(watchId: string): JourneyAlertRow[] {
    return this.db
      .prepare(`
        SELECT ja.*
        FROM journey_alerts ja
        WHERE ja.watch_id = ?
          AND ja.status IN ('active', 'acknowledged', 'escalated')
          AND NOT EXISTS (
            SELECT 1 FROM journey_alert_dispositions jad WHERE jad.alert_id = ja.id
          )
        ORDER BY ja.opened_sim_ms ASC
      `)
      .all(watchId) as unknown as JourneyAlertRow[];
  }

  listAllForOps(): JourneyAlertRow[] {
    return this.db
      .prepare('SELECT * FROM journey_alerts ORDER BY opened_sim_ms DESC')
      .all() as unknown as JourneyAlertRow[];
  }

  listForGroups(groupIds: string[]): JourneyAlertRow[] {
    if (groupIds.length === 0) return [];
    const placeholders = groupIds.map(() => '?').join(', ');
    return this.db
      .prepare(`SELECT * FROM journey_alerts WHERE group_id IN (${placeholders}) ORDER BY opened_sim_ms DESC`)
      .all(...groupIds) as unknown as JourneyAlertRow[];
  }

  listActiveForHotel(hotelId: string): JourneyAlertRow[] {
    return this.db
      .prepare(`
        SELECT * FROM journey_alerts
        WHERE hotel_id = ? AND hotel_view_active = 1
        ORDER BY opened_sim_ms DESC
      `)
      .all(hotelId) as unknown as JourneyAlertRow[];
  }
}
