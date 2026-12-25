import crypto from 'node:crypto';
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

  issueCode(watchId: string, user: AuthUser, simNowMs: number) {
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

    return {
      watchId,
      codeId,
      code,
      path: `/p/${code}`,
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

  /** Re-check the access-code row and watch state on every request so regeneration revokes sessions. */
  verifySession(session: WatchSessionActor): boolean {
    const ok = this.db
      .prepare(`
        SELECT 1 AS ok
        FROM watch_access_codes c
        JOIN watches w ON w.id = c.watch_id
        WHERE c.id = ? AND c.watch_id = ? AND c.revoked_at_wall IS NULL
          AND w.pool_status IN ('assigned', 'ownership_transferred_kept')
          AND w.device_has_pilgrim_data = 1
        LIMIT 1
      `)
      .get(session.codeId, session.watchId) as { ok: number } | undefined;
    return Boolean(ok);
  }

  /** Minimal pilgrim-facing state: watch identity, current ritual stage, epoch and sim time only. */
  getPilgrimState(watchId: string, simNowMs: number) {
    const watch = this.db
      .prepare(`
        SELECT id, pool_status, state_epoch, device_has_pilgrim_data, simulated_device_state_json
        FROM watches WHERE id = ?
      `)
      .get(watchId) as WatchRow | undefined;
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
        SELECT id, pathway_type, status, current_stage_summary
        FROM pilgrim_journeys
        WHERE watch_id = ? AND status IN ('provisioned', 'active')
        LIMIT 1
      `)
      .get(watchId) as {
      id: string;
      pathway_type: string;
      status: string;
      current_stage_summary: string | null;
    } | undefined;

    return {
      watchId: watch.id,
      poolStatus: watch.pool_status,
      stateEpoch: Number(watch.state_epoch),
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
      simNowMs
    };
  }
}
