import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { precomputeRouteTurnPoints, type ActivityTimeWindow, type WaypointRoute } from '@spw/watch-core';
import { hasJourneyOperationsCapability, requireRole, requireSameHotel } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import { GroupRepository } from '../repositories/group.repository.ts';
import { RouteRepository } from '../repositories/route.repository.ts';
import type { AppContext } from '../context.ts';

function parseJsonArray<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function formatRoute(row: Record<string, unknown>) {
  return {
    ...row,
    waypoints: parseJsonArray<{ lat: number; lon: number; labelEn?: string; labelAr?: string }>(row.waypoints_json),
    activityTimes: parseJsonArray<ActivityTimeWindow>(row.activity_times_json),
    turnPoints: parseJsonArray(row.turn_points_json)
  };
}

function validateWaypoints(raw: unknown): Array<{ lat: number; lon: number; labelEn?: string; labelAr?: string }> {
  if (!Array.isArray(raw) || raw.length < 2) {
    throw Errors.validation('waypoints must be an array with at least 2 points', 'يجب أن يحتوي المسار على نقطتين على الأقل');
  }
  return raw.map((p) => {
    if (!p || typeof p !== 'object') {
      throw Errors.validation('Invalid waypoint object', 'نقطة مسار غير صالحة');
    }
    const obj = p as Record<string, unknown>;
    if (typeof obj.lat !== 'number' || !Number.isFinite(obj.lat) || typeof obj.lon !== 'number' || !Number.isFinite(obj.lon)) {
      throw Errors.validation('Each waypoint requires numeric lat and lon', 'كل نقطة مسار تتطلب إحداثيات رقمية');
    }
    if (obj.lat < -90 || obj.lat > 90 || obj.lon < -180 || obj.lon > 180) {
      throw Errors.validation(
        'Waypoint coordinates must be within valid latitude (-90..90) and longitude (-180..180) bounds',
        'يجب أن تكون إحداثيات نقاط المسار ضمن النطاق الجغرافي الصحيح'
      );
    }
    return {
      lat: obj.lat,
      lon: obj.lon,
      ...(typeof obj.labelEn === 'string' && obj.labelEn.trim() ? { labelEn: obj.labelEn.trim() } : {}),
      ...(typeof obj.labelAr === 'string' && obj.labelAr.trim() ? { labelAr: obj.labelAr.trim() } : {})
    };
  });
}

function validateActivityTimes(raw: unknown): ActivityTimeWindow[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw Errors.validation('activityTimes must be an array', 'أوقات الأنشطة يجب أن تكون مصفوفة');
  }
  return raw.map((item) => {
    if (!item || typeof item !== 'object') {
      throw Errors.validation('Invalid activity time entry', 'وقت نشاط غير صالح');
    }
    const obj = item as Record<string, unknown>;
    const labelAr = typeof obj.labelAr === 'string' ? obj.labelAr.trim() : '';
    const labelEn = typeof obj.labelEn === 'string' ? obj.labelEn.trim() : '';
    if (!labelAr || !labelEn || typeof obj.startsAtMs !== 'number' || !Number.isFinite(obj.startsAtMs)) {
      throw Errors.validation(
        'Each activityTime requires labelAr, labelEn, and numeric startsAtMs',
        'كل وقت نشاط يتطلب الاسم بالعربية والإنجليزية ووقت البداية'
      );
    }
    let endsAtMs: number | undefined;
    if (obj.endsAtMs !== undefined && obj.endsAtMs !== null) {
      if (typeof obj.endsAtMs !== 'number' || !Number.isFinite(obj.endsAtMs) || obj.endsAtMs < obj.startsAtMs) {
        throw Errors.validation(
          'activityTime endsAtMs must be a finite timestamp greater than or equal to startsAtMs',
          'يجب أن يكون وقت نهاية النشاط مساوياً أو لاحقاً لوقت البداية'
        );
      }
      endsAtMs = obj.endsAtMs;
    }
    return {
      ...(typeof obj.stageId === 'string' && obj.stageId.trim() ? { stageId: obj.stageId.trim() } : {}),
      labelAr,
      labelEn,
      startsAtMs: obj.startsAtMs,
      ...(endsAtMs !== undefined ? { endsAtMs } : {})
    };
  });
}

