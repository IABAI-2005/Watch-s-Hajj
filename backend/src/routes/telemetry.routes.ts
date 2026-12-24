import type { FastifyInstance } from 'fastify';
import type { LoRaPayload } from '@spw/watch-core';
import { requireRole } from '../auth/policy.ts';
import type { AppContext } from '../context.ts';
import type { CommandService } from '../services/command.service.ts';

export function registerTelemetryRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  commandService: CommandService
): void {
  // Browser Virtual Watch UI authenticates with HTTP-only session cookie (OPS / ADM only; zero frontend secrets)
  app.post('/api/v1/telemetry/uplink', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'telemetry_uplink',
      'watch',
      ((request.body as Partial<LoRaPayload>)?.watchId) ?? undefined
    );
    const payload = request.body as LoRaPayload;
    return commandService.ingestUplink(payload);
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
