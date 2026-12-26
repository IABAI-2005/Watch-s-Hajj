import crypto from 'node:crypto';
import {
  hasJourneyOperationsCapability,
  requireGroupAccess,
  requireRole,
  requireSameHotel,
  type AuthUser,
  type UserRole
} from '../auth/policy.ts';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import {
  JourneyAlertRepository,
  type JourneyAlertRow,
  type JourneyAlertType,
  type JourneyDispositionKind,
  type JourneyTier1RoutingMode,
  type PresetHelpType
} from '../repositories/journey-alert.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { SseBroadcaster } from './sse.ts';
import { resolveTier1Routing } from './tier1-routing.ts';

const VALID_DISPOSITIONS = new Set<JourneyDispositionKind>([
  'resolved_with_assistance',
  'handed_over',
  'unresolved_escalated'
]);

const VALID_TRANSFER_ROLES = new Set<string>([
  'operations_room_operator',
  'group_supervisor'
]);

export class JourneyAlertService {
  private readonly db: SqliteDb;
  readonly repo: JourneyAlertRepository;
  private readonly audit: AuditService;
  private readonly sse: SseBroadcaster;

  constructor(db: SqliteDb, audit: AuditService, sse: SseBroadcaster) {
    this.db = db;
    this.repo = new JourneyAlertRepository(db);
    this.audit = audit;
    this.sse = sse;
  }

  private settingMs(key: string, defaultMinutes: number): number {
    const row = this.db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    const mins = row ? Number(row.value) : defaultMinutes;
    return (Number.isFinite(mins) ? mins : defaultMinutes) * 60_000;
  }

