import type { FastifyInstance } from 'fastify';
import type { LoRaPayload } from '@spw/watch-core';
import { requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';
import type { CommandService } from '../services/command.service.ts';

export function registerTelemetryRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  commandService: CommandService
): void {
  // Browser Virtual Watch UI authenticates with HTTP-only session cookie (OPS / ADM only).
  // A real pilgrim phone uses the separate watch-scoped session (D-052): it may only write
  // for the watch bound to its access code; every other watch id is refused and audited.
  app.post('/api/v1/telemetry/uplink', async (request) => {
    const payload = request.body as LoRaPayload;
    const now = ctx.clockService.nowMs();
    const user = ctx.tryAuth(request);

    if (user && (user.role === 'operations_room_operator' || user.role === 'system_admin')) {
      return commandService.ingestUplink(payload);
    }

    const session = ctx.tryWatchSession(request);
    if (!session) {
      if (user) {
        requireRole(
          user,
          ['operations_room_operator', 'system_admin'],
          ctx.auditService,
          now,
          'telemetry_uplink',
          'watch',
          payload?.watchId ?? undefined
        );
      }
      throw Errors.unauthorized();
    }

    if (!payload || typeof payload !== 'object' || payload.watchId !== session.watchId) {
      ctx.auditService.log({
        actorUserId: null,
        actorRole: 'watch_device',
        actorHotelId: null,
        action: 'telemetry_uplink',
        targetType: 'watch',
        targetId: payload && typeof payload.watchId === 'string' ? payload.watchId : null,
        outcome: 'denied',
        simTimestampMs: now,
        metadata: { reason: 'watch_session_scope_mismatch', sessionWatchId: session.watchId }
      });
      throw Errors.forbidden(
        'Watch session may only report for its own watch',
        'جلسة الساعة مسموح لها بالإبلاغ عن ساعتها فقط'
      );
    }

    // A phone has no authoritative simulation clock: stamp `simTimestampMs` with the server
    // simulation clock for escalation consistency, while NEVER overwriting device `recordedAtMs`
    // or `gpsTimestampMs` (D-056).
    const recordedAtMs =
      typeof payload.recordedAtMs === 'number' && Number.isFinite(payload.recordedAtMs)
        ? payload.recordedAtMs
        : undefined;
    const gpsTimestampMs =
      typeof payload.gpsTimestampMs === 'number' && Number.isFinite(payload.gpsTimestampMs)
        ? payload.gpsTimestampMs
        : payload.gpsTimestampMs === null
          ? null
          : undefined;
    const result = commandService.ingestUplink({
      ...payload,
      simTimestampMs: now,
      recordedAtMs,
      gpsTimestampMs
    });
    ctx.auditService.log({
      actorUserId: null,
      actorRole: 'watch_device',
      actorHotelId: null,
      action: 'telemetry_uplink',
      targetType: 'watch',
      targetId: session.watchId,
      outcome: 'allowed',
      simTimestampMs: now,
      metadata: {
        codeId: session.codeId,
        clientEventId: payload.clientEventId,
        eventType: payload.eventType,
        deduplicated: result.deduplicated
      }
    });
    return result;
  });

  app.get('/api/v1/watches/:id/device-state', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'watch_device_state_read',
      'watch',
      id
    );
    return commandService.getDeviceState(id);
  });
}
