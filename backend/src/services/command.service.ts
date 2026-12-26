import crypto from 'node:crypto';
import type { LoRaPayload, UplinkResponse, WatchCommand, WaypointRoute } from '@spw/watch-core';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { TelemetryRepository } from '../repositories/telemetry.repository.ts';
import { CommandRepository } from '../repositories/command.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { SseBroadcaster } from './sse.ts';

export interface TelemetryEventHookInput {
  payload: LoRaPayload;
  watchId: string;
  assignmentId: string | null;
  pilgrimId: string | null;
  hotelId: string | null;
  groupId: string | null;
}

export type TelemetryEventHook = (input: TelemetryEventHookInput) => void;

export class CommandService {
  private readonly db: SqliteDb;
  readonly telemetryRepo: TelemetryRepository;
  readonly commandRepo: CommandRepository;
  private readonly audit: AuditService;
  private readonly sse: SseBroadcaster;
  private eventHook: TelemetryEventHook | null = null;

  constructor(db: SqliteDb, audit: AuditService, sse: SseBroadcaster) {
    this.db = db;
    this.telemetryRepo = new TelemetryRepository(db);
    this.commandRepo = new CommandRepository(db);
    this.audit = audit;
    this.sse = sse;
  }

  setTelemetryEventHook(hook: TelemetryEventHook): void {
    this.eventHook = hook;
  }

