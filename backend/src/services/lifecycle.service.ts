import crypto from 'node:crypto';
import { wipeWatchDataV2, type WatchState } from '@spw/watch-core';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { requireRole, requireSameHotel, type AuthUser } from '../auth/policy.ts';
import { WatchRepository } from '../repositories/watch.repository.ts';
import { StayRepository } from '../repositories/stay.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { AlertService } from './alert.service.ts';
import type { SseBroadcaster } from './sse.ts';
import type { WatchAccessService } from './watch-access.service.ts';

export class LifecycleService {
  private readonly db: SqliteDb;
  readonly watchRepo: WatchRepository;
  readonly stayRepo: StayRepository;
  private readonly audit: AuditService;
  private readonly alertService: AlertService;
  private readonly sse: SseBroadcaster;
  private readonly watchAccessService?: WatchAccessService;

  constructor(
    db: SqliteDb,
    audit: AuditService,
    alertService: AlertService,
    sse: SseBroadcaster,
    watchAccessService?: WatchAccessService
  ) {
    this.db = db;
    this.watchRepo = new WatchRepository(db);
    this.stayRepo = new StayRepository(db);
    this.audit = audit;
    this.alertService = alertService;
    this.sse = sse;
    this.watchAccessService = watchAccessService;
  }

  /** D-052: a watch that leaves its pilgrim must not keep usable pilgrim access codes/sessions. */
  private revokePilgrimAccess(watchId: string, reason: string, simNowMs: number): void {
    if (this.watchAccessService) {
      this.watchAccessService.revokeActiveCodes(watchId, reason, simNowMs);
    } else {
      this.db
        .prepare(`
          UPDATE watch_access_codes
          SET revoked_at_wall = ?, revoked_at_sim_ms = ?, revoked_reason = ?
          WHERE watch_id = ? AND revoked_at_wall IS NULL
        `)
        .run(new Date().toISOString(), simNowMs, reason, watchId);
    }
  }

  private assertNoOpenSafetyAlert(watchId: string): void {
    const open = this.db
      .prepare(`
        SELECT id, type FROM alerts
        WHERE watch_id = ? AND type IN ('sos', 'off_route')
          AND status IN ('active', 'acknowledged', 'escalated')
        LIMIT 1
      `)
      .get(watchId) as { id: string; type: string } | undefined;
    if (open) {
      throw Errors.conflictOpenAlert(
        `Action blocked while open ${open.type} alert (${open.id}) exists`,
        `تم حظر الإجراء لوجود بلاغ مفتوح (${open.type})`,
        { alertId: open.id, alertType: open.type }
      );
    }
  }

  /**
   * Feature 002 Mandatory Handoff / Soft-Gate (D-050, FR-031):
   * Blocks Watch Return if any open `guide_referral` or `ritual_sequence_conflict` alert
   * lacks an explicit `journey_alert_dispositions` record. Never silently auto-closes!
   */
  private assertNoUndisposedJourneyAlert(watchId: string): void {
    const undisposed = this.db
      .prepare(`
        SELECT ja.id, ja.type
        FROM journey_alerts ja
        WHERE ja.watch_id = ?
          AND ja.status IN ('active', 'acknowledged', 'escalated')
          AND NOT EXISTS (
            SELECT 1 FROM journey_alert_dispositions jad WHERE jad.alert_id = ja.id
          )
        ORDER BY ja.opened_sim_ms ASC
      `)
      .all(watchId) as Array<{ id: string; type: string }>;
    if (undisposed.length > 0) {
      throw Errors.conflictHandoffRequired(
        `Mandatory handoff disposition required for ${undisposed.length} open journey alert(s) before Watch Return`,
        `يجب تسجيل قرار تسليم صريح لعدد (${undisposed.length}) من بلاغات المناسك المفتوحة قبل إرجاع الساعة`,
        { unresolvedAlertIds: undisposed.map((a) => a.id), unresolvedAlerts: undisposed }
      );
    }
  }

