import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.ts';
import type { FieldIoTService } from '../services/field-iot.service.ts';

export function registerFieldIoTRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  fieldIoTService: FieldIoTService
): void {
  app.post('/api/v1/field-iot/uplink', async (request) => {
    const user = ctx.requireAuth(request);
    return fieldIoTService.ingestUplink(request.body, user, ctx.clockService.nowMs());
  });
}
