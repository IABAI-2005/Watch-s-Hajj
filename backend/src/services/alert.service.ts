import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { canHosViewAlertType, requireRole, type AuthUser } from '../auth/policy.ts';
import {
  AlertRepository,
  type AlertRow,
  type AlertType,
  type Tier1RoutingMode
} from '../repositories/alert.repository.ts';
import { NotificationRepository } from '../repositories/notification.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { CommandService, TelemetryEventHookInput } from './command.service.ts';
import type { SseBroadcaster } from './sse.ts';

interface HotelRoutingInfo {
  id: string;
  tier1_routing_mode: 'supervisor_only' | 'hotel_only' | 'co_tier1';
  cap_device_health: number;
  cap_route_compliance_off_route: number;
  cap_sos_awareness_readonly: number;
  cap_sos_response: number;
}

export class AlertService {
  private readonly db: SqliteDb;
  readonly alertRepo: AlertRepository;
  readonly notifRepo: NotificationRepository;
  private readonly audit: AuditService;
  private readonly sse: SseBroadcaster;
  private readonly commandService: CommandService;

  constructor(
    db: SqliteDb,
    audit: AuditService,
    sse: SseBroadcaster,
    commandService: CommandService
  ) {
    this.db = db;
    this.alertRepo = new AlertRepository(db);
    this.notifRepo = new NotificationRepository(db);
    this.audit = audit;
    this.sse = sse;
    this.commandService = commandService;
  }

