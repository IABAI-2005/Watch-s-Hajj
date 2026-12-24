import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/policy.ts';
import type { AppContext } from '../context.ts';
import { Errors } from '../http/errors.ts';
import { RitualService } from '../services/ritual.service.ts';

function asJsonObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Errors.validation('Request body must be a JSON object', 'يجب أن يكون جسم الطلب كائن JSON صالحاً');
  }
  return body as Record<string, unknown>;
}

export function registerRitualRoutes(app: FastifyInstance, ctx: AppContext): void {
  const ritualService = new RitualService(ctx.db, ctx.auditService);

  app.get('/api/v1/ritual-packages', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'ritual_packages_list',
      'ritual_content_package'
    );
    return { packages: ritualService.listPackages() };
  });

  app.post('/api/v1/ritual-packages', async (request, reply) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      simNowMs,
      'ritual_package_create',
      'ritual_content_package'
    );
    const body = asJsonObject(request.body ?? {});
    const pkg = ritualService.createPackage(user, body, simNowMs);
    return reply.status(201).send({ package: pkg });
  });

  app.post('/api/v1/ritual-packages/:id/approve', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      simNowMs,
      'ritual_package_approve',
      'ritual_content_package',
      id
    );
    const body = asJsonObject(request.body ?? {});
    const pkg = ritualService.approvePackage(user, id, body, simNowMs);
    return { package: pkg };
  });

  app.get('/api/v1/journey-templates', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['system_admin', 'operations_room_operator', 'hotel_inventory_staff'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'journey_templates_list',
      'journey_template'
    );
    const activeOnly = user.role === 'hotel_inventory_staff';
    return { templates: ritualService.listTemplates(activeOnly) };
  });

  app.post('/api/v1/journey-templates', async (request, reply) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      simNowMs,
      'journey_template_create',
      'journey_template'
    );
    const body = asJsonObject(request.body ?? {});
    const template = ritualService.createTemplate(user, body, simNowMs);
    return reply.status(201).send({ template });
  });

  app.patch('/api/v1/journey-templates/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      simNowMs,
      'journey_template_update',
      'journey_template',
      id
    );
    const body = asJsonObject(request.body ?? {});
    const template = ritualService.updateTemplate(user, id, body, simNowMs);
    return { template };
  });
}
