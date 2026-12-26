import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { WaypointRoute } from '@spw/watch-core';
import { requireRole, requireSameHotel } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';
import type { LifecycleService } from '../services/lifecycle.service.ts';
import type { CommandService } from '../services/command.service.ts';

function projectWatchForHos(row: Record<string, unknown>, caps: {
  cap_device_health: boolean;
  cap_live_location: boolean;
  cap_route_compliance_off_route: boolean;
}) {
  const out: Record<string, unknown> = {
    id: row.id,
    pool_status: row.pool_status,
    current_hotel_id: row.current_hotel_id,
    active_pilgrim_id: row.active_pilgrim_id ?? null
  };
  if (caps.cap_device_health) {
    out.battery_pct = row.battery_pct;
    out.connection_status = row.connection_status;
    out.synced_route_version = row.synced_route_version;
    out.synced_at_sim_ms = row.synced_at_sim_ms;
  }
  if (caps.cap_live_location) {
    out.last_lat = row.last_lat;
    out.last_lon = row.last_lon;
    out.last_seen_sim_ms = row.last_seen_sim_ms;
  }
  if (caps.cap_route_compliance_off_route) {
    out.active_route_id = row.active_route_id;
  }
  return out;
}

export function registerWatchRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  lifecycleService: LifecycleService,
  commandService: CommandService
): void {
  app.get('/api/v1/watches', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff', 'hotel_operations_staff', 'group_supervisor'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watches_list',
      'watch'
    );
    if (user.role === 'operations_room_operator' || user.role === 'system_admin') {
      return { watches: lifecycleService.watchRepo.listAllWithJoins() };
    }
    if (user.role === 'group_supervisor') {
      return { watches: lifecycleService.watchRepo.listForGroups(user.groupIds) };
    }
    const rows = lifecycleService.watchRepo.listForHotel(user.hotelId!);
    if (user.role === 'hotel_inventory_staff') {
      // HIS sees inventory + device health/sync status ONLY — zero GPS, route compliance, or SOS
      return {
        watches: rows.map((r) => ({
          id: r.id,
          pool_status: r.pool_status,
          current_hotel_id: r.current_hotel_id,
          inventory_ownership_type: r.inventory_ownership_type,
          device_has_pilgrim_data: r.device_has_pilgrim_data === 1,
          battery_pct: r.battery_pct,
          connection_status: r.connection_status,
          synced_route_version: r.synced_route_version,
          synced_at_sim_ms: r.synced_at_sim_ms,
          active_pilgrim_id: r.active_pilgrim_id ?? null
        }))
      };
    }
    const caps = user.hotelCapabilities!;
    return { watches: rows.map((r) => projectWatchForHos(r, caps)) };
  });

  app.post('/api/v1/watches/:id/assign-hotel', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { hotelId?: string };
    if (!body.hotelId) throw Errors.validation('hotelId is required', 'معرف الفندق مطلوب');
    lifecycleService.assignToHotel(id, body.hotelId, user, ctx.clockService.nowMs());
    return { watch: lifecycleService.watchRepo.findById(id) };
  });

  app.post('/api/v1/watches/:id/assign-pilgrim', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { pilgrimId?: string };
    if (!body.pilgrimId) throw Errors.validation('pilgrimId is required', 'معرف الحاج مطلوب');
    return { watch: lifecycleService.assignToPilgrim(id, body.pilgrimId, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/return', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.returnWatchStep1(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/complete-reset', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.completeResetStep2(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/keep-transfer', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.keepTransfer(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/simulate-subsequent-transfer-wipe', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.simulateSubsequentTransferWipe(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/maintenance', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.setMaintenance(id, true, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/watches/:id/return-to-pool', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { watch: lifecycleService.setMaintenance(id, false, user, ctx.clockService.nowMs()) };
  });

  app.get('/api/v1/watches/:id/lifecycle', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['hotel_inventory_staff', 'operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watch_lifecycle_read',
      'watch',
      id
    );
    const watch = lifecycleService.watchRepo.findById(id);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id as string | null, ctx.auditService, ctx.clockService.nowMs(), 'watch_lifecycle_read', 'watch', id);
    }
    return { events: lifecycleService.watchRepo.listLifecycleEvents(id) };
  });

  app.get('/api/v1/watches/:id/commands', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watch_commands_read',
      'watch',
      id
    );
    if (user.role === 'hotel_inventory_staff') {
      const watch = lifecycleService.watchRepo.findById(id);
      if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
      requireSameHotel(user, watch.current_hotel_id as string | null, ctx.auditService, ctx.clockService.nowMs(), 'watch_commands_read', 'watch', id);
      return { commands: commandService.commandRepo.listByWatch(id, true) };
    }
    return { commands: commandService.commandRepo.listByWatch(id, false) };
  });

  app.post('/api/v1/watches/:id/commands', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    // Only OPS and ADM may issue small commands (D-029)
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watch_command_issue',
      'watch',
      id
    );
    const body = (request.body ?? {}) as {
      commandType?: 'route_switch' | 'duty_cycle' | 'ping_status';
      targetRouteId?: string;
      dutyCycleMode?: 'normal' | 'sos' | 'standby';
    };
    if (!body.commandType || !['route_switch', 'duty_cycle', 'ping_status'].includes(body.commandType)) {
      throw Errors.validation('commandType must be route_switch, duty_cycle, or ping_status', 'نوع الأمر غير صالح');
    }
    const cmd = commandService.queueCommand({
      watchId: id,
      type: body.commandType,
      targetRouteId: body.targetRouteId,
      dutyCycleMode: body.dutyCycleMode,
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      simNowMs: ctx.clockService.nowMs()
    });
    return { command: cmd };
  });

  app.post('/api/v1/watches/:id/route-sync', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watch_route_sync',
      'watch',
      id
    );
    const watch = lifecycleService.watchRepo.findById(id);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    // HIS strictly limited to own-hotel checkout/reset states (D-029)
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id as string | null, ctx.auditService, ctx.clockService.nowMs(), 'watch_route_sync', 'watch', id);
      if (watch.pool_status !== 'available' && watch.pool_status !== 'returned_pending_reset') {
        throw Errors.forbidden(
          'HIS may run Route Sync only during checkout/reset for available or returned_pending_reset watches',
          'موظف المخزون مسموح له بمزامنة المسار فقط أثناء التسليم أو إعادة الضبط'
        );
      }
    }

    const body = (request.body ?? {}) as { routeId?: string };
    if (!body.routeId) throw Errors.validation('routeId is required', 'معرف المسار مطلوب');
    const r = ctx.db
      .prepare('SELECT id, hotel_id, is_approved, version, waypoints_json, published_at_sim_ms FROM waypoint_routes WHERE id = ?')
      .get(body.routeId) as {
      id: string;
      hotel_id: string | null;
      is_approved: number;
      version: number;
      waypoints_json: string;
      published_at_sim_ms: number;
    } | undefined;
    if (!r) throw Errors.notFound('Route not found', 'المسار غير موجود');

    // D-053: Only OPS/ADM-approved routes may be synced/provisioned onto watches.
    if (Number(r.is_approved) !== 1) {
      ctx.auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'watch_route_sync',
        targetType: 'route',
        targetId: r.id,
        outcome: 'denied',
        simTimestampMs: ctx.clockService.nowMs(),
        metadata: { reason: 'route_not_approved', watchId: id }
      });
      throw Errors.forbidden(
        'Only OPS/ADM-approved routes can be synced to watches',
        'لا يمكن مزامنة إلا المسارات المعتمدة من العمليات أو الإدارة'
      );
    }
    if (user.role === 'hotel_inventory_staff' && r.hotel_id !== null && r.hotel_id !== user.hotelId) {
      ctx.auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'watch_route_sync',
        targetType: 'route',
        targetId: r.id,
        outcome: 'denied',
        simTimestampMs: ctx.clockService.nowMs(),
        metadata: { reason: 'cross_hotel_route_blocked', watchId: id, routeHotelId: r.hotel_id }
      });
      throw Errors.forbidden(
        'Cannot sync another hotel route to this watch',
        'لا يمكن مزامنة مسار فندق آخر على هذه الساعة'
      );
    }

    const route: WaypointRoute = {
      id: r.id,
      version: r.version,
      publishedAtSimMs: r.published_at_sim_ms,
      waypoints: JSON.parse(r.waypoints_json)
    };
    const cmd = commandService.queueCommand({
      watchId: id,
      type: 'route_sync',
      route,
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      simNowMs: ctx.clockService.nowMs()
    });
    return { command: cmd };
  });

  const authorizeWatchHandoverOrWipeAccess = (
    user: ReturnType<typeof ctx.requireAuth>,
    watchId: string,
    action: string,
    simNowMs: number
  ) => {
    requireRole(
      user,
      ['hotel_inventory_staff', 'hotel_operations_staff', 'operations_room_operator', 'system_admin'],
      ctx.auditService,
      simNowMs,
      action,
      'watch',
      watchId
    );
    const watch = lifecycleService.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (user.role === 'hotel_inventory_staff' || user.role === 'hotel_operations_staff') {
      requireSameHotel(
        user,
        (watch.current_hotel_id as string | null) ?? null,
        ctx.auditService,
        simNowMs,
        action,
        'watch',
        watchId
      );
    }
    return watch;
  };

  // Feature 003 Phase 3 T3.4 — Staff handover readiness checklist (zero location/SOS/ritual history exposed to HIS)
  app.post('/api/v1/watches/:id/handover', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    const watch = authorizeWatchHandoverOrWipeAccess(user, id, 'watch_handover_record', simNowMs);

    const body = (request.body ?? {}) as {
      packageId?: unknown;
      packageComplete?: boolean;
      gpsPermissionOk?: boolean;
      soundTestOk?: boolean;
      airplaneReloadOk?: boolean;
    };
    let validatedPackageId: string | null = null;
    if (body.packageId !== undefined && body.packageId !== null) {
      if (typeof body.packageId !== 'string' || !body.packageId.trim()) {
        throw Errors.validation('packageId must be a non-empty string', 'معرف الحزمة غير صالح');
      }
      const pkgId = body.packageId.trim();
      const pkgRow = ctx.db
        .prepare('SELECT id, hotel_id FROM hotel_packages WHERE id = ?')
        .get(pkgId) as { id: string; hotel_id: string } | undefined;
      if (!pkgRow) {
        throw Errors.notFound('Hotel package not found', 'حزمة الفندق غير موجودة');
      }
      if (watch.current_hotel_id && pkgRow.hotel_id !== watch.current_hotel_id) {
        ctx.auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'watch_handover_record',
          targetType: 'hotel_package',
          targetId: pkgId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'cross_hotel_package_blocked', watchId: id }
        });
        throw Errors.forbidden(
          'Hotel package does not belong to the watch hotel',
          'حزمة الفندق لا تخص فندق هذه الساعة'
        );
      }
      validatedPackageId = pkgRow.id;
    }

    const packageComplete = body.packageComplete === true ? 1 : 0;
    const gpsPermissionOk = body.gpsPermissionOk === true ? 1 : 0;
    const soundTestOk = body.soundTestOk === true ? 1 : 0;
    const airplaneReloadOk = body.airplaneReloadOk === true ? 1 : 0;
    const status =
      packageComplete === 1 && gpsPermissionOk === 1 && soundTestOk === 1 && airplaneReloadOk === 1
        ? 'ready'
        : 'pending';
    const handoverId = `HO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const wallTimestamp = new Date().toISOString();

    ctx.db
      .prepare(`
        INSERT INTO watch_handovers (
          id, watch_id, hotel_id, package_id,
          package_complete, gps_permission_ok, sound_test_ok, airplane_reload_ok,
          status, verified_by_user_id, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        handoverId,
        id,
        (watch.current_hotel_id as string | null) ?? null,
        validatedPackageId,
        packageComplete,
        gpsPermissionOk,
        soundTestOk,
        airplaneReloadOk,
        status,
        user.id,
        simNowMs,
        wallTimestamp
      );

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'watch_handover_recorded',
      targetType: 'watch_handovers',
      targetId: handoverId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { watchId: id, status, packageComplete, gpsPermissionOk, soundTestOk, airplaneReloadOk }
    });

    return {
      handover: {
        id: handoverId,
        watchId: id,
        hotelId: (watch.current_hotel_id as string | null) ?? null,
        packageId: validatedPackageId,
        packageComplete: packageComplete === 1,
        gpsPermissionOk: gpsPermissionOk === 1,
        soundTestOk: soundTestOk === 1,
        airplaneReloadOk: airplaneReloadOk === 1,
        status,
        verifiedByUserId: user.id,
        simTimestampMs: simNowMs,
        wallTimestamp
      }
    };
  });

  app.get('/api/v1/watches/:id/handover/latest', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    authorizeWatchHandoverOrWipeAccess(user, id, 'watch_handover_read', simNowMs);
    const row = ctx.db
      .prepare('SELECT * FROM watch_handovers WHERE watch_id = ? ORDER BY sim_timestamp_ms DESC, rowid DESC LIMIT 1')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return { handover: null };
    return {
      handover: {
        id: String(row.id),
        watchId: String(row.watch_id),
        hotelId: (row.hotel_id as string | null) ?? null,
        packageId: (row.package_id as string | null) ?? null,
        packageComplete: Number(row.package_complete) === 1,
        gpsPermissionOk: Number(row.gps_permission_ok) === 1,
        soundTestOk: Number(row.sound_test_ok) === 1,
        airplaneReloadOk: Number(row.airplane_reload_ok) === 1,
        status: String(row.status),
        verifiedByUserId: String(row.verified_by_user_id),
        simTimestampMs: Number(row.sim_timestamp_ms),
        wallTimestamp: String(row.wall_timestamp)
      }
    };
  });

  // Feature 003 Phase 3 T3.5 — Honest device wipe report (server computes wipe_confirmed = indexeddb && cache)
  app.post('/api/v1/watches/:id/wipe-report', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    const watch = authorizeWatchHandoverOrWipeAccess(user, id, 'watch_device_wipe_report', simNowMs);

    const body = (request.body ?? {}) as {
      unsentEventsAction?: string;
      unsentEventsCount?: number;
      indexeddbWiped?: boolean;
      cacheWiped?: boolean;
      failureNote?: string | null;
    };
    const action = body.unsentEventsAction;
    if (action !== 'none' && action !== 'flushed' && action !== 'handed_over') {
      throw Errors.validation(
        "unsentEventsAction must be 'none', 'flushed', or 'handed_over'",
        'إجراء الأحداث غير المرسلة غير صالح'
      );
    }
    const unsentEventsCount =
      typeof body.unsentEventsCount === 'number' && Number.isInteger(body.unsentEventsCount) && body.unsentEventsCount >= 0
        ? body.unsentEventsCount
        : 0;
    const indexeddbWiped = body.indexeddbWiped === true ? 1 : 0;
    const cacheWiped = body.cacheWiped === true ? 1 : 0;
    // Server computes wipe_confirmed strictly from the two verified deletion booleans (D-056, FR-027)
    const wipeConfirmed = indexeddbWiped === 1 && cacheWiped === 1 ? 1 : 0;
    const failureNote = typeof body.failureNote === 'string' && body.failureNote.trim() ? body.failureNote.trim() : null;
    const wipeId = `WIPE-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const wallTimestamp = new Date().toISOString();

    ctx.db
      .prepare(`
        INSERT INTO watch_device_wipes (
          id, watch_id, hotel_id, unsent_events_action, unsent_events_count,
          indexeddb_wiped, cache_wiped, wipe_confirmed, failure_note,
          actor_user_id, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        wipeId,
        id,
        (watch.current_hotel_id as string | null) ?? null,
        action,
        unsentEventsCount,
        indexeddbWiped,
        cacheWiped,
        wipeConfirmed,
        failureNote,
        user.id,
        simNowMs,
        wallTimestamp
      );

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'watch_device_wipe_reported',
      targetType: 'watch_device_wipes',
      targetId: wipeId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { watchId: id, unsentEventsAction: action, unsentEventsCount, indexeddbWiped, cacheWiped, wipeConfirmed }
    });

    return {
      wipeReport: {
        id: wipeId,
        watchId: id,
        hotelId: (watch.current_hotel_id as string | null) ?? null,
        unsentEventsAction: action,
        unsentEventsCount,
        indexeddbWiped: indexeddbWiped === 1,
        cacheWiped: cacheWiped === 1,
        wipeConfirmed: wipeConfirmed === 1,
        failureNote,
        actorUserId: user.id,
        simTimestampMs: simNowMs,
        wallTimestamp
      }
    };
  });

  app.get('/api/v1/watches/:id/wipe-reports', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    authorizeWatchHandoverOrWipeAccess(user, id, 'watch_device_wipe_read', simNowMs);
    const rows = ctx.db
      .prepare('SELECT * FROM watch_device_wipes WHERE watch_id = ? ORDER BY sim_timestamp_ms DESC, rowid DESC')
      .all(id) as Array<Record<string, unknown>>;
    return {
      wipeReports: rows.map((row) => ({
        id: String(row.id),
        watchId: String(row.watch_id),
        hotelId: (row.hotel_id as string | null) ?? null,
        unsentEventsAction: String(row.unsent_events_action),
        unsentEventsCount: Number(row.unsent_events_count),
        indexeddbWiped: Number(row.indexeddb_wiped) === 1,
        cacheWiped: Number(row.cache_wiped) === 1,
        wipeConfirmed: Number(row.wipe_confirmed) === 1,
        failureNote: (row.failure_note as string | null) ?? null,
        actorUserId: String(row.actor_user_id),
        simTimestampMs: Number(row.sim_timestamp_ms),
        wallTimestamp: String(row.wall_timestamp)
      }))
    };
  });
}
