import crypto from 'node:crypto';
import {
  precomputeRouteTurnPoints,
  type ActivityTimeWindow,
  type TurnPoint,
  type WaypointRoute
} from '@spw/watch-core';
import { WATCH_SESSION_TTL_SECONDS, WATCH_STAY_SLIDING_TTL_SECONDS } from '../auth/jwt.ts';
import type { SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { requireRole, requireSameHotel, type AuthUser } from '../auth/policy.ts';
import { withImmediateTransaction } from '../db/client.ts';
import type { AuditService } from './audit.service.ts';

export interface WatchSessionActor {
  watchId: string;
  codeId: string;
  tokenUse: 'watch_device';
}

interface AccessCodeRow {
  id: string;
  watch_id: string;
  code_hash: string;
  created_by_user_id: string | null;
  created_at_wall: string;
  created_sim_ms: number;
  revoked_at_wall: string | null;
  revoked_at_sim_ms: number | null;
  revoked_reason: string | null;
}

interface WatchRow {
  id: string;
  pool_status: string;
  current_hotel_id: string | null;
  device_has_pilgrim_data: number;
  state_epoch: number;
  simulated_device_state_json: string | null;
}

function hashAccessCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

/**
 * Per-watch pilgrim access code + watch-scoped session lookup (D-052).
 * Six existing user roles are untouched: a device session is not a user role.
 */
export class WatchAccessService {
  private readonly db: SqliteDb;
  private readonly audit: AuditService;

  constructor(db: SqliteDb, audit: AuditService) {
    this.db = db;
    this.audit = audit;
  }

  /** Revoke every active code for a watch (used on regeneration and when a watch leaves a pilgrim). */
  revokeActiveCodes(watchId: string, reason: string, simNowMs: number): number {
    const res = this.db
      .prepare(`
        UPDATE watch_access_codes
        SET revoked_at_wall = ?, revoked_at_sim_ms = ?, revoked_reason = ?
        WHERE watch_id = ? AND revoked_at_wall IS NULL
      `)
      .run(new Date().toISOString(), simNowMs, reason, watchId);
    return Number(res.changes);
  }

  issueCode(watchId: string, user: AuthUser, simNowMs: number, baseUrl?: string | null) {
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'],
      this.audit,
      simNowMs,
      'watch_access_code_issue',
      'watch',
      watchId
    );

    const watch = this.db
      .prepare('SELECT id, pool_status, current_hotel_id FROM watches WHERE id = ?')
      .get(watchId) as Pick<WatchRow, 'id' | 'pool_status' | 'current_hotel_id'> | undefined;
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id, this.audit, simNowMs, 'watch_access_code_issue', 'watch', watchId);
    }
    if (watch.pool_status !== 'assigned' && watch.pool_status !== 'ownership_transferred_kept') {
      throw Errors.validation(
        'Watch must be assigned to a pilgrim before issuing a pilgrim access code',
        'يجب تسليم الساعة لحاج قبل إصدار رمز دخول الحاج'
      );
    }

    const codeId = `WAC-${crypto.randomUUID()}`;
    const code = crypto.randomBytes(24).toString('base64url');
    const nowIso = new Date().toISOString();
    let revoked = 0;

    withImmediateTransaction(this.db, () => {
      revoked = this.revokeActiveCodes(watchId, 'regenerated', simNowMs);
      this.db
        .prepare(`
          INSERT INTO watch_access_codes (
            id, watch_id, code_hash, created_by_user_id, created_at_wall, created_sim_ms
          ) VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(codeId, watchId, hashAccessCode(code), user.id, nowIso, simNowMs);
    });

    this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'watch_access_code_issued',
      targetType: 'watch',
      targetId: watchId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { codeId, regenerated: revoked > 0 }
    });

    const path = `/p/${code}`;
    const normalizedBase = baseUrl?.trim().replace(/\/+$/, '');
    return {
      watchId,
      codeId,
      code,
      path,
      url: normalizedBase ? `${normalizedBase}${path}` : path,
      issuedAtWall: nowIso,
      // The raw code is intentionally returned only in this response; the database stores its hash.
      note: 'Shown once. Regenerating the code immediately revokes earlier codes and sessions.'
    };
  }

  getCodeStatus(watchId: string, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'],
      this.audit,
      simNowMs,
      'watch_access_code_status',
      'watch',
      watchId
    );
    const watch = this.db
      .prepare('SELECT id, pool_status, current_hotel_id FROM watches WHERE id = ?')
      .get(watchId) as Pick<WatchRow, 'id' | 'pool_status' | 'current_hotel_id'> | undefined;
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id, this.audit, simNowMs, 'watch_access_code_status', 'watch', watchId);
    }
    const active = this.db
      .prepare(`
        SELECT id, created_at_wall, created_sim_ms FROM watch_access_codes
        WHERE watch_id = ? AND revoked_at_wall IS NULL
        ORDER BY created_sim_ms DESC LIMIT 1
      `)
      .get(watchId) as { id: string; created_at_wall: string; created_sim_ms: number } | undefined;
    return {
      watchId,
      active: Boolean(active),
      codeId: active?.id ?? null,
      issuedAtWall: active?.created_at_wall ?? null,
      issuedAtSimMs: active?.created_sim_ms ?? null
    };
  }

  /** Exchange a raw access code for its watch + code id, or null if unknown/revoked/not currently issued. */
  redeemCode(rawCode: unknown, simNowMs: number): { watchId: string; codeId: string } | null {
    if (typeof rawCode !== 'string') return null;
    const code = rawCode.trim();
    if (code.length < 16 || code.length > 256) return null;
    const row = this.db
      .prepare(`
        SELECT c.id, c.watch_id
        FROM watch_access_codes c
        JOIN watches w ON w.id = c.watch_id
        WHERE c.code_hash = ? AND c.revoked_at_wall IS NULL
          AND w.pool_status IN ('assigned', 'ownership_transferred_kept')
          AND w.device_has_pilgrim_data = 1
        LIMIT 1
      `)
      .get(hashAccessCode(code)) as { id: string; watch_id: string } | undefined;

    this.audit.log({
      actorUserId: null,
      actorRole: 'watch_device',
      actorHotelId: null,
      action: 'pilgrim_session_exchange',
      targetType: 'watch',
      targetId: row?.watch_id ?? null,
      outcome: row ? 'allowed' : 'denied',
      simTimestampMs: simNowMs,
      metadata: row ? { codeId: row.id } : { reason: 'invalid_or_revoked_code' }
    });

    return row ? { watchId: row.watch_id, codeId: row.id } : null;
  }

  /**
   * Feature 003 (D-054): Returns sliding 24 h TTL while linked to an active hotel stay,
   * or D-052's 12 h renewable TTL for `ownership_transferred_kept` watches.
   */
  getSessionTtlSeconds(watchId: string): number {
    const activeStay = this.db
      .prepare(`
        SELECT 1 AS ok
        FROM watch_pilgrim_assignments wpa
        JOIN hotel_stays hs ON hs.pilgrim_id = wpa.pilgrim_id AND hs.hotel_id = wpa.hotel_id
        WHERE wpa.watch_id = ? AND wpa.ended_at_sim_ms IS NULL AND hs.status = 'active'
        LIMIT 1
      `)
      .get(watchId) as { ok: number } | undefined;
    return activeStay ? WATCH_STAY_SLIDING_TTL_SECONDS : WATCH_SESSION_TTL_SECONDS;
  }

  /** Explicit revocation action (D-054): OPS, ADM, or same-hotel HIS only. */
  revokeCode(watchId: string, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'],
      this.audit,
      simNowMs,
      'watch_access_code_revoke',
      'watch',
      watchId
    );
    const watch = this.db
      .prepare('SELECT id, pool_status, current_hotel_id FROM watches WHERE id = ?')
      .get(watchId) as Pick<WatchRow, 'id' | 'pool_status' | 'current_hotel_id'> | undefined;
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id, this.audit, simNowMs, 'watch_access_code_revoke', 'watch', watchId);
    }
    const revokedCount = this.revokeActiveCodes(watchId, 'explicit_revoke', simNowMs);
    this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'watch_access_code_revoked',
      targetType: 'watch',
      targetId: watchId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: { revokedCount, reason: 'explicit_revoke' }
    });
    return { watchId, revoked: true, revokedCount };
  }

  /** Re-check the access-code row, watch state, and active hotel stay on every request (D-052, D-054). */
  verifySession(session: WatchSessionActor): boolean {
    const row = this.db
      .prepare(`
        SELECT w.pool_status
        FROM watch_access_codes c
        JOIN watches w ON w.id = c.watch_id
        WHERE c.id = ? AND c.watch_id = ? AND c.revoked_at_wall IS NULL
          AND w.pool_status IN ('assigned', 'ownership_transferred_kept')
          AND w.device_has_pilgrim_data = 1
        LIMIT 1
      `)
      .get(session.codeId, session.watchId) as { pool_status: string } | undefined;
    if (!row) return false;

    if (row.pool_status === 'assigned') {
      const activeStay = this.db
        .prepare(`
          SELECT 1 AS ok
          FROM watch_pilgrim_assignments wpa
          JOIN hotel_stays hs ON hs.pilgrim_id = wpa.pilgrim_id AND hs.hotel_id = wpa.hotel_id
          WHERE wpa.watch_id = ? AND wpa.ended_at_sim_ms IS NULL AND hs.status = 'active'
          LIMIT 1
        `)
        .get(session.watchId) as { ok: number } | undefined;
      return Boolean(activeStay);
    }
    return true;
  }

  /** Minimal pilgrim-facing state: watch identity, current ritual stage, epoch and sim time only. */
  getPilgrimState(watchId: string, simNowMs: number) {
    const watch = this.db
      .prepare(`
        SELECT id, pool_status, state_epoch, device_has_pilgrim_data, simulated_device_state_json, duty_cycle_mode
        FROM watches WHERE id = ?
      `)
      .get(watchId) as (WatchRow & { duty_cycle_mode?: string | null }) | undefined;
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    let stage: {
      stageId: string;
      pathwayType: string;
      packageId: string | null;
      contentVersion: string | null;
      approvalStatus: string | null;
    } | null = null;
    if (watch.simulated_device_state_json) {
      try {
        const parsed = JSON.parse(watch.simulated_device_state_json) as {
          ritualState?: {
            currentStageId?: string;
            pathwayType?: string;
            packageId?: string;
            contentVersion?: string;
            approvalStatus?: string;
          };
        };
        if (parsed.ritualState?.currentStageId && parsed.ritualState?.pathwayType) {
          stage = {
            stageId: parsed.ritualState.currentStageId,
            pathwayType: parsed.ritualState.pathwayType,
            packageId: parsed.ritualState.packageId ?? null,
            contentVersion: parsed.ritualState.contentVersion ?? null,
            approvalStatus: parsed.ritualState.approvalStatus ?? null
          };
        }
      } catch {
        stage = null;
      }
    }

    const journey = this.db
      .prepare(`
        SELECT id, pathway_type, status, current_stage_summary, assigned_assembly_point_id, group_id, template_id
        FROM pilgrim_journeys
        WHERE watch_id = ? AND status IN ('provisioned', 'active')
        LIMIT 1
      `)
      .get(watchId) as {
      id: string;
      pathway_type: string;
      status: string;
      current_stage_summary: string | null;
      assigned_assembly_point_id: string | null;
      group_id: string | null;
      template_id: string | null;
    } | undefined;

    // Phase 2/3 read-only context: latest approved route strictly for global or own hotel, plus compact pilgrimPlan.
    let activeRoute: WaypointRoute | null = null;
    let turnPoints: TurnPoint[] = [];
    let activityTimes: ActivityTimeWindow[] = [];
    let currentHotelId: string | null = null;
    const watchHotelRow = this.db
      .prepare('SELECT current_hotel_id, pool_status FROM watches WHERE id = ?')
      .get(watchId) as { current_hotel_id: string | null; pool_status: string } | undefined;
    currentHotelId =
      watchHotelRow?.pool_status === 'ownership_transferred_kept'
        ? null
        : (watchHotelRow?.current_hotel_id ?? null);

    const assignmentRow = this.db
      .prepare(`
        SELECT p.group_id, p.is_anonymized, p.accommodation_room, p.accommodation_camp, p.accommodation_tent,
               hs.room AS stay_room
        FROM watch_pilgrim_assignments wpa
        JOIN pilgrims p ON p.id = wpa.pilgrim_id
        LEFT JOIN hotel_stays hs ON hs.pilgrim_id = p.id AND hs.hotel_id = wpa.hotel_id AND hs.status = 'active'
        WHERE wpa.watch_id = ? AND wpa.ended_at_sim_ms IS NULL
        LIMIT 1
      `)
      .get(watchId) as {
      group_id: string;
      is_anonymized: number;
      accommodation_room: string | null;
      accommodation_camp: string | null;
      accommodation_tent: string | null;
      stay_room: string | null;
    } | undefined;

    const resolvedGroupId = journey?.group_id ?? assignmentRow?.group_id ?? null;

    if (resolvedGroupId || currentHotelId) {
      const routeRow = this.db
        .prepare(`
          SELECT id, version, published_at_sim_ms, waypoints_json, activity_times_json, turn_points_json
          FROM waypoint_routes
          WHERE is_approved = 1
            AND ((hotel_id IS NULL AND (? IS NULL OR group_id = ?))
                 OR (? IS NOT NULL AND hotel_id = ?))
          ORDER BY CASE WHEN hotel_id = ? THEN 0 ELSE 1 END ASC, version DESC
          LIMIT 1
        `)
        .get(
          resolvedGroupId,
          resolvedGroupId,
          currentHotelId,
          currentHotelId,
          currentHotelId
        ) as {
        id: string;
        version: number;
        published_at_sim_ms: number;
        waypoints_json: string;
        activity_times_json: string | null;
        turn_points_json: string | null;
      } | undefined;
      if (routeRow) {
        try {
          const parsedWaypoints = JSON.parse(routeRow.waypoints_json) as Array<{
            lat: number;
            lon: number;
            labelEn?: string;
            labelAr?: string;
          }>;
          if (Array.isArray(parsedWaypoints) && parsedWaypoints.length > 0) {
            const builtRoute: WaypointRoute = {
              id: routeRow.id,
              version: Number(routeRow.version) || 1,
              publishedAtSimMs: Number(routeRow.published_at_sim_ms) || simNowMs,
              waypoints: parsedWaypoints
            };
            activeRoute = builtRoute;
            if (routeRow.turn_points_json) {
              const parsedTp = JSON.parse(routeRow.turn_points_json);
              turnPoints = Array.isArray(parsedTp) ? (parsedTp as TurnPoint[]) : precomputeRouteTurnPoints(builtRoute);
            } else {
              turnPoints = precomputeRouteTurnPoints(builtRoute);
            }
            if (routeRow.activity_times_json) {
              const parsedAt = JSON.parse(routeRow.activity_times_json);
              activityTimes = Array.isArray(parsedAt) ? (parsedAt as ActivityTimeWindow[]) : [];
            }
          }
        } catch {
          activeRoute = null;
          turnPoints = [];
          activityTimes = [];
        }
      }
    }

    type AssemblyPointRow = {
      id: string;
      group_id: string;
      name_en: string;
      name_ar: string;
      lat: number;
      lon: number;
      radius_m: number;
    };
    let apRow: AssemblyPointRow | undefined;
    if (journey?.assigned_assembly_point_id) {
      apRow = this.db
        .prepare('SELECT id, group_id, name_en, name_ar, lat, lon, radius_m FROM assembly_points WHERE id = ?')
        .get(journey.assigned_assembly_point_id) as AssemblyPointRow | undefined;
    }
    if (!apRow && journey?.template_id) {
      apRow = this.db
        .prepare(`
          SELECT ap.id, ap.group_id, ap.name_en, ap.name_ar, ap.lat, ap.lon, ap.radius_m
          FROM journey_templates jt
          JOIN assembly_points ap ON ap.id = jt.default_assembly_point_id
          WHERE jt.id = ?
          LIMIT 1
        `)
        .get(journey.template_id) as AssemblyPointRow | undefined;
    }
    if (!apRow && resolvedGroupId) {
      apRow = this.db
        .prepare('SELECT id, group_id, name_en, name_ar, lat, lon, radius_m FROM assembly_points WHERE group_id = ? ORDER BY id ASC LIMIT 1')
        .get(resolvedGroupId) as AssemblyPointRow | undefined;
    }
    const assemblyPoint = apRow
      ? {
          id: apRow.id,
          groupId: apRow.group_id,
          nameEn: apRow.name_en,
          nameAr: apRow.name_ar,
          labelEn: apRow.name_en,
          labelAr: apRow.name_ar,
          lat: Number(apRow.lat),
          lon: Number(apRow.lon),
          radiusM: Number(apRow.radius_m)
        }
      : null;

    const notAnonymized = Boolean(assignmentRow && assignmentRow.is_anonymized === 0);
    const room = notAnonymized && currentHotelId ? (assignmentRow!.stay_room ?? assignmentRow!.accommodation_room ?? null) : null;
    const camp = notAnonymized ? (assignmentRow!.accommodation_camp ?? null) : null;
    const tent = notAnonymized ? (assignmentRow!.accommodation_tent ?? null) : null;

    const pkgRow = currentHotelId
      ? (this.db
          .prepare('SELECT id, version, checksum_sha256 FROM hotel_packages WHERE hotel_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1')
          .get(currentHotelId) as { id: string; version: number; checksum_sha256: string } | undefined)
      : undefined;

    const missingDayScript = !stage && !journey;

    return {
      watchId: watch.id,
      poolStatus: watch.pool_status,
      stateEpoch: Number(watch.state_epoch),
      dutyCycleMode: (watch.duty_cycle_mode as 'normal' | 'sos' | 'standby') ?? 'normal',
      hasPilgrimData: watch.device_has_pilgrim_data === 1,
      stage,
      journey: journey
        ? {
            id: journey.id,
            pathwayType: journey.pathway_type,
            status: journey.status,
            currentStageSummary: journey.current_stage_summary
          }
        : null,
      activeRoute,
      turnPoints,
      activityTimes,
      assemblyPoint,
      missingDayScript,
      pilgrimPlan: {
        room,
        camp,
        tent,
        assemblyPoint,
        activeRoute,
        activityTimes,
        turnPoints,
        missingDayScript,
        hotelPackage: pkgRow
          ? {
              id: pkgRow.id,
              version: Number(pkgRow.version),
              checksumSha256: pkgRow.checksum_sha256
            }
          : null
      },
      simNowMs
    };
  }
}
