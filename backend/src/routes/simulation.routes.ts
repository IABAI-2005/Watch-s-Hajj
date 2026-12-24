import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { DRAFT_HAJJ_UMRAH_PACKAGE, evaluateArabicBenchmark } from '@spw/watch-core';
import { requireRole } from '../auth/policy.ts';
import type { AppContext } from '../context.ts';
import { Errors } from '../http/errors.ts';
import { resetSyntheticDemoDatabase } from '../db/reset-demo.ts';
import type { SimulationService } from '../services/simulation.service.ts';

export function registerSimulationRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  simulationService: SimulationService
): void {
  app.get('/api/v1/simulation/demo/status', async (request) => {
    ctx.requireAuth(request);
    const repoRoot = path.resolve(process.cwd(), process.cwd().endsWith('backend') ? '..' : '.');
    const demoDbPath = path.resolve(repoRoot, 'data', 'demo', 'spw-demo.sqlite');
    return {
      resetAvailable: ctx.config.nodeEnv === 'development' && path.resolve(ctx.config.dbPath) === demoDbPath
    };
  });

  app.post('/api/v1/simulation/demo/reset', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'demo_database_reset',
      'demo_database'
    );

    const repoRoot = path.resolve(process.cwd(), process.cwd().endsWith('backend') ? '..' : '.');
    const demoDbPath = path.resolve(repoRoot, 'data', 'demo', 'spw-demo.sqlite');
    if (ctx.config.nodeEnv !== 'development' || path.resolve(ctx.config.dbPath) !== demoDbPath) {
      throw Errors.forbidden(
        'Reset is available only for the isolated local demo database.',
        'إعادة الضبط متاحة لقاعدة الديمو المحلية المعزولة فقط.'
      );
    }

    resetSyntheticDemoDatabase(ctx.db, ctx.config.fieldEncKey);
    return { reset: true, syntheticData: true };
  });

  app.post('/api/v1/simulation/scenarios/run', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'simulation_scenario_run',
      'simulation'
    );
    const result = simulationService.runFiftyPilgrimScenario();
    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: null,
      action: 'simulation_scenario_run',
      targetType: 'simulation',
      targetId: '50-pilgrim-lossless',
      outcome: 'allowed',
      simTimestampMs: ctx.clockService.nowMs(),
      metadata: result as unknown as Record<string, unknown>
    });
    return result;
  });

  app.post('/api/v1/simulation/assistant/evaluate', async (request) => {
    const user = ctx.requireAuth(request);
    const simNowMs = ctx.clockService.nowMs();
    requireRole(
      user,
      ['operations_room_operator', 'system_admin'],
      ctx.auditService,
      simNowMs,
      'simulation_assistant_evaluate',
      'simulation'
    );

    let includeFailures = true;
    const rawBody = request.body;
    if (rawBody !== undefined && rawBody !== null) {
      if (typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        throw Errors.validation(
          'Request body must be a JSON object',
          'يجب أن يكون جسم الطلب كائن JSON'
        );
      }
      const body = rawBody as Record<string, unknown>;
      const unsupportedKeys = Object.keys(body).filter((k) => k !== 'includeFailures');
      if (unsupportedKeys.length > 0) {
        throw Errors.validation(
          'Unsupported parameter(s) in assistant benchmark evaluation request',
          'معاملات غير مدعومة في طلب تقييم المساعد',
          { unsupportedKeys }
        );
      }
      if ('includeFailures' in body) {
        if (typeof body.includeFailures !== 'boolean') {
          throw Errors.validation(
            'includeFailures must be a boolean',
            'يجب أن تكون قيمة includeFailures منطقية'
          );
        }
        includeFailures = body.includeFailures;
      }
    }

    const report = evaluateArabicBenchmark(DRAFT_HAJJ_UMRAH_PACKAGE);
    const response = {
      simulationOnly: true as const,
      evaluatedAtSimMs: simNowMs,
      ...report,
      failures: includeFailures ? report.failures : []
    };

    ctx.auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: null,
      action: 'simulation_assistant_evaluate',
      targetType: 'simulation',
      targetId: report.datasetVersion,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        simulationOnly: true,
        datasetVersion: report.datasetVersion,
        datasetStatus: report.datasetStatus,
        overallPassed: report.overallPassed,
        ritualStateMutationsObserved: report.ritualStateMutationsObserved
      }
    });

    return response;
  });
}
