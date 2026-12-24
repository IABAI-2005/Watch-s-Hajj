import type { SqliteDb } from '../db/client.ts';
import type { AlertService } from './alert.service.ts';
import type { JourneyAlertService } from './journey-alert.service.ts';
import type { SseBroadcaster } from './sse.ts';

/**
 * SimulationClock-driven timer evaluator (NEVER wall-clock setTimeout!).
 * Evaluates:
 * - SOS 3-min Tier 2 escalation & 2-min repeat re-flagging (D-009, D-014)
 * - Off-route single 5-min default escalation (no repeat re-flagging, D-025, D-031)
 * - Lost-connection 15-min threshold (D-028)
 * - Feature 002 guide_referral single 10-min escalation (Q2 Option C)
 */
export class TimerService {
  private readonly db: SqliteDb;
  private readonly alertService: AlertService;
  private readonly sse: SseBroadcaster;
  private journeyAlertService: JourneyAlertService | null = null;

  constructor(db: SqliteDb, alertService: AlertService, sse: SseBroadcaster) {
    this.db = db;
    this.alertService = alertService;
    this.sse = sse;
  }

  setJourneyAlertService(svc: JourneyAlertService): void {
    this.journeyAlertService = svc;
  }

  private settingMs(key: string, defaultMinutes: number): number {
    const row = this.db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    const mins = row ? Number(row.value) : defaultMinutes;
    return (Number.isFinite(mins) ? mins : defaultMinutes) * 60_000;
  }