  private resolveSettingNumber(key: string, fallback: number): number {
    const row = this.db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    const n = row ? Number(row.value) : NaN;
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * Resolves per-alert-type Tier 1 eligibility (D-031, D-035):
   * - An ineligible recipient MUST NOT receive an alert merely because they participate
   *   in Co-Tier 1 for another alert type.
   * - Zero eligible Tier 1 recipients -> immediate tier2_fallback.
   */
  private resolveTier1Routing(
    type: 'sos' | 'off_route',
    hotelId: string | null,
    groupId: string
  ): { mode: Tier1RoutingMode; fallbackReason: string | null; eligibleRoles: string[] } {
    const groupRow = this.db
      .prepare('SELECT tier1_routing_mode FROM pilgrim_groups WHERE id = ?')
      .get(groupId) as { tier1_routing_mode: 'supervisor_only' | 'hotel_only' | 'co_tier1' | null } | undefined;

    const hotelRow = hotelId
      ? (this.db
          .prepare(`
            SELECT id, tier1_routing_mode, cap_device_health, cap_route_compliance_off_route,
                   cap_sos_awareness_readonly, cap_sos_response
            FROM hotels WHERE id = ?
          `)
          .get(hotelId) as HotelRoutingInfo | undefined)
      : undefined;

    const configuredMode =
      groupRow?.tier1_routing_mode ??
      hotelRow?.tier1_routing_mode ??
      'supervisor_only';

    const hasActiveSupervisor = Boolean(
      this.db
        .prepare(`
          SELECT u.id FROM users u
          JOIN user_group_assignments uga ON uga.user_id = u.id
          WHERE u.role = 'group_supervisor' AND u.is_active = 1 AND uga.group_id = ?
          LIMIT 1
        `)
        .get(groupId)
    );

    const hotelEligible = Boolean(
      hotelRow &&
        (type === 'sos' ? hotelRow.cap_sos_response === 1 : hotelRow.cap_route_compliance_off_route === 1)
    );

    const eligibleRoles: string[] = [];
    if (configuredMode === 'supervisor_only') {
      if (hasActiveSupervisor) eligibleRoles.push('group_supervisor');
    } else if (configuredMode === 'hotel_only') {
      if (hotelEligible) eligibleRoles.push('hotel_operations_staff');
    } else if (configuredMode === 'co_tier1') {
      if (hasActiveSupervisor) eligibleRoles.push('group_supervisor');
      if (hotelEligible) eligibleRoles.push('hotel_operations_staff');
    }

    if (eligibleRoles.length === 0) {
      return {
        mode: 'tier2_fallback',
        fallbackReason:
          type === 'off_route'
            ? 'no_eligible_tier1_for_off_route'
            : 'no_eligible_tier1_for_sos',
        eligibleRoles: ['operations_room_operator']
      };
    }

    if (configuredMode === 'co_tier1' && eligibleRoles.length === 1) {
      return {
        mode: eligibleRoles[0] === 'group_supervisor' ? 'supervisor_only' : 'hotel_only',
        fallbackReason: 'partial_co_tier1_per_alert_eligibility_d035',
        eligibleRoles
      };
    }

    return { mode: configuredMode, fallbackReason: null, eligibleRoles };
  }

  private dispatchSimulatedNotifications(
    alert: AlertRow,
    roles: string[],
    templateKey: string,
    msgEn: string,
    msgAr: string,
    simNowMs: number
  ): void {
    const channels: Array<'sms' | 'push' | 'voice'> =
      alert.type === 'sos' ? ['sms', 'push', 'voice'] : ['push', 'sms'];
    for (const role of roles) {
      for (const ch of channels) {
        this.notifRepo.logDispatch({
          alertId: alert.id,
          channel: ch,
          recipientRole: role,
          templateKey,
          messageEn: msgEn,
          messageAr: msgAr,
          simNowMs
        });
      }
    }
  }

  handleTelemetryEvent(input: TelemetryEventHookInput): void {
    const { payload, watchId, assignmentId, pilgrimId, hotelId, groupId } = input;
    if (!pilgrimId || !groupId) return;

    const lowBattThreshold = this.resolveSettingNumber('low_battery_pct', 20);

    // Handle auto-clear on recovery for low_battery and lost_connection (D-009, D-015)
    // A null battery reading is unknown and must not trigger either recovery or low-battery rules.
    if (payload.batteryPct !== null && payload.batteryPct > lowBattThreshold) {
      this.autoClearOpenAlert(watchId, 'low_battery', 'battery_recovered', payload.simTimestampMs);
    }
    if (payload.connectionStatus === 'connected') {
      this.autoClearOpenAlert(watchId, 'lost_connection', 'connection_restored', payload.simTimestampMs);
    }

    if (payload.eventType === 'sos') {
      this.openOrAppendAlert('sos', {
        watchId,
        assignmentId,
        pilgrimId,
        hotelId,
        groupId,
        lat: payload.lat,
        lon: payload.lon,
        simNowMs: payload.simTimestampMs
      });
    } else if (payload.eventType === 'off_route') {
      this.openOrAppendAlert('off_route', {
        watchId,
        assignmentId,
        pilgrimId,
        hotelId,
        groupId,
        lat: payload.lat,
        lon: payload.lon,
        simNowMs: payload.simTimestampMs
      });
    } else if (payload.eventType === 'battery_low' || (payload.batteryPct !== null && payload.batteryPct <= lowBattThreshold)) {
      this.openOrAppendAlert('low_battery', {
        watchId,
        assignmentId,
        pilgrimId,
        hotelId,
        groupId,
        lat: payload.lat,
        lon: payload.lon,
        simNowMs: payload.simTimestampMs
      });
    } else if (payload.eventType === 'location' && payload.routeStatus === 'on_route') {
      // Off-route alert stays OPEN even if pilgrim returns to route (D-015)!
      const openOffRoute = this.alertRepo.findOpenByWatchAndType(watchId, 'off_route');
      if (openOffRoute) {
        this.alertRepo.appendEvent({
          alertId: openOffRoute.id,
          eventType: 'returned_to_route_note',
          lat: payload.lat,
          lon: payload.lon,
          note: 'Pilgrim returned to route; human closure still required (D-015)',
          simNowMs: payload.simTimestampMs
        });
      }
    }
  }

  openOrAppendAlert(
    type: AlertType,
    input: {
      watchId: string;
      assignmentId: string | null;
      pilgrimId: string;
      hotelId: string | null;
      groupId: string;
      lat: number | null;
      lon: number | null;
      simNowMs: number;
    }
  ): AlertRow {
    let emitted!: AlertRow;
    let isNew = false;

    withImmediateTransaction(this.db, () => {
      const existing = this.alertRepo.findOpenByWatchAndType(input.watchId, type);
      if (existing) {
        this.db
          .prepare('UPDATE alerts SET last_lat = ?, last_lon = ? WHERE id = ?')
          .run(input.lat, input.lon, existing.id);
        const evType =
          type === 'sos'
            ? 'repeat_sos_followup'
            : type === 'off_route'
              ? 'repeat_off_route_point'
              : 'opened';
        this.alertRepo.appendEvent({
          alertId: existing.id,
          eventType: evType,
          lat: input.lat,
          lon: input.lon,
          note: `Deduplicated ${type} event attached to existing open alert`,
          simNowMs: input.simNowMs
        });
        emitted = this.alertRepo.findById(existing.id)!;
        return;
      }

      isNew = true;
      let routingMode: Tier1RoutingMode = 'supervisor_only';
      let fallbackReason: string | null = null;
      let notifyRoles: string[] = [];

      if (type === 'sos' || type === 'off_route') {
        const routing = this.resolveTier1Routing(type, input.hotelId, input.groupId);
        routingMode = routing.mode;
        fallbackReason = routing.fallbackReason;
        notifyRoles = routing.eligibleRoles;
      } else {
        routingMode = input.hotelId ? 'co_tier1' : 'supervisor_only';
        notifyRoles = input.hotelId ? ['group_supervisor', 'hotel_operations_staff'] : ['group_supervisor'];
      }

      const alert = this.alertRepo.create({
        type,
        watchId: input.watchId,
        assignmentId: input.assignmentId,
        pilgrimId: input.pilgrimId,
        hotelId: input.hotelId,
        groupId: input.groupId,
        tier1RoutingMode: routingMode,
        fallbackReason,
        lat: input.lat,
        lon: input.lon,
        simNowMs: input.simNowMs
      });

      this.alertRepo.appendEvent({
        alertId: alert.id,
        eventType: routingMode === 'tier2_fallback' ? 'missing_tier1_fallback' : 'opened',
        lat: input.lat,
        lon: input.lon,
        note: fallbackReason,
        simNowMs: input.simNowMs
      });

      this.audit.log({
        action: `alert_${type}_opened`,
        targetType: 'alert',
        targetId: alert.id,
        outcome: 'allowed',
        simTimestampMs: input.simNowMs,
        metadata: { watchId: input.watchId, tier1RoutingMode: routingMode, fallbackReason }
      });

      // Dispatch strictly non-medical notifications
      this.dispatchSimulatedNotifications(
        alert,
        notifyRoles,
        `alert.${type}.opened`,
        `${type.toUpperCase()} alert opened for watch ${input.watchId} (group ${input.groupId})`,
        `تم فتح تنبيه ${type} للساعة ${input.watchId} (مجموعة ${input.groupId})`,
        input.simNowMs
      );

      // Read-only SOS awareness notification (no ack/close authority!)
      if (type === 'sos' && input.hotelId) {
        const h = this.db
          .prepare('SELECT cap_sos_awareness_readonly, cap_sos_response FROM hotels WHERE id = ?')
          .get(input.hotelId) as { cap_sos_awareness_readonly: number; cap_sos_response: number } | undefined;
        if (h && h.cap_sos_awareness_readonly === 1 && h.cap_sos_response === 0) {
          this.notifRepo.logDispatch({
            alertId: alert.id,
            channel: 'push',
            recipientRole: 'hotel_operations_staff',
            templateKey: 'alert.sos.readonly_awareness',
            messageEn: `Read-only SOS awareness for watch ${input.watchId}`,
            messageAr: `إشعار اطلاع فقط لبلاغ طوارئ للساعة ${input.watchId}`,
            simNowMs: input.simNowMs
          });
        }
      }

      emitted = alert;
    });

    this.sse.broadcast(
      'alert_updated',
      { alert: emitted, isNew },
      { hotelId: emitted.hotel_id, groupId: emitted.group_id }
    );
    return emitted;
  }

  autoClearOpenAlert(
    watchId: string,
    type: 'low_battery' | 'lost_connection',
    reason: string,
    simNowMs: number
  ): void {
    const open = this.alertRepo.findOpenByWatchAndType(watchId, type);
    if (!open) return;
    withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE alerts SET status = 'auto_cleared', closed_sim_ms = ?, closure_reason = ? WHERE id = ?")
        .run(simNowMs, reason, open.id);
      this.alertRepo.appendEvent({
        alertId: open.id,
        eventType: 'auto_cleared',
        note: reason,
        simNowMs
      });
      this.audit.log({
        action: `alert_${type}_auto_cleared`,
        targetType: 'alert',
        targetId: open.id,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { reason }
      });
    });
    const updated = this.alertRepo.findById(open.id);
    if (updated) {
      this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
    }
  }

  autoClearAssignmentAlerts(assignmentId: string, simNowMs: number): void {
    const openRows = this.db
      .prepare(`
        SELECT id FROM alerts
        WHERE assignment_id = ? AND type IN ('low_battery', 'lost_connection')
          AND status IN ('active', 'acknowledged', 'escalated')
      `)
      .all(assignmentId) as Array<{ id: string }>;
    for (const r of openRows) {
      this.db
        .prepare("UPDATE alerts SET status = 'auto_cleared', closed_sim_ms = ?, closure_reason = 'assignment_ended' WHERE id = ?")
        .run(simNowMs, r.id);
      this.alertRepo.appendEvent({
        alertId: r.id,
        eventType: 'auto_cleared',
        note: 'assignment_ended',
        simNowMs
      });
    }
  }

  acknowledge(alertId: string, user: AuthUser, simNowMs: number): AlertRow {
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'alert_acknowledge',
      'alert',
      alertId
    );

    const existing = this.alertRepo.findById(alertId);
    if (!existing) throw Errors.notFound('Alert not found', 'التنبيه غير موجود');
    this.assertCanMutateAlert(user, existing, 'alert_acknowledge', simNowMs);

    const updated = withImmediateTransaction(this.db, () => {
      const res = this.db
        .prepare(`
          UPDATE alerts
          SET status = 'acknowledged', owner_user_id = ?, owner_role = ?, acknowledged_sim_ms = ?
          WHERE id = ? AND owner_user_id IS NULL AND status IN ('active', 'escalated')
        `)
        .run(user.id, user.role, simNowMs, alertId);

      if (Number(res.changes) === 0) {
        const current = this.alertRepo.findById(alertId)!;
        this.alertRepo.appendEvent({
          alertId,
          eventType: 'ack_conflict_rejected',
          actorUserId: user.id,
          actorRole: user.role,
          note: `Already claimed by ${current.owner_user_id}`,
          simNowMs
        });
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'alert_acknowledge',
          targetType: 'alert',
          targetId: alertId,
          outcome: 'conflict',
          simTimestampMs: simNowMs,
          metadata: { currentOwner: current.owner_user_id }
        });
        throw Errors.conflictAlreadyClaimed(
          'Alert has already been acknowledged by another responder',
          'تم استلام التنبيه بالفعل من مستجيب آخر',
          { ownerUserId: current.owner_user_id, ownerRole: current.owner_role }
        );
      }

      this.alertRepo.appendEvent({
        alertId,
        eventType: 'acknowledged',
        actorUserId: user.id,
        actorRole: user.role,
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'alert_acknowledge',
        targetType: 'alert',
        targetId: alertId,
        outcome: 'allowed',
        simTimestampMs: simNowMs
      });
      return this.alertRepo.findById(alertId)!;
    });

    this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
    return updated;
  }

  manualEscalate(alertId: string, user: AuthUser, reason: string, simNowMs: number): AlertRow {
    requireRole(user, ['group_supervisor', 'hotel_operations_staff'], this.audit, simNowMs, 'alert_manual_escalate', 'alert', alertId);
    const alert = this.alertRepo.findById(alertId);
    if (!alert) throw Errors.notFound('Alert not found', 'التنبيه غير موجود');
    this.assertCanMutateAlert(user, alert, 'alert_manual_escalate', simNowMs);

    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE alerts SET status = 'escalated', escalated_sim_ms = ? WHERE id = ?")
        .run(simNowMs, alertId);
      this.alertRepo.appendEvent({
        alertId,
        eventType: 'manual_escalated',
        actorUserId: user.id,
        actorRole: user.role,
        note: reason,
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'alert_manual_escalate',
        targetType: 'alert',
        targetId: alertId,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { reason }
      });
      return this.alertRepo.findById(alertId)!;
    });

    this.notifRepo.logDispatch({
      alertId,
      channel: 'voice',
      recipientRole: 'operations_room_operator',
      templateKey: 'alert.manual_escalated',
      messageEn: `Tier 1 manually escalated alert ${alertId}: ${reason}`,
      messageAr: `تصعيد يدوي للتنبيه ${alertId}: ${reason}`,
      simNowMs
    });
    this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
    return updated;
  }

  takeover(alertId: string, user: AuthUser, reason: string, simNowMs: number): AlertRow {
    requireRole(user, ['operations_room_operator'], this.audit, simNowMs, 'alert_tier2_takeover', 'alert', alertId);
    if (!reason.trim()) {
      throw Errors.validation('Takeover reason is required', 'سبب الاستحواذ مطلوب');
    }
    const alert = this.alertRepo.findById(alertId);
    if (!alert) throw Errors.notFound('Alert not found', 'التنبيه غير موجود');

    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE alerts SET status = 'acknowledged', owner_user_id = ?, owner_role = ?, acknowledged_sim_ms = ? WHERE id = ?")
        .run(user.id, user.role, simNowMs, alertId);
      this.alertRepo.appendEvent({
        alertId,
        eventType: 'tier2_takeover',
        actorUserId: user.id,
        actorRole: user.role,
        note: reason,
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'alert_tier2_takeover',
        targetType: 'alert',
        targetId: alertId,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { reason }
      });
      return this.alertRepo.findById(alertId)!;
    });

    this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
    return updated;
  }

  close(alertId: string, user: AuthUser, status: 'resolved' | 'false_alarm', reason: string, simNowMs: number): AlertRow {
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'alert_close',
      'alert',
      alertId
    );
    const alert = this.alertRepo.findById(alertId);
    if (!alert) throw Errors.notFound('Alert not found', 'التنبيه غير موجود');
    this.assertCanMutateAlert(user, alert, 'alert_close', simNowMs);

    if (status === 'false_alarm' && alert.type !== 'sos') {
      throw Errors.validation('false_alarm closure is valid for SOS alerts only', 'إغلاق كبلاغ خاطئ متاح فقط لبلاغات SOS');
    }
    if (alert.owner_user_id && alert.owner_user_id !== user.id && user.role !== 'operations_room_operator') {
      throw Errors.forbidden('Only the accountable owner or OPS may close this alert', 'المسؤول عن البلاغ أو OPS فقط يمكنه الإغلاق');
    }

    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare(`
          UPDATE alerts
          SET status = ?, closed_sim_ms = ?, closed_by_user_id = ?, closure_reason = ?
          WHERE id = ?
        `)
        .run(status, simNowMs, user.id, reason || status, alertId);
      this.alertRepo.appendEvent({
        alertId,
        eventType: status,
        actorUserId: user.id,
        actorRole: user.role,
        note: reason || status,
        simNowMs
      });
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: `alert_${status}`,
        targetType: 'alert',
        targetId: alertId,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { reason: reason || status }
      });
      return this.alertRepo.findById(alertId)!;
    });

    // Internal server-generated sos_closed downlink clears watch sosActive & restores normal duty cycle
    if (alert.type === 'sos') {
      this.commandService.queueCommand({
        watchId: alert.watch_id,
        type: 'sos_closed',
        alertId: alert.id,
        restoreDutyCycleMode: 'normal',
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        simNowMs
      });
    }

    this.sse.broadcast('alert_updated', { alert: updated }, { hotelId: updated.hotel_id, groupId: updated.group_id });
    return updated;
  }

  private assertCanMutateAlert(user: AuthUser, alert: AlertRow, action: string, simNowMs: number): void {
    if (user.role === 'operations_room_operator') return;
    if (user.role === 'group_supervisor') {
      if (!user.groupIds.includes(alert.group_id)) {
        this.audit.log({
          actorUserId: user.id, actorRole: user.role, actorHotelId: null, action,
          targetType: 'alert', targetId: alert.id, outcome: 'denied', simTimestampMs: simNowMs
        });
        throw Errors.forbidden('Alert outside assigned group', 'التنبيه خارج المجموعة المسندة');
      }
      if (alert.tier1_routing_mode === 'hotel_only') {
        this.audit.log({
          actorUserId: user.id, actorRole: user.role, actorHotelId: null, action,
          targetType: 'alert', targetId: alert.id, outcome: 'denied', simTimestampMs: simNowMs
        });
        throw Errors.forbidden('Alert routed as hotel_only', 'هذا التنبيه موجه للفندق فقط');
      }
      return;
    }
    if (user.role === 'hotel_operations_staff') {
      if (!user.hotelId || alert.hotel_id !== user.hotelId) {
        this.audit.log({
          actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId, action,
          targetType: 'alert', targetId: alert.id, outcome: 'denied', simTimestampMs: simNowMs
        });
        throw Errors.forbidden('Cross-hotel alert action denied', 'ممنوع التعامل مع تنبيهات فندق آخر');
      }
      const allowed =
        alert.type === 'sos'
          ? Boolean(user.hotelCapabilities?.cap_sos_response)
          : alert.type === 'off_route'
            ? Boolean(user.hotelCapabilities?.cap_route_compliance_off_route)
            : Boolean(user.hotelCapabilities?.cap_device_health);
      if (!allowed || alert.tier1_routing_mode === 'supervisor_only') {
        this.audit.log({
          actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId, action,
          targetType: 'alert', targetId: alert.id, outcome: 'denied', simTimestampMs: simNowMs,
          metadata: { reason: 'capability_or_routing_denied' }
        });
        throw Errors.forbidden('Hotel lacks required response capability or routing mode', 'الفندق لا يملك صلاحية الاستجابة لهذا التنبيه');
      }
    }
  }

  listForUser(user: AuthUser, simNowMs: number): AlertRow[] {
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'alerts_list',
      'alert'
    );
    if (user.role === 'operations_room_operator') {
      return this.alertRepo.listAllWithJoins();
    }
    if (user.role === 'group_supervisor') {
      return this.alertRepo.listForGroups(user.groupIds);
    }
    // HOS: strict per-alert-type capability gating (D-027, D-035)
    const caps = user.hotelCapabilities;
    if (
      !caps ||
      (!caps.cap_device_health &&
        !caps.cap_route_compliance_off_route &&
        !caps.cap_sos_awareness_readonly &&
        !caps.cap_sos_response)
    ) {
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'alerts_list', targetType: 'alert', outcome: 'denied', simTimestampMs: simNowMs
      });
      throw Errors.forbidden('Hotel has no alert monitoring capabilities enabled', 'الفندق ليس لديه صلاحيات تنبيهات مفعّلة');
    }
    return this.alertRepo
      .listForHotel(user.hotelId!)
      .filter((a) => canHosViewAlertType(caps, a.type));
  }
}