  openAlert(input: {
    type: JourneyAlertType;
    watchId: string;
    journeyId: string | null;
    pilgrimId: string;
    hotelId: string | null;
    hotelViewActive: number;
    groupId: string;
    compactSummaryEn: string;
    compactSummaryAr: string;
    simNowMs: number;
    presetHelpType?: PresetHelpType | null;
    recordedAtMs?: number | null;
    escalationTimeoutMinutes?: number | null;
  }): JourneyAlertRow {
    const id = `JA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    let tier1RoutingMode: JourneyTier1RoutingMode | null = null;
    let eligibleHotelSse = input.hotelViewActive === 1;
    let escalationTimeoutMinutes = input.escalationTimeoutMinutes ?? null;
    let eventNote = `Opened ${input.type} via Field IoT Channel`;

    if (input.presetHelpType) {
      const routing = resolveTier1Routing(
        this.db,
        'preset_help',
        input.hotelId,
        input.groupId,
        input.hotelViewActive
      );
      tier1RoutingMode = routing.mode;
      escalationTimeoutMinutes = input.escalationTimeoutMinutes ?? 5;
      eligibleHotelSse =
        input.hotelViewActive === 1 && routing.eligibleRoles.includes('hotel_operations_staff');
      eventNote = routing.fallbackReason
        ? `Opened preset help ${input.presetHelpType} (${routing.mode}; ${routing.fallbackReason})`
        : `Opened preset help ${input.presetHelpType} (${routing.mode})`;

      if (routing.mode === 'tier2_fallback') {
        this.audit.log({
          actorUserId: null,
          actorRole: 'watch_device',
          actorHotelId: input.hotelId,
          action: 'preset_help_tier2_fallback',
          targetType: 'journey_alerts',
          targetId: id,
          outcome: 'allowed',
          simTimestampMs: input.simNowMs,
          metadata: {
            watchId: input.watchId,
            presetHelpType: input.presetHelpType,
            reason: routing.fallbackReason
          }
        });
      }
    }

    const alert = this.repo.create({
      id,
      ...input,
      openedSimMs: input.simNowMs,
      presetHelpType: input.presetHelpType ?? null,
      recordedAtMs: input.recordedAtMs ?? null,
      escalationTimeoutMinutes,
      tier1RoutingMode
    });
    this.repo.appendEvent({
      alertId: id,
      eventType: 'opened',
      note: eventNote,
      simNowMs: input.simNowMs
    });
    this.sse.broadcast(
      'journey_alert_updated',
      { alert },
      { hotelId: eligibleHotelSse ? alert.hotel_id : null, groupId: alert.group_id }
    );
    return alert;
  }

  /**
   * Escalation evaluator (driven strictly by shared SimulationClock from opened_sim_ms):
   * - `guide_referral` with `preset_help_type` (`D-055`): SINGLE automatic escalation to OPS
   *   after `escalation_timeout_minutes` (default 5 min). Zero SOS-style 2-min repeat re-flagging!
   * - Non-preset `guide_referral` (Q2 Option C): SINGLE automatic escalation to OPS after
   *   configurable `guide_referral_escalation_minutes` (default 10 min).
   * - `ritual_sequence_conflict`: NEVER auto-escalates (manual escalation or handoff only).
   */
  evaluateEscalations(simNowMs: number): void {
    const defaultEscalationMs = this.settingMs('guide_referral_escalation_minutes', 10);
    const unacked = this.db
      .prepare(`
        SELECT * FROM journey_alerts
        WHERE type = 'guide_referral' AND status = 'active' AND escalated_sim_ms IS NULL
      `)
      .all() as unknown as JourneyAlertRow[];

    for (const a of unacked) {
      const rowTimeoutMs =
        a.escalation_timeout_minutes != null
          ? a.escalation_timeout_minutes * 60_000
          : defaultEscalationMs;
      if (simNowMs - a.opened_sim_ms >= rowTimeoutMs) {
        this.db
          .prepare("UPDATE journey_alerts SET status = 'escalated', escalated_sim_ms = ? WHERE id = ?")
          .run(simNowMs, a.id);
        this.repo.appendEvent({
          alertId: a.id,
          eventType: 'auto_escalated_tier2',
          note: `Single auto-escalation to OPS after ${rowTimeoutMs / 60_000} min unacknowledged`,
          simNowMs
        });
        const updated = this.repo.findById(a.id);
        if (updated) {
          const notifyHotel =
            updated.hotel_view_active === 1 &&
            (updated.tier1_routing_mode === null ||
              updated.tier1_routing_mode === 'hotel_only' ||
              updated.tier1_routing_mode === 'co_tier1');
          this.sse.broadcast(
            'journey_alert_updated',
            { alert: updated },
            { hotelId: notifyHotel ? updated.hotel_id : null, groupId: updated.group_id }
          );
        }
      }
    }
  }

  private assertAccess(
    user: AuthUser,
    alert: JourneyAlertRow,
    action: string,
    simNowMs: number,
    allowedRoles: UserRole[] = ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff']
  ): void {
    requireRole(
      user,
      allowedRoles,
      this.audit,
      simNowMs,
      action,
      'journey_alerts',
      alert.id
    );
    if (user.role === 'group_supervisor') {
      requireGroupAccess(user, alert.group_id, this.audit, simNowMs, action, 'journey_alerts', alert.id);
    }
    if (user.role === 'hotel_operations_staff') {
      if (!hasJourneyOperationsCapability(user)) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action,
          targetType: 'journey_alerts',
          targetId: alert.id,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'cap_journey_operations_disabled' }
        });
        throw Errors.forbidden(
          'cap_journey_operations capability is required',
          'صلاحية عمليات الرحلات مطلوبة'
        );
      }
      if (alert.hotel_view_active !== 1 || !alert.hotel_id) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action,
          targetType: 'journey_alerts',
          targetId: alert.id,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'hotel_access_ended' }
        });
        throw Errors.forbidden(
          'Hotel visibility for this journey alert has ended',
          'انتهت صلاحية عرض الفندق لهذا البلاغ'
        );
      }
      requireSameHotel(user, alert.hotel_id, this.audit, simNowMs, action, 'journey_alerts', alert.id);

      // Defense-in-depth: confirm active & visible hotel_stays row (contracts/rest-api.md §6)
      const activeStay = this.db
        .prepare(`
          SELECT id FROM hotel_stays
          WHERE pilgrim_id = ? AND hotel_id = ? AND status = 'active' AND hotel_view_active = 1
          LIMIT 1
        `)
        .get(alert.pilgrim_id, user.hotelId!) as { id: string } | undefined;
      if (!activeStay) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action,
          targetType: 'journey_alerts',
          targetId: alert.id,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'hotel_stay_inactive_or_hidden' }
        });
        throw Errors.forbidden(
          'Hotel stay is no longer active or visible to the hotel',
          'إقامة الفندق لم تعد نشطة أو متاحة للعرض'
        );
      }
    }
  }

  listAlerts(user: AuthUser, simNowMs: number): { alerts: JourneyAlertRow[] } {
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'journey_alerts_list',
      'journey_alerts'
    );
    if (user.role === 'operations_room_operator') {
      return { alerts: this.repo.listAllForOps() };
    }
    if (user.role === 'group_supervisor') {
      return { alerts: this.repo.listForGroups(user.groupIds) };
    }
    if (!hasJourneyOperationsCapability(user) || !user.hotelId) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_alerts_list',
        targetType: 'journey_alerts',
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'cap_journey_operations_disabled' }
      });
      throw Errors.forbidden(
        'cap_journey_operations capability is required to view journey alerts',
        'صلاحية عمليات الرحلات مطلوبة لعرض بلاغات المناسك'
      );
    }
    return { alerts: this.repo.listActiveForHotel(user.hotelId) };
  }

  acknowledge(id: string, user: AuthUser, simNowMs: number): JourneyAlertRow {
    const alert = this.repo.findById(id);
    if (!alert) throw Errors.notFound('Journey alert not found', 'بلاغ الرحلة غير موجود');
    this.assertAccess(user, alert, 'journey_alert_acknowledge', simNowMs);
    if (alert.status === 'disposed') {
      throw Errors.validation('Journey alert is already disposed', 'تم تحديد مصير البلاغ مسبقاً');
    }
    if (alert.status === 'acknowledged') {
      throw Errors.validation('Journey alert is already acknowledged', 'تم استلام البلاغ مسبقاً');
    }
    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE journey_alerts SET status = 'acknowledged', owner_user_id = ?, owner_role = ?, acknowledged_sim_ms = ? WHERE id = ?")
        .run(user.id, user.role, simNowMs, id);
      this.repo.appendEvent({
        alertId: id,
        eventType: 'acknowledged',
        actorUserId: user.id,
        actorRole: user.role,
        note: 'Acknowledged by responder',
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_alert_acknowledge',
        targetType: 'journey_alerts',
        targetId: id,
        outcome: 'allowed',
        simTimestampMs: simNowMs
      });
      return this.repo.findById(id)!;
    });
    this.sse.broadcast(
      'journey_alert_updated',
      { alert: updated },
      { hotelId: updated.hotel_view_active === 1 ? updated.hotel_id : null, groupId: updated.group_id }
    );
    return updated;
  }

  escalate(id: string, note: string | undefined, user: AuthUser, simNowMs: number): JourneyAlertRow {
    const alert = this.repo.findById(id);
    if (!alert) throw Errors.notFound('Journey alert not found', 'بلاغ الرحلة غير موجود');
    // contracts/rest-api.md §6: Manual escalation to OPS is strictly GS / authorized HOS
    this.assertAccess(user, alert, 'journey_alert_escalate', simNowMs, ['group_supervisor', 'hotel_operations_staff']);
    if (alert.status === 'disposed') {
      throw Errors.validation('Journey alert is already disposed', 'تم تحديد مصير البلاغ مسبقاً');
    }
    if (alert.status === 'escalated') {
      throw Errors.validation('Journey alert is already escalated', 'تم تصعيد البلاغ مسبقاً');
    }
    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE journey_alerts SET status = 'escalated', escalated_sim_ms = ? WHERE id = ?")
        .run(simNowMs, id);
      this.repo.appendEvent({
        alertId: id,
        eventType: 'manual_escalated',
        actorUserId: user.id,
        actorRole: user.role,
        note: note?.trim() || 'Manual escalation to OPS',
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_alert_escalate',
        targetType: 'journey_alerts',
        targetId: id,
        outcome: 'allowed',
        simTimestampMs: simNowMs
      });
      return this.repo.findById(id)!;
    });
    this.sse.broadcast(
      'journey_alert_updated',
      { alert: updated },
      { hotelId: updated.hotel_view_active === 1 ? updated.hotel_id : null, groupId: updated.group_id }
    );
    return updated;
  }

  recordDisposition(
    id: string,
    rawBody: unknown,
    user: AuthUser,
    simNowMs: number
  ): JourneyAlertRow {
    const alert = this.repo.findById(id);
    if (!alert) throw Errors.notFound('Journey alert not found', 'بلاغ الرحلة غير موجود');
    this.assertAccess(user, alert, 'journey_alert_disposition', simNowMs);
    if (alert.status === 'disposed') {
      throw Errors.validation('Journey alert is already disposed', 'تم تحديد مصير البلاغ مسبقاً');
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.validation('Request body must be a JSON object', 'يجب أن يكون جسم الطلب كائن JSON');
    }
    const body = rawBody as Record<string, unknown>;
    const disposition = body.disposition as JourneyDispositionKind;
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    const transferredToRole =
      typeof body.transferredToRole === 'string' && body.transferredToRole.trim()
        ? body.transferredToRole.trim()
        : null;

    if (!VALID_DISPOSITIONS.has(disposition)) {
      throw Errors.validation(
        'disposition must be resolved_with_assistance, handed_over, or unresolved_escalated',
        'قيمة قرار التسليم غير صالحة'
      );
    }
    if (transferredToRole && !VALID_TRANSFER_ROLES.has(transferredToRole)) {
      throw Errors.validation(
        'transferredToRole must be operations_room_operator or group_supervisor',
        'الدور المحال إليه غير صالح'
      );
    }
    if (!note) {
      throw Errors.validation('Mandatory disposition note is required', 'ملاحظة قرار التسليم إلزامية');
    }

    const updated = withImmediateTransaction(this.db, () => {
      const dispId = `JAD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      this.repo.insertDisposition({
        id: dispId,
        alertId: id,
        disposition,
        transferredToRole,
        actorUserId: user.id,
        actorRole: user.role,
        note,
        simNowMs
      });
      this.db
        .prepare("UPDATE journey_alerts SET status = 'disposed', closed_sim_ms = ? WHERE id = ?")
        .run(simNowMs, id);
      this.repo.appendEvent({
        alertId: id,
        eventType: 'disposition_recorded',
        actorUserId: user.id,
        actorRole: user.role,
        note: `${disposition}: ${note}`,
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_alert_disposition',
        targetType: 'journey_alerts',
        targetId: id,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { disposition, transferredToRole }
      });
      return this.repo.findById(id)!;
    });
    this.sse.broadcast(
      'journey_alert_updated',
      { alert: updated },
      { hotelId: updated.hotel_view_active === 1 ? updated.hotel_id : null, groupId: updated.group_id }
    );
    return updated;
  }
}
