import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';
import type { FieldIoTService } from '../services/field-iot.service.ts';

export function registerFieldIoTRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  fieldIoTService: FieldIoTService
): void {
  app.post('/api/v1/field-iot/uplink', async (request) => {
    const now = ctx.clockService.nowMs();

    // Existing operator/admin path is unchanged (same role check, same audit action).
    const user = ctx.tryAuth(request);
    if (user && (user.role === 'operations_room_operator' || user.role === 'system_admin')) {
      return fieldIoTService.ingestUplink(request.body, user, now);
    }

    // Watch-scoped pilgrim session (D-052): body.watchId must equal the session's watch.
    const session = ctx.tryWatchSession(request);
    if (!session) {
      if (user) {
        requireRole(
          user,
          ['operations_room_operator', 'system_admin'],
          ctx.auditService,
          now,
          'field_iot_uplink',
          'field_iot_events'
        );
      }
      throw Errors.unauthorized();
    }
    const body = request.body as { watchId?: unknown } | null;
    if (!body || typeof body !== 'object' || body.watchId !== session.watchId) {
      ctx.auditService.log({
        actorUserId: null,
        actorRole: 'watch_device',
        actorHotelId: null,
        action: 'field_iot_uplink',
        targetType: 'field_iot_events',
        targetId: typeof body?.watchId === 'string' ? body.watchId : null,
        outcome: 'denied',
        simTimestampMs: now,
        metadata: { reason: 'watch_session_scope_mismatch', sessionWatchId: session.watchId }
      });
      throw Errors.forbidden(
        'Watch session may only report for its own watch',
        'جلسة الساعة مسموح لها بالإبلاغ عن ساعتها فقط'
      );
    }
    const rawRecord = body as Record<string, unknown>;
    return fieldIoTService.ingestUplink(
      {
        ...rawRecord,
        simTimestampMs: now,
        // Preserve device recordedAtMs and optional gpsTimestampMs without overwrite (D-056)
        recordedAtMs:
          typeof rawRecord.recordedAtMs === 'number' && Number.isFinite(rawRecord.recordedAtMs)
            ? rawRecord.recordedAtMs
            : undefined,
        gpsTimestampMs:
          typeof rawRecord.gpsTimestampMs === 'number' && Number.isFinite(rawRecord.gpsTimestampMs)
            ? rawRecord.gpsTimestampMs
            : rawRecord.gpsTimestampMs === null
              ? null
              : undefined
      },
      null,
      now,
      {
        watchId: session.watchId,
        codeId: session.codeId
      }
    );
  });
}
