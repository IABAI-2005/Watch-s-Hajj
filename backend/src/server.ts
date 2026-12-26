import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import type { AppConfig } from './config.ts';
import { openDatabase, applySchema, type SqliteDb } from './db/client.ts';
import { AuditService } from './services/audit.service.ts';
import { SseBroadcaster } from './services/sse.ts';
import { ClockService } from './services/clock.service.ts';
import {
  hasSafeCsrfHeader,
  SESSION_COOKIE_NAME,
  WATCH_SESSION_COOKIE_NAME,
  verifySessionJwt,
  verifyWatchSessionJwt
} from './auth/jwt.ts';
import { AppError, Errors } from './http/errors.ts';
import { createUserLoader, type AppContext } from './context.ts';
import { registerAuthRoutes } from './routes/auth.routes.ts';
import { registerClockRoutes } from './routes/clock.routes.ts';
import { registerTelemetryRoutes } from './routes/telemetry.routes.ts';
import { registerAlertRoutes } from './routes/alert.routes.ts';
import { registerHotelRoutes } from './routes/hotel.routes.ts';
import { registerWatchRoutes } from './routes/watch.routes.ts';
import { registerGroupRouteRoutes } from './routes/group-route.routes.ts';
import { registerPilgrimRoutes } from './routes/pilgrim.routes.ts';
import { registerMapRoutes } from './routes/map.routes.ts';
import { registerAdminRoutes } from './routes/admin.routes.ts';
import { registerSimulationRoutes } from './routes/simulation.routes.ts';
import { registerAssistantRoutes } from './routes/assistant.routes.ts';
import { registerRitualRoutes } from './routes/ritual.routes.ts';
import { registerProvisioningRoutes } from './routes/provisioning.routes.ts';
import { registerJourneyRoutes } from './routes/journey.routes.ts';
import { registerFieldIoTRoutes } from './routes/field-iot.routes.ts';
import { registerJourneyAlertRoutes } from './routes/journey-alert.routes.ts';
import { registerPilgrimAccessRoutes } from './routes/pilgrim-access.routes.ts';
import { registerHotelPackageRoutes } from './routes/hotel-package.routes.ts';
import { CommandService } from './services/command.service.ts';
import { AlertService } from './services/alert.service.ts';
import { TimerService } from './services/timer.service.ts';
import { LifecycleService } from './services/lifecycle.service.ts';
import { PdplService } from './services/pdpl.service.ts';
import { ReportService } from './services/report.service.ts';
import { SimulationService } from './services/simulation.service.ts';
import { JourneyAlertService } from './services/journey-alert.service.ts';
import { FieldIoTService } from './services/field-iot.service.ts';
import { WatchAccessService, type WatchSessionActor } from './services/watch-access.service.ts';
import { HotelPackageService } from './services/hotel-package.service.ts';
import { createAuthFailureRateLimiter } from './http/rate-limit.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AppInstance {
  app: FastifyInstance;
  ctx: AppContext;
  db: SqliteDb;
  close: () => Promise<void>;
}

export type RouteRegistrar = (app: FastifyInstance, ctx: AppContext) => void;