  ingestUplink(payload: LoRaPayload): UplinkResponse {
    if (!payload.watchId || !payload.clientEventId) {
      throw Errors.validation('watchId and clientEventId are required', 'معرف الساعة والحدث مطلوبان');
    }
    // Real phone uplinks may omit position (SOS with unknown location) or battery (unsupported
    // browser APIs). Never fabricate either: null stays null end-to-end.
    const hasLat = payload.lat !== null && payload.lat !== undefined;
    const hasLon = payload.lon !== null && payload.lon !== undefined;
    if (hasLat !== hasLon) {
      throw Errors.validation('lat and lon must both be provided or both be null', 'يجب تقديم خط العرض وخط الطول معاً أو تركهما فارغين');
    }
    if (
      hasLat &&
      (typeof payload.lat !== 'number' || typeof payload.lon !== 'number' ||
        !Number.isFinite(payload.lat) || !Number.isFinite(payload.lon) ||
        payload.lat < -90 || payload.lat > 90 || payload.lon < -180 || payload.lon > 180)
    ) {
      throw Errors.validation('lat/lon must be finite WGS84 coordinates', 'إحداثيات الموقع غير صالحة');
    }
    if (payload.lat === undefined) payload.lat = null;
    if (payload.lon === undefined) payload.lon = null;
    if (payload.batteryPct !== null && payload.batteryPct !== undefined) {
      if (typeof payload.batteryPct !== 'number' || !Number.isFinite(payload.batteryPct) ||
          payload.batteryPct < 0 || payload.batteryPct > 100) {
        throw Errors.validation('batteryPct must be between 0 and 100 or null', 'نسبة البطارية يجب أن تكون بين 0 و100 أو فارغة');
      }
    } else {
      payload.batteryPct = null;
    }
    if (payload.eventType === 'location' && (payload.lat === null || payload.lon === null)) {
      throw Errors.validation(
        'Location uplinks require a current position',
        'تقارير الموقع تتطلب موقعاً حالياً معروفاً'
      );
    }

    let hookInput: TelemetryEventHookInput | null = null;
    let response!: UplinkResponse;
    let ackedCommandId: string | null = null;

    withImmediateTransaction(this.db, () => {
      const watch = this.db
        .prepare(`
          SELECT id, state_epoch, pool_status, current_hotel_id, kept_by_pilgrim_id, active_route_id
          FROM watches WHERE id = ?
        `)
        .get(payload.watchId) as {
        id: string;
        state_epoch: number;
        pool_status: string;
        current_hotel_id: string | null;
        kept_by_pilgrim_id: string | null;
        active_route_id: string | null;
      } | undefined;

      if (!watch) {
        throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
      }

      // Reject stale browser state epochs after server-side wipe/sync
      if (payload.stateEpoch < watch.state_epoch) {
        throw Errors.conflictStaleEpoch(watch.state_epoch, payload.stateEpoch);
      }

      // Resolve active temporary assignment OR same-pilgrim Keep-the-Watch (D-036)
      // Once PDPL anonymisation or subsequent transfer sets kept_by_pilgrim_id = NULL,
      // future uplinks MUST NOT be linked to an anonymized identity or create a new one.
      let assignmentId: string | null = null;
      let pilgrimId: string | null = null;
      let hotelId: string | null = null;
      let groupId: string | null = null;

      if (watch.pool_status === 'assigned') {
        const activeAssign = this.db
          .prepare(`
            SELECT wpa.id, wpa.pilgrim_id, wpa.hotel_id, p.group_id
            FROM watch_pilgrim_assignments wpa
            JOIN pilgrims p ON p.id = wpa.pilgrim_id
            WHERE wpa.watch_id = ? AND wpa.ended_at_sim_ms IS NULL
            LIMIT 1
          `)
          .get(watch.id) as { id: string; pilgrim_id: string; hotel_id: string; group_id: string } | undefined;
        if (activeAssign) {
          assignmentId = activeAssign.id;
          pilgrimId = activeAssign.pilgrim_id;
          hotelId = activeAssign.hotel_id;
          groupId = activeAssign.group_id;
        }
      } else if (watch.pool_status === 'ownership_transferred_kept' && watch.kept_by_pilgrim_id) {
        // Same-pilgrim continuity with zero hotel association/visibility (D-036)
        const p = this.db
          .prepare('SELECT id, group_id FROM pilgrims WHERE id = ?')
          .get(watch.kept_by_pilgrim_id) as { id: string; group_id: string } | undefined;
        if (p) {
          assignmentId = null;
          pilgrimId = p.id;
          hotelId = null;
          groupId = p.group_id;
        }
      }

      const inserted = this.telemetryRepo.insertIdempotent({
        payload,
        assignmentId,
        pilgrimId
      });

      if (inserted.inserted) {
        // Update watch live telemetry snapshot
        const nextDuty = payload.eventType === 'sos' ? 'sos' : undefined;
        if (nextDuty) {
          this.db
            .prepare(`
              UPDATE watches
              SET battery_pct = COALESCE(?, battery_pct), connection_status = ?, last_seen_sim_ms = ?,
                  last_lat = ?, last_lon = ?, duty_cycle_mode = ?
              WHERE id = ?
            `)
            .run(
              payload.batteryPct,
              payload.connectionStatus,
              payload.simTimestampMs,
              payload.lat,
              payload.lon,
              nextDuty,
              watch.id
            );
        } else {
          this.db
            .prepare(`
              UPDATE watches
              SET battery_pct = COALESCE(?, battery_pct), connection_status = ?, last_seen_sim_ms = ?,
                  last_lat = ?, last_lon = ?
              WHERE id = ?
            `)
            .run(
              payload.batteryPct,
              payload.connectionStatus,
              payload.simTimestampMs,
              payload.lat,
              payload.lon,
              watch.id
            );
        }

        // Correlate command_ack (commandId)
        if (payload.eventType === 'command_ack' && payload.commandId) {
          const ok = this.commandRepo.acknowledge(
            payload.commandId,
            watch.id,
            payload.commandResult ?? 'applied',
            payload.simTimestampMs
          );
          if (ok) {
            ackedCommandId = payload.commandId;
          }
        }

        // Pass alert-worthy events to alert service hook (if registered)
        if (pilgrimId && groupId) {
          hookInput = { payload, watchId: watch.id, assignmentId, pilgrimId, hotelId, groupId };
        }
      }

      // Return queued downlink commands (marking delivered)
      const pendingCommands = this.commandRepo.pullAndMarkDelivered(watch.id, payload.simTimestampMs);

      let latestRouteVersion: number | null = null;
      if (watch.active_route_id) {
        const r = this.db
          .prepare('SELECT version FROM waypoint_routes WHERE id = ?')
          .get(watch.active_route_id) as { version: number } | undefined;
        latestRouteVersion = r?.version ?? null;
      }

      const receivedAtMs = Date.now();
      response = {
        accepted: true,
        deduplicated: !inserted.inserted,
        stateEpoch: watch.state_epoch,
        receivedAtMs,
        ackId: `ACK-${crypto.randomUUID().slice(0, 8)}`,
        pendingCommands,
        serverSyncHints: { latestRouteVersion }
      };
    });

    if (ackedCommandId) {
      this.sse.broadcast('command_updated', {
        watchId: payload.watchId,
        commandId: ackedCommandId,
        status: 'acknowledged'
      });
    }

    if (hookInput) {
      if (this.eventHook) {
        this.eventHook(hookInput);
      }
      this.sse.broadcast(
        'telemetry',
        {
          watchId: payload.watchId,
          lat: payload.lat,
          lon: payload.lon,
          batteryPct: payload.batteryPct,
          connectionStatus: payload.connectionStatus,
          routeStatus: payload.routeStatus,
          eventType: payload.eventType,
          simTimestampMs: payload.simTimestampMs
        },
        { hotelId: (hookInput as TelemetryEventHookInput).hotelId, groupId: (hookInput as TelemetryEventHookInput).groupId }
      );
    }

    return response;
  }

