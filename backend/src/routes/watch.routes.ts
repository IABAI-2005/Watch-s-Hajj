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
      .prepare('SELECT id, version, waypoints_json, published_at_sim_ms FROM waypoint_routes WHERE id = ?')
      .get(body.routeId) as { id: string; version: number; waypoints_json: string; published_at_sim_ms: number } | undefined;
    if (!r) throw Errors.notFound('Route not found', 'المسار غير موجود');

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
}
