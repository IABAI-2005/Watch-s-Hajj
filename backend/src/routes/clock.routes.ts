import type { FastifyInstance } from 'fastify';
import type { ClockSpeedMultiplier } from '@spw/watch-core';
import { requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AppContext } from '../context.ts';

export function registerClockRoutes(app: FastifyInstance, ctx: AppContext): void {
  // Read-only for any authenticated user (D-039)
  app.get('/api/v1/simulation/clock', async (request) => {
    ctx.requireAuth(request);
    return ctx.clockService.getSnapshot();
  });

  // Strictly OPS and ADM may control the shared Simulation Clock (D-039)
  app.post('/api/v1/simulation/clock', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'simulation_clock_update',
      'simulation_clock_state',
      '1'
    );
    const body = (request.body ?? {}) as {
      speedMultiplier?: number;
      isPaused?: boolean;
      advanceMs?: number;
    };
    if (body.speedMultiplier !== undefined && ![1, 10, 60].includes(body.speedMultiplier)) {
      throw Errors.validation('speedMultiplier must be 1, 10, or 60', 'معامل السرعة يجب أن يكون 1 أو 10 أو 60');
    }
    if (body.advanceMs !== undefined && (typeof body.advanceMs !== 'number' || body.advanceMs < 0)) {
      throw Errors.validation('advanceMs must be a non-negative number', 'قيمة التقديم الزمني غير صالحة');
    }
    const updated = ctx.clockService.update({
      speedMultiplier: body.speedMultiplier as ClockSpeedMultiplier | undefined,
      isPaused: body.isPaused,
      advanceMs: body.advanceMs
    });
    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'simulation_clock_update',
      targetType: 'simulation_clock_state',
      targetId: '1',
      outcome: 'allowed',
      simTimestampMs: updated.simNowMs,
      metadata: body as Record<string, unknown>
    });
    return updated;
  });
}