  private recordEvent(
    watchId: string,
    hotelId: string | null,
    eventType: string,
    actorUserId: string,
    note: string,
    simNowMs: number
  ): void {
    this.db
      .prepare(`
        INSERT INTO watch_lifecycle_events (
          id, watch_id, hotel_id, event_type, actor_user_id, device_status_note, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        `WLE-${crypto.randomUUID().slice(0, 8)}`,
        watchId,
        hotelId,
        eventType,
        actorUserId,
        note,
        simNowMs,
        new Date().toISOString()
      );
  }

  assignToHotel(watchId: string, hotelId: string, user: AuthUser, simNowMs: number): void {
    requireRole(user, ['system_admin'], this.audit, simNowMs, 'watch_assign_hotel', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    withImmediateTransaction(this.db, () => {
      this.revokePilgrimAccess(watchId, 'watch_transferred_hotel', simNowMs);
      this.db
        .prepare("UPDATE watch_hotel_assignments SET released_at_sim_ms = ?, release_reason = 'transferred_hotel' WHERE watch_id = ? AND released_at_sim_ms IS NULL")
        .run(simNowMs, watchId);
      this.db
        .prepare('UPDATE watches SET current_hotel_id = ?, pool_status = ?, kept_by_pilgrim_id = NULL WHERE id = ?')
        .run(hotelId, 'available', watchId);
      this.db
        .prepare('INSERT INTO watch_hotel_assignments (id, watch_id, hotel_id, assigned_at_sim_ms) VALUES (?, ?, ?, ?)')
        .run(`WHA-${crypto.randomUUID().slice(0, 8)}`, watchId, hotelId, simNowMs);
      this.recordEvent(watchId, hotelId, 'pool_assigned', user.id, 'Assigned to hotel pool', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_assign_hotel', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs, metadata: { hotelId }
      });
    });
  }

  assignToPilgrim(watchId: string, pilgrimId: string, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['hotel_inventory_staff', 'system_admin'], this.audit, simNowMs, 'watch_assign_pilgrim', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    const watchHotelId = watch.current_hotel_id as string | null;
    requireSameHotel(user, watchHotelId, this.audit, simNowMs, 'watch_assign_pilgrim', 'watch', watchId);

    if (watch.pool_status !== 'available') {
      throw Errors.validation('Watch must be available before assignment', 'يجب أن تكون الساعة متاحة قبل التسليم');
    }

    // Dual-ownership check: pilgrim MUST have an active stay at the EXACT same hotel
    const stay = this.stayRepo.findActiveByPilgrim(pilgrimId);
    if (!stay) {
      throw Errors.validation('Pilgrim does not have an active hotel stay', 'لا توجد إقامة فندقية نشطة للحاج');
    }
    const stayHotelId = stay.hotel_id as string;
    if (stayHotelId !== watchHotelId) {
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_assign_pilgrim', targetType: 'watch', targetId: watchId,
        outcome: 'denied', simTimestampMs: simNowMs, metadata: { reason: 'cross_hotel_assignment_blocked' }
      });
      throw Errors.forbidden('Cannot assign watch to a guest from another hotel', 'لا يمكن تسليم ساعة لنزيل من فندق آخر');
    }

    const updated = withImmediateTransaction(this.db, () => {
      this.db
        .prepare("UPDATE watches SET pool_status = 'assigned', device_has_pilgrim_data = 1, state_epoch = state_epoch + 1 WHERE id = ?")
        .run(watchId);
      this.db
        .prepare(`
          INSERT INTO watch_pilgrim_assignments (id, watch_id, hotel_id, pilgrim_id, started_at_sim_ms, active_in_hotel_view)
          VALUES (?, ?, ?, ?, ?, 1)
        `)
        .run(`WPA-${crypto.randomUUID().slice(0, 8)}`, watchId, stayHotelId, pilgrimId, simNowMs);
      this.recordEvent(watchId, stayHotelId, 'issued_to_pilgrim', user.id, 'Issued to staying guest', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_assign_pilgrim', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs, metadata: { hotelId: stayHotelId }
      });
      return this.watchRepo.findById(watchId)!;
    });
    return updated;
  }

  returnWatchStep1(watchId: string, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['hotel_inventory_staff', 'system_admin'], this.audit, simNowMs, 'watch_return', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    const hotelId = watch.current_hotel_id as string | null;
    requireSameHotel(user, hotelId, this.audit, simNowMs, 'watch_return', 'watch', watchId);
    this.assertNoOpenSafetyAlert(watchId);
    this.assertNoUndisposedJourneyAlert(watchId);

    return withImmediateTransaction(this.db, () => {
      this.revokePilgrimAccess(watchId, 'watch_returned', simNowMs);
      const assign = this.db
        .prepare('SELECT id, pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
        .get(watchId) as { id: string; pilgrim_id: string } | undefined;

      if (assign) {
        this.db
          .prepare("UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ?, end_reason = 'returned', active_in_hotel_view = 0 WHERE id = ?")
          .run(simNowMs, assign.id);
        this.stayRepo.endStayForPilgrim(assign.pilgrim_id, 'ended_return', simNowMs);
        this.alertService.autoClearAssignmentAlerts(assign.id, simNowMs);
      }

      // Immediately terminate hotel visibility for active journey & journey alerts (D-050)
      this.db
        .prepare(`
          UPDATE pilgrim_journeys
          SET status = 'ended_return', hotel_view_active = 0, ended_at_sim_ms = ?, updated_at = ?
          WHERE watch_id = ? AND status IN ('provisioned', 'active')
        `)
        .run(simNowMs, new Date().toISOString(), watchId);
      this.db
        .prepare('UPDATE journey_alerts SET hotel_view_active = 0 WHERE watch_id = ?')
        .run(watchId);

      this.db.prepare("UPDATE watches SET pool_status = 'returned_pending_reset' WHERE id = ?").run(watchId);
      this.recordEvent(watchId, hotelId, 'returned_pending_reset', user.id, 'Returned; hotel PII view removed immediately', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_return_step1', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs
      });
      return this.watchRepo.findById(watchId)!;
    });
  }

  completeResetStep2(watchId: string, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['hotel_inventory_staff', 'system_admin'], this.audit, simNowMs, 'watch_complete_reset', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    const hotelId = watch.current_hotel_id as string | null;
    requireSameHotel(user, hotelId, this.audit, simNowMs, 'watch_complete_reset', 'watch', watchId);

    if (watch.pool_status !== 'returned_pending_reset') {
      throw Errors.validation('Watch must be in returned_pending_reset status', 'يجب أن تكون الساعة في حالة بانتظار إعادة الضبط');
    }

    const updated = withImmediateTransaction(this.db, () => {
      const nextEpoch = Number(watch.state_epoch) + 1;
      let wipedJson: string | null = null;
      if (watch.simulated_device_state_json) {
        const parsed = JSON.parse(String(watch.simulated_device_state_json)) as WatchState;
        wipedJson = JSON.stringify(wipeWatchDataV2(parsed, nextEpoch));
      }
      this.db
        .prepare(`
          UPDATE watches
          SET pool_status = 'available', device_has_pilgrim_data = 0, state_epoch = ?,
              active_route_id = NULL, synced_route_version = NULL, synced_at_sim_ms = NULL,
              simulated_device_state_json = ?
          WHERE id = ?
        `)
        .run(nextEpoch, wipedJson, watchId);
      this.recordEvent(watchId, hotelId, 'clean_and_wipe_completed', user.id, 'Cleaned and securely wiped', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_complete_reset', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs, metadata: { nextEpoch }
      });
      return this.watchRepo.findById(watchId)!;
    });

    this.sse.broadcast('watch_state_reset', { watchId, stateEpoch: Number(updated.state_epoch) }, { hotelId });
    return updated;
  }

  keepTransfer(watchId: string, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['hotel_inventory_staff', 'system_admin'], this.audit, simNowMs, 'watch_keep_transfer', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    const hotelId = watch.current_hotel_id as string | null;
    requireSameHotel(user, hotelId, this.audit, simNowMs, 'watch_keep_transfer', 'watch', watchId);
    this.assertNoOpenSafetyAlert(watchId);

    return withImmediateTransaction(this.db, () => {
      const assign = this.db
        .prepare('SELECT id, pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
        .get(watchId) as { id: string; pilgrim_id: string } | undefined;
      if (!assign) {
        throw Errors.validation('No active pilgrim assignment to transfer', 'لا يوجد إسناد نشط للنقل');
      }

      this.db
        .prepare("UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ?, end_reason = 'kept_same_pilgrim', active_in_hotel_view = 0 WHERE id = ?")
        .run(simNowMs, assign.id);
      this.db
        .prepare("UPDATE watch_hotel_assignments SET released_at_sim_ms = ?, release_reason = 'kept_by_pilgrim' WHERE watch_id = ? AND released_at_sim_ms IS NULL")
        .run(simNowMs, watchId);
      this.stayRepo.endStayForPilgrim(assign.pilgrim_id, 'ended_keep_transfer', simNowMs);
      this.alertService.autoClearAssignmentAlerts(assign.id, simNowMs);

      // Immediately hide journey & unresolved journey alerts from hotel while keeping them intact for GS/OPS (M4, D-050)
      this.db
        .prepare(`
          UPDATE pilgrim_journeys
          SET status = 'kept_detached', hotel_view_active = 0, hotel_id = NULL, updated_at = ?
          WHERE watch_id = ? AND status IN ('provisioned', 'active')
        `)
        .run(new Date().toISOString(), watchId);
      this.db
        .prepare('UPDATE journey_alerts SET hotel_view_active = 0, hotel_id = NULL WHERE watch_id = ?')
        .run(watchId);

      // Same-pilgrim Keep-the-Watch: exits hotel boundary, NO auto-wipe (device_has_pilgrim_data stays 1, D-024, D-036)
      this.db
        .prepare(`
          UPDATE watches
          SET pool_status = 'ownership_transferred_kept',
              current_hotel_id = NULL,
              kept_by_pilgrim_id = ?,
              device_has_pilgrim_data = 1
          WHERE id = ?
        `)
        .run(assign.pilgrim_id, watchId);

      this.recordEvent(watchId, hotelId, 'kept_same_pilgrim_transfer', user.id, 'Transferred to same pilgrim; hotel access ended, no auto-wipe', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_keep_transfer', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs
      });
      return this.watchRepo.findById(watchId)!;
    });
  }

  simulateSubsequentTransferWipe(watchId: string, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['system_admin'], this.audit, simNowMs, 'watch_subsequent_transfer_wipe', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (watch.pool_status !== 'ownership_transferred_kept') {
      throw Errors.validation('Action applies only to ownership_transferred_kept watches', 'هذا الإجراء خاص بالساعات المحتفظ بها فقط');
    }

    const updated = withImmediateTransaction(this.db, () => {
      this.revokePilgrimAccess(watchId, 'subsequent_transfer_wipe', simNowMs);
      const nextEpoch = Number(watch.state_epoch) + 1;
      let wipedJson: string | null = null;
      if (watch.simulated_device_state_json) {
        const parsed = JSON.parse(String(watch.simulated_device_state_json)) as WatchState;
        wipedJson = JSON.stringify(wipeWatchDataV2(parsed, nextEpoch));
      }
      this.db
        .prepare(`
          UPDATE pilgrim_journeys
          SET status = 'ended_return', hotel_view_active = 0, ended_at_sim_ms = ?, updated_at = ?
          WHERE watch_id = ? AND status = 'kept_detached'
        `)
        .run(simNowMs, new Date().toISOString(), watchId);
      this.db
        .prepare(`
          UPDATE watches
          SET device_has_pilgrim_data = 0, kept_by_pilgrim_id = NULL, state_epoch = ?,
              active_route_id = NULL, synced_route_version = NULL, synced_at_sim_ms = NULL,
              simulated_device_state_json = ?
          WHERE id = ?
        `)
        .run(nextEpoch, wipedJson, watchId);
      this.recordEvent(watchId, null, 'subsequent_user_transfer_wipe', user.id, 'Simulated subsequent transfer to another user — device wiped', simNowMs);
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: 'watch_subsequent_transfer_wipe', targetType: 'watch', targetId: watchId,
        outcome: 'allowed', simTimestampMs: simNowMs, metadata: { nextEpoch }
      });
      return this.watchRepo.findById(watchId)!;
    });

    this.sse.broadcast('watch_state_reset', { watchId, stateEpoch: Number(updated.state_epoch) });
    return updated;
  }

  setMaintenance(watchId: string, flag: boolean, user: AuthUser, simNowMs: number): Record<string, unknown> {
    requireRole(user, ['hotel_inventory_staff', 'system_admin'], this.audit, simNowMs, 'watch_maintenance', 'watch', watchId);
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    const hotelId = watch.current_hotel_id as string | null;
    requireSameHotel(user, hotelId, this.audit, simNowMs, 'watch_maintenance', 'watch', watchId);

    const expectedFrom = flag ? 'available' : 'maintenance';
    const nextStatus = flag ? 'maintenance' : 'available';
    if (watch.pool_status !== expectedFrom) {
      throw Errors.validation(`Watch must be ${expectedFrom}`, `يجب أن تكون حالة الساعة ${expectedFrom}`);
    }

    return withImmediateTransaction(this.db, () => {
      this.db.prepare('UPDATE watches SET pool_status = ? WHERE id = ?').run(nextStatus, watchId);
      this.recordEvent(
        watchId,
        hotelId,
        flag ? 'maintenance_flag' : 'maintenance_cleared',
        user.id,
        flag ? 'Flagged for maintenance' : 'Cleared maintenance and returned to pool',
        simNowMs
      );
      this.audit.log({
        actorUserId: user.id, actorRole: user.role, actorHotelId: user.hotelId,
        action: flag ? 'watch_maintenance_flag' : 'watch_maintenance_cleared',
        targetType: 'watch', targetId: watchId, outcome: 'allowed', simTimestampMs: simNowMs
      });
      return this.watchRepo.findById(watchId)!;
    });
  }
}
