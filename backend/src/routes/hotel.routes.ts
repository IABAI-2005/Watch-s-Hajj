import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireRole, requireSameHotel } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import { HotelRepository } from '../repositories/hotel.repository.ts';
import type { AppContext } from '../context.ts';

export function registerHotelRoutes(app: FastifyInstance, ctx: AppContext): void {
  const hotelRepo = new HotelRepository(ctx.db);

  app.get('/api/v1/hotels', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'hotels_list',
      'hotel'
    );
    return { hotels: hotelRepo.listAll() };
  });

  app.get('/api/v1/hotels/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['system_admin', 'operations_room_operator', 'hotel_inventory_staff', 'hotel_operations_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'hotel_read',
      'hotel',
      id
    );
    requireSameHotel(user, id, ctx.auditService, ctx.clockService.nowMs(), 'hotel_read', 'hotel', id);
    const hotel = hotelRepo.findById(id);
    if (!hotel) throw Errors.notFound('Hotel not found', 'الفندق غير موجود');
    return { hotel };
  });

  app.post('/api/v1/hotels', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'hotel_create', 'hotel');
    const body = (request.body ?? {}) as {
      id?: string;
      name_en?: string;
      name_ar?: string;
      code?: string;
      lat?: number;
      lon?: number;
      tier1_routing_mode?: string;
      cap_device_health?: number;
      cap_live_location?: number;
      cap_route_compliance_off_route?: number;
      cap_sos_awareness_readonly?: number;
      cap_sos_response?: number;
    };
    if (!body.name_en || !body.name_ar || !body.code) {
      throw Errors.validation('name_en, name_ar, and code are required', 'الاسم والكود مطلوبان');
    }
    const id = body.id || `H-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const hotel = hotelRepo.create({
      id,
      nameEn: body.name_en,
      nameAr: body.name_ar,
      code: body.code,
      lat: body.lat ?? null,
      lon: body.lon ?? null,
      tier1RoutingMode: body.tier1_routing_mode ?? 'supervisor_only',
      caps: [
        body.cap_device_health ? 1 : 0,
        body.cap_live_location ? 1 : 0,
        body.cap_route_compliance_off_route ? 1 : 0,
        body.cap_sos_awareness_readonly ? 1 : 0,
        body.cap_sos_response ? 1 : 0
      ]
    });
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'hotel_create', targetType: 'hotel', targetId: id,
      outcome: 'allowed', simTimestampMs: ctx.clockService.nowMs()
    });
    return { hotel };
  });

  app.patch('/api/v1/hotels/:id/capabilities', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'hotel_capabilities_update', 'hotel', id);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const existing = hotelRepo.findById(id);
    if (!existing) throw Errors.notFound('Hotel not found', 'الفندق غير موجود');

    const nextMode = (body.tier1_routing_mode ?? existing.tier1_routing_mode) as string;
    const nextSosResp = body.cap_sos_response !== undefined ? Number(Boolean(body.cap_sos_response)) : Number(existing.cap_sos_response);
    const nextOffRoute =
      body.cap_route_compliance_off_route !== undefined
        ? Number(Boolean(body.cap_route_compliance_off_route))
        : Number(existing.cap_route_compliance_off_route);

    // Category B technical guard: prevent hotel_only with zero response capabilities
    if (nextMode === 'hotel_only' && nextSosResp === 0 && nextOffRoute === 0) {
      throw Errors.validation(
        'hotel_only routing requires cap_sos_response or cap_route_compliance_off_route',
        'وضع توجيه الفندق فقط يتطلب تفعيل صلاحية الاستجابة للطوارئ أو الانحراف'
      );
    }

    const updated = hotelRepo.updateCapabilities(id, {
      tier1_routing_mode: nextMode,
      cap_device_health: body.cap_device_health !== undefined ? Number(Boolean(body.cap_device_health)) : undefined,
      cap_live_location: body.cap_live_location !== undefined ? Number(Boolean(body.cap_live_location)) : undefined,
      cap_route_compliance_off_route: nextOffRoute,
      cap_sos_awareness_readonly:
        body.cap_sos_awareness_readonly !== undefined ? Number(Boolean(body.cap_sos_awareness_readonly)) : undefined,
      cap_sos_response: nextSosResp,
      cap_journey_operations:
        body.cap_journey_operations !== undefined ? Number(Boolean(body.cap_journey_operations)) : undefined
    });
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'hotel_capabilities_update', targetType: 'hotel', targetId: id,
      outcome: 'allowed', simTimestampMs: ctx.clockService.nowMs(), metadata: body
    });
    return { hotel: updated };
  });
}