  evaluate(simNowMs: number): void {
    const sosEscalationMs = this.settingMs('sos_escalation_minutes', 3);
    const sosReflagMs = this.settingMs('sos_reflag_minutes', 2);
    const offRouteEscalationMs = this.settingMs('off_route_escalation_minutes', 5);
    const lostConnMs = this.settingMs('lost_connection_minutes', 15);

    // 1. SOS 3-min escalation
    const unackedSos = this.db
      .prepare(`
        SELECT * FROM alerts
        WHERE type = 'sos' AND status = 'active' AND owner_user_id IS NULL
      `)
      .all() as Array<{ id: string; opened_sim_ms: number; hotel_id: string | null; group_id: string }>;

    for (const a of unackedSos) {
      if (simNowMs - a.opened_sim_ms >= sosEscalationMs) {
        this.db
          .prepare("UPDATE alerts SET status = 'escalated', escalated_sim_ms = ?, last_reflagged_sim_ms = ? WHERE id = ?")
          .run(simNowMs, simNowMs, a.id);
        this.alertService.alertRepo.appendEvent({
          alertId: a.id,
          eventType: 'escalated_tier2',
          note: `Auto-escalated after ${sosEscalationMs / 60_000} min unacknowledged`,
          simNowMs
        });
        this.alertService.notifRepo.logDispatch({
          alertId: a.id,
          channel: 'voice',
          recipientRole: 'operations_room_operator',
          templateKey: 'alert.sos.escalated_tier2',
          messageEn: `SOS ${a.id} escalated to Tier 2`,
          messageAr: `تم تصعيد بلاغ الطوارئ ${a.id} إلى المستوى الثاني`,
          simNowMs
        });
        const updated = this.alertService.alertRepo.findById(a.id);
        if (updated) {
          this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
        }
      }
    }

    // 2. SOS 2-min repeat re-flagging while escalated and unacknowledged
    const escalatedSos = this.db
      .prepare(`
        SELECT * FROM alerts
        WHERE type = 'sos' AND status = 'escalated' AND owner_user_id IS NULL
      `)
      .all() as Array<{ id: string; escalated_sim_ms: number; last_reflagged_sim_ms: number | null; hotel_id: string | null; group_id: string }>;

    for (const a of escalatedSos) {
      const anchor = a.last_reflagged_sim_ms ?? a.escalated_sim_ms;
      if (simNowMs - anchor >= sosReflagMs) {
        this.db.prepare('UPDATE alerts SET last_reflagged_sim_ms = ? WHERE id = ?').run(simNowMs, a.id);
        this.alertService.alertRepo.appendEvent({
          alertId: a.id,
          eventType: 'reflagged',
          note: `SOS re-flagged after ${sosReflagMs / 60_000} min`,
          simNowMs
        });
        this.alertService.notifRepo.logDispatch({
          alertId: a.id,
          channel: 'push',
          recipientRole: 'operations_room_operator',
          templateKey: 'alert.sos.reflagged',
          messageEn: `SOS ${a.id} re-flagged (still unacknowledged)`,
          messageAr: `إعادة تنبيه لبلاغ الطوارئ ${a.id} (لم يُستلم بعد)`,
          simNowMs
        });
        const updated = this.alertService.alertRepo.findById(a.id);
        if (updated) {
          this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
        }
      }
    }

    // 3. Off-route SINGLE 5-min escalation (NO 2-min re-flagging, D-031)
    const unackedOffRoute = this.db
      .prepare(`
        SELECT * FROM alerts
        WHERE type = 'off_route' AND status = 'active' AND owner_user_id IS NULL
      `)
      .all() as Array<{ id: string; opened_sim_ms: number }>;

    for (const a of unackedOffRoute) {
      if (simNowMs - a.opened_sim_ms >= offRouteEscalationMs) {
        this.db
          .prepare("UPDATE alerts SET status = 'escalated', escalated_sim_ms = ? WHERE id = ?")
          .run(simNowMs, a.id);
        this.alertService.alertRepo.appendEvent({
          alertId: a.id,
          eventType: 'escalated_tier2',
          note: `Off-route single escalation after ${offRouteEscalationMs / 60_000} min`,
          simNowMs
        });
        this.alertService.notifRepo.logDispatch({
          alertId: a.id,
          channel: 'push',
          recipientRole: 'operations_room_operator',
          templateKey: 'alert.off_route.escalated_tier2',
          messageEn: `Off-route alert ${a.id} escalated once to Tier 2`,
          messageAr: `تم تصعيد تنبيه الانحراف ${a.id} مرة واحدة إلى المستوى الثاني`,
          simNowMs
        });
        const updated = this.alertService.alertRepo.findById(a.id);
        if (updated) {
          this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
        }
      }
    }

    // 4. Lost-connection 15-min detection (does NOT escalate to Tier 2)
    const staleWatches = this.db
      .prepare(`
        SELECT w.id, w.last_seen_sim_ms, w.last_lat, w.last_lon,
               wpa.id as assignment_id, wpa.hotel_id,
               COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id) as pilgrim_id,
               p.group_id
        FROM watches w
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.watch_id = w.id AND wpa.ended_at_sim_ms IS NULL
        LEFT JOIN pilgrims p ON p.id = COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id)
        WHERE w.last_seen_sim_ms IS NOT NULL
          AND (? - w.last_seen_sim_ms) >= ?
          AND COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id) IS NOT NULL
          AND p.group_id IS NOT NULL
      `)
      .all(simNowMs, lostConnMs) as Array<{
      id: string;
      assignment_id: string | null;
      hotel_id: string | null;
      pilgrim_id: string;
      group_id: string;
      last_lat: number | null;
      last_lon: number | null;
    }>;

    for (const w of staleWatches) {
      this.db.prepare("UPDATE watches SET connection_status = 'offline' WHERE id = ?").run(w.id);
      this.alertService.openOrAppendAlert('lost_connection', {
        watchId: w.id,
        assignmentId: w.assignment_id,
        pilgrimId: w.pilgrim_id,
        hotelId: w.hotel_id,
        groupId: w.group_id,
        lat: w.last_lat,
        lon: w.last_lon,
        simNowMs
      });
    }

    // 5. Feature 002 Q2 Option C: guide_referral single 10-min auto-escalation
    if (this.journeyAlertService) {
      this.journeyAlertService.evaluateEscalations(simNowMs);
    }
  }
}