export function registerGroupRouteRoutes(app: FastifyInstance, ctx: AppContext): void {
  const groupRepo = new GroupRepository(ctx.db);
  const routeRepo = new RouteRepository(ctx.db);

  app.get('/api/v1/groups', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['system_admin', 'operations_room_operator', 'group_supervisor'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'groups_list',
      'group'
    );
    const groups =
      user.role === 'group_supervisor'
        ? groupRepo.listByIds(user.groupIds)
        : groupRepo.listAll();
    return {
      groups: groups.map((g) => ({
        ...g,
        assembly_points: groupRepo.listAssemblyPoints(String(g.id))
      }))
    };
  });

  app.post('/api/v1/groups', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'group_create', 'group');
    const body = (request.body ?? {}) as { id?: string; name_en?: string; name_ar?: string; tier1_routing_mode?: string | null };
    if (!body.name_en || !body.name_ar) throw Errors.validation('name_en and name_ar required', 'الاسم مطلوب');
    const id = body.id || `G-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    ctx.db
      .prepare('INSERT INTO pilgrim_groups (id, name_en, name_ar, default_route_id, tier1_routing_mode, created_at) VALUES (?, ?, ?, NULL, ?, ?)')
      .run(id, body.name_en, body.name_ar, body.tier1_routing_mode ?? null, new Date().toISOString());
    return { group: ctx.db.prepare('SELECT * FROM pilgrim_groups WHERE id = ?').get(id) };
  });

  app.patch('/api/v1/groups/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'group_update', 'group', id);
    const body = (request.body ?? {}) as { name_en?: string; name_ar?: string; tier1_routing_mode?: string | null };
    const existing = ctx.db.prepare('SELECT * FROM pilgrim_groups WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) throw Errors.notFound('Group not found', 'المجموعة غير موجودة');
    ctx.db
      .prepare('UPDATE pilgrim_groups SET name_en = ?, name_ar = ?, tier1_routing_mode = ? WHERE id = ?')
      .run(
        body.name_en ?? String(existing.name_en),
        body.name_ar ?? String(existing.name_ar),
        body.tier1_routing_mode !== undefined ? body.tier1_routing_mode : (existing.tier1_routing_mode as string | null),
        id
      );
    return { group: ctx.db.prepare('SELECT * FROM pilgrim_groups WHERE id = ?').get(id) };
  });

  app.post('/api/v1/groups/:id/assembly-points', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'assembly_point_create', 'group', id);
    const body = (request.body ?? {}) as { name_en?: string; name_ar?: string; lat?: number; lon?: number; radius_m?: number };
    if (!body.name_en || !body.name_ar || typeof body.lat !== 'number' || typeof body.lon !== 'number') {
      throw Errors.validation('name_en, name_ar, lat, lon required', 'الحقول المطلوبة ناقصة');
    }
    const apId = `AP-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    ctx.db
      .prepare('INSERT INTO assembly_points (id, group_id, name_en, name_ar, lat, lon, radius_m) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(apId, id, body.name_en, body.name_ar, body.lat, body.lon, body.radius_m ?? 20);
    return { assemblyPoint: ctx.db.prepare('SELECT * FROM assembly_points WHERE id = ?').get(apId) };
  });

  app.get('/api/v1/routes', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['system_admin', 'operations_room_operator', 'group_supervisor', 'hotel_inventory_staff', 'hotel_operations_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'routes_list',
      'route'
    );
    let rows: Array<Record<string, unknown>>;
    if (user.role === 'group_supervisor') {
      rows = routeRepo.listForGroups(user.groupIds);
    } else if (user.role === 'hotel_operations_staff') {
      rows = user.hotelId ? routeRepo.listForHotel(user.hotelId, true) : [];
    } else if (user.role === 'hotel_inventory_staff') {
      rows = user.hotelId ? routeRepo.listForHotel(user.hotelId, false) : [];
    } else {
      rows = routeRepo.listAll();
    }
    return { routes: rows.map(formatRoute) };
  });

  app.post('/api/v1/routes', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['system_admin', 'hotel_operations_staff'],
      ctx.auditService,
      simNowMs,
      'route_create',
      'route'
    );

    const isHos = user.role === 'hotel_operations_staff';
    if (isHos && !hasJourneyOperationsCapability(user)) {
      ctx.auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'route_create',
        targetType: 'route',
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'cap_journey_operations_disabled' }
      });
      throw Errors.forbidden(
        'cap_journey_operations capability is required to author hotel route drafts',
        'صلاحية عمليات الرحلات مطلوبة لإنشاء مسودات مسارات الفندق'
      );
    }

    const body = (request.body ?? {}) as {
      id?: string;
      group_id?: string | null;
      name_en?: string;
      name_ar?: string;
      version?: number;
      waypoints?: unknown;
      activityTimes?: unknown;
    };
    const nameEn = typeof body.name_en === 'string' ? body.name_en.trim() : '';
    const nameAr = typeof body.name_ar === 'string' ? body.name_ar.trim() : '';
    if (!nameEn || !nameAr) {
      throw Errors.validation('name_en, name_ar, and waypoints are required', 'الاسم ونقاط المسار مطلوبة');
    }
    const waypoints = validateWaypoints(body.waypoints);
    const activityTimes = validateActivityTimes(body.activityTimes);

    const id = body.id || `R-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const hotelId = isHos ? user.hotelId : null;
    // D-053: HOS-authored routes are ALWAYS forced to is_approved = 0; ADM global routes stay is_approved = 1.
    const isApproved = isHos ? 0 : 1;
    const version = typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 1 ? body.version : 1;
    const turnPointsJson = isApproved === 1
      ? JSON.stringify(
          precomputeRouteTurnPoints({ id, version, publishedAtSimMs: simNowMs, waypoints })
        )
      : null;

    ctx.db
      .prepare(`
        INSERT INTO waypoint_routes (
          id, group_id, hotel_id, name_en, name_ar, version,
          waypoints_json, activity_times_json, turn_points_json,
          published_at_sim_ms, is_approved, approved_by_user_id, approved_at, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        id,
        body.group_id ?? null,
        hotelId,
        nameEn,
        nameAr,
        version,
        JSON.stringify(waypoints),
        activityTimes ? JSON.stringify(activityTimes) : null,
        turnPointsJson,
        simNowMs,
        isApproved,
        isApproved === 1 ? user.id : null,
        isApproved === 1 ? new Date().toISOString() : null,
        new Date().toISOString()
      );

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: isHos ? 'hotel_route_draft_created' : 'route_created',
      targetType: 'route',
      targetId: id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { hotelId, isApproved }
    });

    return { route: formatRoute(routeRepo.findById(id)!) };
  });

  app.patch('/api/v1/routes/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['system_admin', 'hotel_operations_staff'],
      ctx.auditService,
      simNowMs,
      'route_update',
      'route',
      id
    );
    const existing = routeRepo.findById(id);
    if (!existing) throw Errors.notFound('Route not found', 'المسار غير موجود');

    const isHos = user.role === 'hotel_operations_staff';
    if (isHos) {
      if (!hasJourneyOperationsCapability(user)) {
        ctx.auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'route_update',
          targetType: 'route',
          targetId: id,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'cap_journey_operations_disabled' }
        });
        throw Errors.forbidden('cap_journey_operations capability is required', 'صلاحية عمليات الرحلات مطلوبة');
      }
      requireSameHotel(
        user,
        (existing.hotel_id as string | null) ?? null,
        ctx.auditService,
        simNowMs,
        'route_update',
        'route',
        id
      );
    }

    const body = (request.body ?? {}) as {
      name_en?: string;
      name_ar?: string;
      version?: number;
      waypoints?: unknown;
      activityTimes?: unknown;
    };
    const nextWaypoints =
      body.waypoints !== undefined
        ? JSON.stringify(validateWaypoints(body.waypoints))
        : String(existing.waypoints_json);
    const nextActivityTimes =
      body.activityTimes !== undefined
        ? (() => {
            const parsed = validateActivityTimes(body.activityTimes);
            return parsed ? JSON.stringify(parsed) : null;
          })()
        : ((existing.activity_times_json as string | null) ?? null);
    const nextVersion = body.version ?? Number(existing.version) + 1;

    // D-053: Any HOS edit resets approval to 0 and clears approver + turn points until OPS re-approves.
    const nextApproved = isHos ? 0 : Number(existing.is_approved);
    const nextApprovedBy = isHos ? null : ((existing.approved_by_user_id as string | null) ?? null);
    const nextApprovedAt = isHos ? null : ((existing.approved_at as string | null) ?? null);
    const nextTurnPoints = isHos ? null : ((existing.turn_points_json as string | null) ?? null);

    let nextNameEn = String(existing.name_en);
    if (body.name_en !== undefined) {
      const trimmed = typeof body.name_en === 'string' ? body.name_en.trim() : '';
      if (!trimmed) {
        throw Errors.validation('name_en cannot be empty', 'الاسم بالإنجليزية لا يمكن أن يكون فارغاً');
      }
      nextNameEn = trimmed;
    }
    let nextNameAr = String(existing.name_ar);
    if (body.name_ar !== undefined) {
      const trimmed = typeof body.name_ar === 'string' ? body.name_ar.trim() : '';
      if (!trimmed) {
        throw Errors.validation('name_ar cannot be empty', 'الاسم بالعربية لا يمكن أن يكون فارغاً');
      }
      nextNameAr = trimmed;
    }

    ctx.db
      .prepare(`
        UPDATE waypoint_routes
        SET name_en = ?, name_ar = ?, version = ?, waypoints_json = ?, activity_times_json = ?,
            turn_points_json = ?, is_approved = ?, approved_by_user_id = ?, approved_at = ?,
            published_at_sim_ms = ?
        WHERE id = ?
      `)
      .run(
        nextNameEn,
        nextNameAr,
        nextVersion,
        nextWaypoints,
        nextActivityTimes,
        nextTurnPoints,
        nextApproved,
        nextApprovedBy,
        nextApprovedAt,
        simNowMs,
        id
      );

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: isHos ? 'hotel_route_draft_updated' : 'route_updated',
      targetType: 'route',
      targetId: id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { isApproved: nextApproved }
    });

    return { route: formatRoute(routeRepo.findById(id)!) };
  });

  // D-053: OPS/ADM explicit route approval gate — deterministically computes turn_points_json.
  app.post('/api/v1/routes/:id/approve', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      simNowMs,
      'route_approve',
      'route',
      id
    );

    const existing = routeRepo.findById(id);
    if (!existing) throw Errors.notFound('Route not found', 'المسار غير موجود');

    const waypoints = parseJsonArray<{ lat: number; lon: number; labelEn?: string; labelAr?: string }>(
      existing.waypoints_json
    );
    const routeObj: WaypointRoute = {
      id: String(existing.id),
      version: Number(existing.version) || 1,
      publishedAtSimMs: Number(existing.published_at_sim_ms) || simNowMs,
      waypoints
    };
    const turnPoints = precomputeRouteTurnPoints(routeObj);
    const approvedAt = new Date().toISOString();

    ctx.db
      .prepare(`
        UPDATE waypoint_routes
        SET is_approved = 1, turn_points_json = ?, approved_by_user_id = ?, approved_at = ?
        WHERE id = ?
      `)
      .run(JSON.stringify(turnPoints), user.id, approvedAt, id);

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'route_approved',
      targetType: 'route',
      targetId: id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { turnPointsCount: turnPoints.length, hotelId: existing.hotel_id ?? null }
    });

    return { route: formatRoute(routeRepo.findById(id)!) };
  });
}
