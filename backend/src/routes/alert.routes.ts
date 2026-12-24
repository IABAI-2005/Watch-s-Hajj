import type { FastifyInstance } from 'fastify';
import { canHosViewAlertType, requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';
import type { AlertService } from '../services/alert.service.ts';

export function registerAlertRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  alertService: AlertService
): void {
  app.get('/api/v1/alerts', async (request) => {
    const user = ctx.requireAuth(request);
    const alerts = alertService.listForUser(user, ctx.clockService.nowMs());
    return { alerts };
  });

  app.post('/api/v1/alerts/:id/acknowledge', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { alert: alertService.acknowledge(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/alerts/:id/escalate', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { reason?: string };
    return { alert: alertService.manualEscalate(id, user, body.reason ?? 'Manual escalation', ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/alerts/:id/takeover', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { reason?: string };
    return { alert: alertService.takeover(id, user, body.reason ?? '', ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/alerts/:id/close', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { status?: string; note?: string; reason?: string };
    if (body.status !== 'resolved' && body.status !== 'false_alarm') {
      throw Errors.validation('status must be resolved or false_alarm', 'الحالة يجب أن تكون resolved أو false_alarm');
    }
    return {
      alert: alertService.close(
        id,
        user,
        body.status,
        body.note ?? body.reason ?? '',
        ctx.clockService.nowMs()
      )
    };
  });

  // ADM, HIS, and MV are strictly excluded from GET /notifications (ADM audits via GET /audit-logs)
  app.get('/api/v1/notifications', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'notifications_list',
      'notification_logs'
    );
    if (user.role === 'operations_room_operator') {
      return { notifications: alertService.notifRepo.listAll() };
    }
    if (user.role === 'group_supervisor') {
      return { notifications: alertService.notifRepo.listForGroups(user.groupIds) };
    }
    const caps = user.hotelCapabilities;
    const rows = alertService.notifRepo.listForHotel(user.hotelId!);
    return {
      notifications: rows.filter((r) =>
        canHosViewAlertType(caps, r.alert_type as 'sos' | 'off_route' | 'low_battery' | 'lost_connection')
      )
    };
  });
}
