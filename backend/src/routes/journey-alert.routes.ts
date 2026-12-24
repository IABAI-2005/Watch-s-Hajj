import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import type { JourneyAlertService } from '../services/journey-alert.service.ts';

export function registerJourneyAlertRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  journeyAlertService: JourneyAlertService
): void {
  app.get('/api/v1/journey-alerts', async (request) => {
    const user = ctx.requireAuth(request);
    return journeyAlertService.listAlerts(user, ctx.clockService.nowMs());
  });

  app.post('/api/v1/journey-alerts/:id/acknowledge', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { alert: journeyAlertService.acknowledge(id, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/journey-alerts/:id/escalate', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { note?: string };
    return { alert: journeyAlertService.escalate(id, body.note, user, ctx.clockService.nowMs()) };
  });

  app.post('/api/v1/journey-alerts/:id/disposition', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return { alert: journeyAlertService.recordDisposition(id, request.body, user, ctx.clockService.nowMs()) };
  });
}
