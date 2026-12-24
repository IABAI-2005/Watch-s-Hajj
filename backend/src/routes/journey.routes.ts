import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import type { CommandService } from '../services/command.service.ts';
import { JourneyService } from '../services/journey.service.ts';

export function registerJourneyRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  commandService: CommandService
): void {
  const svc = new JourneyService(ctx.db, ctx.auditService, commandService);

  app.get('/api/v1/journeys', async (request) => {
    const user = ctx.requireAuth(request);
    return svc.listJourneys(user, ctx.clockService.nowMs());
  });

  app.patch('/api/v1/journeys/:id/operational', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return svc.patchOperational(id, request.body, user, ctx.clockService.nowMs());
  });
}