export async function buildApp(
  config: AppConfig,
  options: {
    db?: SqliteDb;
    registerExtraRoutes?: RouteRegistrar[];
    startClockInterval?: boolean;
    frontendDistDir?: string;
  } = {}
): Promise<AppInstance> {
  const db = options.db ?? openDatabase(config.dbPath);
  applySchema(db);

  const auditService = new AuditService(db);
  const sse = new SseBroadcaster();
  const clockService = new ClockService(db, sse);
  const loadAuthUser = createUserLoader(db);

  const tryAuth = (request: FastifyRequest) => {
    const token = request.cookies?.[SESSION_COOKIE_NAME];
    if (!token) return null;
    const claims = verifySessionJwt(token, config.jwtSecret);
    if (!claims) return null;
    return loadAuthUser(claims.sub);
  };

  const requireAuth = (request: FastifyRequest) => {
    const user = tryAuth(request);
    if (!user) throw Errors.unauthorized();
    return user;
  };

  const watchAccessService = new WatchAccessService(db, auditService);
  const loginRateLimiter = createAuthFailureRateLimiter();
  const sessionRateLimiter = createAuthFailureRateLimiter();

  const tryWatchSession = (request: FastifyRequest): WatchSessionActor | null => {
    const token = request.cookies?.[WATCH_SESSION_COOKIE_NAME];
    if (!token) return null;
    const claims = verifyWatchSessionJwt(token, config.jwtSecret);
    if (!claims) return null;
    const session: WatchSessionActor = {
      watchId: claims.watchId,
      codeId: claims.codeId,
      tokenUse: 'watch_device'
    };
    return watchAccessService.verifySession(session) ? session : null;
  };

  const requireWatchSession = (request: FastifyRequest): WatchSessionActor => {
    const session = tryWatchSession(request);
    if (!session) {
      throw Errors.unauthorized(
        'Watch session is missing, invalid, or has been revoked',
        'جلسة الساعة مفقودة أو غير صالحة أو تم إبطالها'
      );
    }
    return session;
  };

  const ctx: AppContext = {
    config,
    db,
    auditService,
    sse,
    clockService,
    loadAuthUser,
    tryAuth,
    requireAuth,
    tryWatchSession,
    requireWatchSession
  };

  const app = Fastify({ logger: false });
  await app.register(fastifyCookie);

  // CSRF check for mutating requests authenticated via cookie (runs onRequest before body parsing)
  app.addHook('onRequest', async (request) => {
    if (request.url.startsWith('/api/v1/auth/login')) return;
    if (!hasSafeCsrfHeader(request)) {
      throw Errors.forbidden('Cross-site request blocked', 'تم حظر طلب غير موثوق');
    }
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send(err.toEnvelope());
    }
    const statusCode = (err as { statusCode?: number }).statusCode ?? 500;
    const message = err instanceof Error ? err.message : 'Internal server error';
    return reply.status(statusCode).send({
      error: {
        code: statusCode === 400 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
        message_en: message,
        message_ar: statusCode === 400 ? 'خطأ في البيانات المدخلة' : 'حدث خطأ داخلي في الخادم',
        details: {}
      }
    });
  });

  // Health probe
  app.get('/api/v1/health', async () => ({
    status: 'ok',
    simNowMs: clockService.nowMs()
  }));

  // Role-scoped SSE channel
  app.get('/api/v1/stream', async (request, reply) => {
    const user = requireAuth(request);
    const clientId = crypto.randomUUID();
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    reply.raw.write(`event: clock_tick\ndata: ${JSON.stringify(clockService.getSnapshot())}\n\n`);
    const keepAlive = setInterval(() => {
      try {
        reply.raw.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);
    keepAlive.unref?.();
    sse.add({
      id: clientId,
      userId: user.id,
      role: user.role,
      hotelId: user.hotelId,
      groupIds: user.groupIds,
      capJourneyOperations: Boolean(user.hotelCapabilities?.cap_journey_operations),
      canReceiveJourneyAlerts: () => Boolean(loadAuthUser(user.id)?.hotelCapabilities?.cap_journey_operations),
      res: reply.raw,
      onClose: () => clearInterval(keepAlive)
    });
    request.raw.on('close', () => {
      clearInterval(keepAlive);
      sse.remove(clientId);
    });
  });

  registerAuthRoutes(app, ctx, loginRateLimiter);
  registerClockRoutes(app, ctx);

  // Wire full Phase 1 modular domain services & routes when caller doesn't supply custom overrides
  if (!options.registerExtraRoutes || options.registerExtraRoutes.length === 0) {
    const commandService = new CommandService(db, auditService, sse);
    const alertService = new AlertService(db, auditService, sse, commandService);
    const timerService = new TimerService(db, alertService, sse);
    const journeyAlertService = new JourneyAlertService(db, auditService, sse);
    const fieldIoTService = new FieldIoTService(db, auditService, journeyAlertService);
    const lifecycleService = new LifecycleService(db, auditService, alertService, sse, watchAccessService);
    const pdplService = new PdplService(db, config.fieldEncKey, auditService, sse);
    const reportService = new ReportService(db);
    const simulationService = new SimulationService(db, commandService, clockService, timerService);
    const hotelPackageService = new HotelPackageService(db, auditService, config.mapDataDir);

    timerService.setJourneyAlertService(journeyAlertService);
    commandService.setTelemetryEventHook((input) => alertService.handleTelemetryEvent(input));
    clockService.onTick((simNowMs) => timerService.evaluate(simNowMs));

    registerTelemetryRoutes(app, ctx, commandService);
    registerAlertRoutes(app, ctx, alertService);
    registerHotelRoutes(app, ctx);
    registerWatchRoutes(app, ctx, lifecycleService, commandService);
    registerGroupRouteRoutes(app, ctx);
    registerPilgrimRoutes(app, ctx, commandService);
    registerMapRoutes(app, ctx);
    registerAdminRoutes(app, ctx, pdplService, reportService);
    registerSimulationRoutes(app, ctx, simulationService);
    registerAssistantRoutes(app, ctx);
    registerRitualRoutes(app, ctx);
    registerProvisioningRoutes(app, ctx);
    registerJourneyRoutes(app, ctx, commandService);
    registerFieldIoTRoutes(app, ctx, fieldIoTService);
    registerJourneyAlertRoutes(app, ctx, journeyAlertService);
    registerPilgrimAccessRoutes(app, ctx, watchAccessService, sessionRateLimiter);
    registerHotelPackageRoutes(app, ctx, hotelPackageService);
  } else {
    for (const reg of options.registerExtraRoutes) {
      reg(app, ctx);
    }
  }

  // Serve compiled frontend SPA when present (single-process local demo, D-016)
  const distDir = options.frontendDistDir ?? path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(distDir)) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/'
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send(Errors.notFound().toEnvelope());
      }
      return reply.sendFile('index.html');
    });
  }

  if (options.startClockInterval) {
    clockService.startInterval(1000);
  }

  let closePromise: Promise<void> | null = null;
  const close = (): Promise<void> => {
    if (!closePromise) {
      closePromise = (async () => {
        clockService.stopInterval();
        sse.closeAll();
        app.server.closeIdleConnections?.();
        app.server.closeAllConnections?.();
        await app.close();
        if (!options.db) {
          db.close();
        }
      })();
    }
    return closePromise;
  };

  return {
    app,
    ctx,
    db,
    close
  };
}