  queueCommand(input: {
    watchId: string;
    type: WatchCommand['type'];
    targetRouteId?: string;
    dutyCycleMode?: WatchCommand['dutyCycleMode'];
    route?: WaypointRoute;
    alertId?: string;
    restoreDutyCycleMode?: WatchCommand['dutyCycleMode'];
    actorUserId: string;
    actorRole: string;
    actorHotelId: string | null;
    simNowMs: number;
  }) {
    const cmd = this.commandRepo.enqueue({
      watchId: input.watchId,
      commandType: input.type,
      payload: {
        targetRouteId: input.targetRouteId,
        dutyCycleMode: input.dutyCycleMode,
        route: input.route,
        alertId: input.alertId,
        restoreDutyCycleMode: input.restoreDutyCycleMode
      },
      issuedByUserId: input.actorUserId,
      issuedByRole: input.actorRole,
      createdSimMs: input.simNowMs
    });

    if (input.type === 'route_sync' && input.route) {
      this.db
        .prepare(`
          UPDATE watches
          SET active_route_id = ?, synced_route_version = ?, synced_at_sim_ms = ?, state_epoch = state_epoch + 1
          WHERE id = ?
        `)
        .run(input.route.id, input.route.version, input.simNowMs, input.watchId);
    }

    this.audit.log({
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      actorHotelId: input.actorHotelId,
      action: input.type === 'route_sync' ? 'watch_route_sync' : input.type === 'sos_closed' ? 'watch_sos_closed_downlink' : 'watch_command_queued',
      targetType: 'watch',
      targetId: input.watchId,
      outcome: 'allowed',
      simTimestampMs: input.simNowMs,
      metadata: { commandId: cmd.id, commandType: input.type }
    });

    this.sse.broadcast('command_updated', { watchId: input.watchId, commandId: cmd.id, status: 'queued' });
    return cmd;
  }

  getDeviceState(watchId: string) {
    const row = this.db
      .prepare(`
        SELECT id, pool_status, state_epoch, battery_pct, connection_status, duty_cycle_mode,
               active_route_id, synced_route_version, synced_at_sim_ms, device_has_pilgrim_data,
               simulated_device_state_json, last_lat, last_lon, last_seen_sim_ms
        FROM watches WHERE id = ?
      `)
      .get(watchId) as Record<string, unknown> | undefined;
    if (!row) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    return {
      watchId: row.id,
      poolStatus: row.pool_status,
      stateEpoch: row.state_epoch,
      hasPilgrimData: row.device_has_pilgrim_data === 1,
      deviceState: row.simulated_device_state_json ? JSON.parse(String(row.simulated_device_state_json)) : null,
      pendingCommands: this.commandRepo.listByWatch(watchId)
    };
  }
}
