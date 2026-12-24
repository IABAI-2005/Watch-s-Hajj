import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import { GroupRepository } from '../repositories/group.repository.ts';
import { RouteRepository } from '../repositories/route.repository.ts';
import type { AppContext } from '../context.ts';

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
      ['system_admin', 'operations_room_operator', 'group_supervisor', 'hotel_inventory_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'routes_list',
      'route'
    );
    const rows =
      user.role === 'group_supervisor'
        ? routeRepo.listForGroups(user.groupIds)
        : routeRepo.listAll();
    return {
      routes: rows.map((r) => ({
        ...r,
        waypoints: JSON.parse(String(r.waypoints_json))
      }))
    };
  });

  app.post('/api/v1/routes', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'route_create', 'route');
    const body = (request.body ?? {}) as {
      id?: string;
      group_id?: string | null;
      name_en?: string;
      name_ar?: string;
      version?: number;
      waypoints?: unknown[];
    };
    if (!body.name_en || !body.name_ar || !Array.isArray(body.waypoints)) {
      throw Errors.validation('name_en, name_ar, and waypoints are required', 'الاسم ونقاط المسار مطلوبة');
    }
    const id = body.id || `R-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    ctx.db
      .prepare(`
        INSERT INTO waypoint_routes (id, group_id, name_en, name_ar, version, waypoints_json, published_at_sim_ms, is_approved, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
      `)
      .run(
        id,
        body.group_id ?? null,
        body.name_en,
        body.name_ar,
        body.version ?? 1,
        JSON.stringify(body.waypoints),
        ctx.clockService.nowMs(),
        new Date().toISOString()
      );
    return { route: routeRepo.findById(id) };
  });

  app.patch('/api/v1/routes/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'route_update', 'route', id);
    const existing = routeRepo.findById(id);
    if (!existing) throw Errors.notFound('Route not found', 'المسار غير موجود');
    const body = (request.body ?? {}) as { name_en?: string; name_ar?: string; version?: number; waypoints?: unknown[] };
    ctx.db
      .prepare('UPDATE waypoint_routes SET name_en = ?, name_ar = ?, version = ?, waypoints_json = ?, published_at_sim_ms = ? WHERE id = ?')
      .run(
        body.name_en ?? String(existing.name_en),
        body.name_ar ?? String(existing.name_ar),
        body.version ?? Number(existing.version) + 1,
        body.waypoints ? JSON.stringify(body.waypoints) : String(existing.waypoints_json),
        ctx.clockService.nowMs(),
        id
      );
    return { route: routeRepo.findById(id) };
  });
}
