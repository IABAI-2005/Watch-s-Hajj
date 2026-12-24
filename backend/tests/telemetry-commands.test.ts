import { describe, expect, it } from 'vitest';
import type { LoRaPayload } from '@spw/watch-core';
import { CommandService } from '../src/services/command.service.ts';
import { registerTelemetryRoutes } from '../src/routes/telemetry.routes.ts';
import { BASE_SIM_MS } from '../src/db/seed.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Telemetry uplink & command loop (US1)', () => {
  it('enforces auth, deduplicates offline retries, correlates command_ack, and rejects stale stateEpoch', async () => {
    let commandService!: CommandService;
    const inst = await createTestApp([
      (app, ctx) => {
        commandService = new CommandService(ctx.db, ctx.auditService, ctx.sse);
        registerTelemetryRoutes(app, ctx, commandService);
      }
    ]);
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const hisCookie = await loginAs(inst.app, 'his_inv');

      const basePayload: LoRaPayload = {
        watchId: 'W-0001',
        clientEventId: 'W-0001-1-sos-test',
        seq: 1,
        stateEpoch: 1,
        simTimestampMs: BASE_SIM_MS + 1000,
        lat: 21.4225,
        lon: 39.8262,
        batteryPct: 90,
        connectionStatus: 'connected',
        routeStatus: 'on_route',
        eventType: 'sos'
      };

      // Unauthenticated -> 401
      const unauth = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        payload: basePayload
      });
      expect(unauth.statusCode).toBe(401);

      // Hotel role -> 403
      const denied = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: hisCookie },
        payload: basePayload
      });
      expect(denied.statusCode).toBe(403);

      // Queue command for W-0001
      const cmd = commandService.queueCommand({
        watchId: 'W-0001',
        type: 'ping_status',
        actorUserId: 'U-OPS',
        actorRole: 'operations_room_operator',
        actorHotelId: null,
        simNowMs: BASE_SIM_MS + 500
      });

      // First uplink ingests and delivers queued command
      const r1 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: basePayload
      });
      expect(r1.statusCode).toBe(200);
      const b1 = r1.json();
      expect(b1.deduplicated).toBe(false);
      expect(b1.pendingCommands).toHaveLength(1);
      expect(b1.pendingCommands[0].id).toBe(cmd.id);
      expect(b1.serverSyncHints.latestRouteVersion).toBe(1);

      // Duplicate retry with identical clientEventId -> deduplicated: true
      const r2 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: basePayload
      });
      expect(r2.statusCode).toBe(200);
      expect(r2.json().deduplicated).toBe(true);

      // Watch sends command_ack correlated by commandId
      const ackRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: {
          ...basePayload,
          clientEventId: 'W-0001-2-ack',
          seq: 2,
          eventType: 'command_ack',
          commandId: cmd.id,
          commandResult: 'applied'
        }
      });
      expect(ackRes.statusCode).toBe(200);
      const cmdRow = inst.db.prepare('SELECT status, result FROM watch_commands WHERE id = ?').get(cmd.id) as {
        status: string;
        result: string;
      };
      expect(cmdRow.status).toBe('acknowledged');
      expect(cmdRow.result).toBe('applied');

      // Bump server state_epoch and verify stale epoch rejection (409 CONFLICT_STALE_EPOCH)
      inst.db.prepare('UPDATE watches SET state_epoch = 3 WHERE id = ?').run('W-0001');
      const stale = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: opsCookie },
        payload: { ...basePayload, clientEventId: 'W-0001-3-stale', seq: 3, stateEpoch: 2 }
      });
      expect(stale.statusCode).toBe(409);
      expect(stale.json().error.code).toBe('CONFLICT_STALE_EPOCH');
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
