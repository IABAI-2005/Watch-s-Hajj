import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import { ProvisioningService } from '../services/provisioning.service.ts';

export function registerProvisioningRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  provisioningService?: ProvisioningService
): void {
  const svc = provisioningService ?? new ProvisioningService(ctx.db, ctx.auditService);

  app.post('/api/v1/watches/:id/provision-journey', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return svc.provisionJourney(id, request.body, user, ctx.clockService.nowMs());
  });

  app.get('/api/v1/watches/:id/provisioning-jobs', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return svc.listJobsForWatch(id, user, ctx.clockService.nowMs());
  });
}
