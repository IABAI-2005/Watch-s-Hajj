import { describe, expect, it } from 'vitest';
import { CommandService } from '../src/services/command.service.ts';
import { AlertService } from '../src/services/alert.service.ts';
import { TimerService } from '../src/services/timer.service.ts';
import { registerTelemetryRoutes } from '../src/routes/telemetry.routes.ts';
import { registerAlertRoutes } from '../src/routes/alert.routes.ts';
import { BASE_SIM_MS } from '../src/db/seed.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Alerts, Escalation, Co-Tier 1 Lock & D-035 Eligibility (US2)', () => {
  it('handles Co-Tier 1 concurrent lock, 3m/2m SOS escalation, takeover, false_alarm & sos_closed downlink', async () => {
    let commandService!: CommandService;
    let alertService!: AlertService;
    let timerService!: TimerService;

    const inst = await createTestApp([
      (app, ctx) => {
        commandService = new CommandService(ctx.db, ctx.auditService, ctx.sse);
        alertService = new AlertService(ctx.db, ctx.auditService, ctx.sse, commandService);
        timerService = new TimerService(ctx.db, alertService, ctx.sse);
        commandService.setTelemetryEventHook((input) => alertService.handleTelemetryEvent(input));
        registerTelemetryRoutes(app, ctx, commandService);
        registerAlertRoutes(app, ctx, alertService);
      }
    ]);
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const gs1Cookie = await loginAs(inst.app, 'supervisor1');
      const hosSosCookie = await loginAs(inst.app, 'hos_sos');
      const admCookie = await loginAs(inst.app, 'admin');

      // W-0001 belongs to P-0001 (H-SOS co_tier1 + G-1 supervisor1)
      const sosRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: 'W-0001',
          clientEventId: 'SOS-1',
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 1000,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 88,
          connectionStatus: 'connected',
          routeStatus: 'on_route',
          eventType: 'sos'
        }
      });
      expect(sosRes.statusCode).toBe(200);

      // Repeat SOS press appends follow-up event instead of opening duplicate alert (D-030)
      await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: 'W-0001',
          clientEventId: 'SOS-1-REPEAT',
          seq: 2,
          stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 2000,
          lat: 21.4226,
          lon: 39.8263,
          batteryPct: 88,
          connectionStatus: 'connected',
          routeStatus: 'on_route',
          eventType: 'sos'
        }
      });

      const listOps = await inst.app.inject({ method: 'GET', url: '/api/v1/alerts', headers: { cookie: opsCookie } });
      expect(listOps.json().alerts).toHaveLength(1);
      const alertId = listOps.json().alerts[0].id as string;
      const events = alertService.alertRepo.listEvents(alertId);
      expect(events.some((e) => e.event_type === 'repeat_sos_followup')).toBe(true);

      // Advance 3 min -> SOS escalates to Tier 2
      timerService.evaluate(BASE_SIM_MS + 1000 + 3 * 60_000);
      expect(alertService.alertRepo.findById(alertId)!.status).toBe('escalated');

      // Advance +2 min -> SOS re-flagged
      timerService.evaluate(BASE_SIM_MS + 1000 + 5 * 60_000);
      const reflagEvents = alertService.alertRepo.listEvents(alertId).filter((e) => e.event_type === 'reflagged');
      expect(reflagEvents).toHaveLength(1);

      // Co-Tier 1 acknowledgement: GS wins lock, HOS receives 409 CONFLICT_ALREADY_CLAIMED
      const ack1 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/alerts/${alertId}/acknowledge`,
        headers: { cookie: gs1Cookie }
      });
      expect(ack1.statusCode).toBe(200);
      expect(ack1.json().alert.owner_user_id).toBe('U-GS1');

      const ack2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/alerts/${alertId}/acknowledge`,
        headers: { cookie: hosSosCookie }
      });
      expect(ack2.statusCode).toBe(409);
      expect(ack2.json().error.code).toBe('CONFLICT_ALREADY_CLAIMED');

      // OPS intervention/takeover succeeds with audit-logged reason (D-030)
      const take = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/alerts/${alertId}/takeover`,
        headers: { cookie: opsCookie },
        payload: { reason: 'Central coordination' }
      });
      expect(take.statusCode).toBe(200);
      expect(take.json().alert.owner_user_id).toBe('U-OPS');

      // Close as false_alarm -> queues internal sos_closed downlink to restore watch duty cycle
      const closeRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/alerts/${alertId}/close`,
        headers: { cookie: opsCookie },
        payload: { status: 'false_alarm', note: 'Accidental press confirmed' }
      });
      expect(closeRes.statusCode).toBe(200);
      expect(closeRes.json().alert.status).toBe('false_alarm');
      const downlinks = commandService.commandRepo.listByWatch('W-0001');
      expect(downlinks.some((c) => c.command_type === 'sos_closed')).toBe(true);

      // ADM is strictly denied GET /notifications
      const admNotif = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/notifications',
        headers: { cookie: admCookie }
      });
      expect(admNotif.statusCode).toBe(403);

      // Verify zero medical data inside notification_logs
      const notifs = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/notifications',
        headers: { cookie: gs1Cookie }
      });
      expect(notifs.statusCode).toBe(200);
      const serialized = JSON.stringify(notifs.json().notifications);
      expect(serialized).not.toMatch(/Hypertension|Diabetes|blood_type|chronic/i);
    } finally {
      await inst.close();
      inst.db.close();
    }
  });

  it('enforces single 5-min off-route escalation, partial Co-Tier 1 eligibility (D-035), and missing-Tier-1 fallback (D-031)', async () => {
    let commandService!: CommandService;
    let alertService!: AlertService;
    let timerService!: TimerService;

    const inst = await createTestApp([
      (app, ctx) => {
        commandService = new CommandService(ctx.db, ctx.auditService, ctx.sse);
        alertService = new AlertService(ctx.db, ctx.auditService, ctx.sse, commandService);
        timerService = new TimerService(ctx.db, alertService, ctx.sse);
        commandService.setTelemetryEventHook((input) => alertService.handleTelemetryEvent(input));
        registerTelemetryRoutes(app, ctx, commandService);
        registerAlertRoutes(app, ctx, alertService);
      }
    ]);
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const hosSosCookie = await loginAs(inst.app, 'hos_sos');

      // Disable off-route capability on H-SOS while keeping cap_sos_response = 1 (partial Co-Tier 1 per D-035)
      inst.db.prepare('UPDATE hotels SET cap_route_compliance_off_route = 0 WHERE id = ?').run('H-SOS');

      await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: 'W-0001',
          clientEventId: 'OFF-1',
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 1000,
          lat: 21.4230,
          lon: 39.8266,
          batteryPct: 80,
          connectionStatus: 'connected',
          routeStatus: 'off_route',
          eventType: 'off_route'
        }
      });

      // H-SOS MUST NOT see off-route alert when cap_route_compliance_off_route = 0 (D-035)
      const hosAlerts = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/alerts',
        headers: { cookie: hosSosCookie }
      });
      expect(hosAlerts.json().alerts).toHaveLength(0);

      // Returning to route does NOT auto-close off-route alert (D-015)
      await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: 'W-0001',
          clientEventId: 'LOC-BACK',
          seq: 2,
          stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 30_000,
          lat: 21.4225,
          lon: 39.8262,
          batteryPct: 80,
          connectionStatus: 'connected',
          routeStatus: 'on_route',
          eventType: 'location'
        }
      });
      const offAlert = alertService.alertRepo.findOpenByWatchAndType('W-0001', 'off_route')!;
      expect(offAlert).toBeDefined();
      expect(offAlert.status).toBe('active');

      // Escalates ONCE at 5 min, NO 2-min repeat re-flagging (D-031)
      timerService.evaluate(BASE_SIM_MS + 1000 + 5 * 60_000);
      expect(alertService.alertRepo.findById(offAlert.id)!.status).toBe('escalated');
      timerService.evaluate(BASE_SIM_MS + 1000 + 10 * 60_000);
      expect(alertService.alertRepo.listEvents(offAlert.id).filter((e) => e.event_type === 'reflagged')).toHaveLength(0);

      // Also test zero eligible Tier 1 -> immediate tier2_fallback (D-031, D-035)
      // P-0004 is assigned to H-SOS (co_tier1) and G-4; remove both eligible Tier 1 paths for off_route
      inst.db.prepare('DELETE FROM user_group_assignments WHERE group_id = ?').run('G-4');
      inst.db.prepare('UPDATE hotels SET cap_route_compliance_off_route = 0 WHERE id = ?').run('H-SOS');
      await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: 'W-0004',
          clientEventId: 'OFF-FB',
          seq: 1,
          stateEpoch: 1,
          simTimestampMs: BASE_SIM_MS + 1000,
          lat: 21.4133,
          lon: 39.8940,
          batteryPct: 80,
          connectionStatus: 'connected',
          routeStatus: 'off_route',
          eventType: 'off_route'
        }
      });
      const fbAlert = alertService.alertRepo.findOpenByWatchAndType('W-0004', 'off_route')!;
      expect(fbAlert.tier1_routing_mode).toBe('tier2_fallback');
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
