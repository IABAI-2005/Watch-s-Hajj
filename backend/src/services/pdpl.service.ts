import crypto from 'node:crypto';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { requireRole, type AuthUser } from '../auth/policy.ts';
import { MedicalRepository } from '../repositories/medical.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { SseBroadcaster } from './sse.ts';

export class PdplService {
  private readonly db: SqliteDb;
  private readonly medicalRepo: MedicalRepository;
  private readonly audit: AuditService;
  private readonly sse: SseBroadcaster;

  constructor(db: SqliteDb, fieldEncKey: Buffer, audit: AuditService, sse: SseBroadcaster) {
    this.db = db;
    this.medicalRepo = new MedicalRepository(db, fieldEncKey);
    this.audit = audit;
    this.sse = sse;
  }

  /**
   * ADM-only consent flag toggle & revocation scrub (D-037).
   * Returns ONLY { pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }.
   */
  setConsent(pilgrimId: string, granted: boolean, user: AuthUser, simNowMs: number) {
    requireRole(user, ['system_admin'], this.audit, simNowMs, 'pdpl_consent_update', 'pilgrim_medical_profiles', pilgrimId);
    const pilgrim = this.db.prepare('SELECT id FROM pilgrims WHERE id = ?').get(pilgrimId);
    if (!pilgrim) throw Errors.notFound('Pilgrim not found', 'الحاج غير موجود');
    const result = this.medicalRepo.setConsentForAdm(pilgrimId, granted);
    this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: null,
      action: granted ? 'pdpl_consent_granted' : 'pdpl_consent_revoked',
      targetType: 'pilgrim_medical_profiles',
      targetId: pilgrimId,
      outcome: 'allowed',
      sensitiveDataAccessed: false,
      simTimestampMs: simNowMs
    });
    return result;
  }

  getRetentionCandidates(user: AuthUser, simNowMs: number) {
    requireRole(user, ['system_admin'], this.audit, simNowMs, 'pdpl_retention_list', 'pilgrim');
    const settingRow = this.db.prepare("SELECT value FROM system_settings WHERE key = 'pdpl_retention_days'").get() as
      | { value: string }
      | undefined;
    const retentionDays = settingRow ? Number(settingRow.value) : 90;
    const retentionMs = (Number.isFinite(retentionDays) ? retentionDays : 90) * 86_400_000;

    // Dynamic calculation against shared SimulationClock (never static column)
    const rows = this.db
      .prepare(`
        SELECT p.id, p.is_anonymized, p.created_at_sim_ms,
               MAX(wpa.ended_at_sim_ms) as last_assignment_end,
               MAX(hs.ended_at_sim_ms) as last_stay_end
        FROM pilgrims p
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.pilgrim_id = p.id
        LEFT JOIN hotel_stays hs ON hs.pilgrim_id = p.id
        WHERE p.is_anonymized = 0
        GROUP BY p.id
      `)
      .all() as Array<{
      id: string;
      created_at_sim_ms: number;
      last_assignment_end: number | null;
      last_stay_end: number | null;
    }>;

    const candidates = rows
      .map((r) => {
        const anchor = Math.max(r.created_at_sim_ms, r.last_assignment_end ?? 0, r.last_stay_end ?? 0);
        const expiresAt = anchor + retentionMs;
        return { pilgrimId: r.id, anchorSimMs: anchor, expiresAtSimMs: expiresAt, retentionDays };
      })
      .filter((c) => simNowMs >= c.expiresAtSimMs);

    return { retentionDays, simNowMs, candidates };
  }

  /**
   * PDPL manual deletion/anonymisation (D-033 + Option A for Keep-the-Watch):
   * - Blocked (409) ONLY if active temporary watch_pilgrim_assignments OR open sos/off_route alert.
   * - Kept watch with NO open alert does NOT block anonymisation: scrubs PII/medical,
   *   assigns non-reversible anonymized_token, sets watches.kept_by_pilgrim_id = NULL so future
   *   uplinks are never associated with the anonymized identity, keeps watch offline outside hotel inventory.
   */
  anonymizePilgrim(pilgrimId: string, user: AuthUser, simNowMs: number) {
    requireRole(user, ['system_admin'], this.audit, simNowMs, 'pdpl_anonymize', 'pilgrim', pilgrimId);
    const pilgrim = this.db.prepare('SELECT id, is_anonymized FROM pilgrims WHERE id = ?').get(pilgrimId) as
      | { id: string; is_anonymized: number }
      | undefined;
    if (!pilgrim) throw Errors.notFound('Pilgrim not found', 'الحاج غير موجود');

    // Guard 1: active temporary hotel watch assignment
    const activeAssign = this.db
      .prepare('SELECT id FROM watch_pilgrim_assignments WHERE pilgrim_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
      .get(pilgrimId) as { id: string } | undefined;
    if (activeAssign) {
      throw Errors.conflictOpenAlert(
        'Cannot anonymize pilgrim with an active watch assignment',
        'لا يمكن تعمية بيانات حاج لديه إسناد ساعة نشط'
      );
    }

    // Guard 2: open SOS or off_route alert (including from a kept watch!)
    const openAlert = this.db
      .prepare(`
        SELECT id, type FROM alerts
        WHERE pilgrim_id = ? AND type IN ('sos', 'off_route')
          AND status IN ('active', 'acknowledged', 'escalated')
        LIMIT 1
      `)
      .get(pilgrimId) as { id: string; type: string } | undefined;
    if (openAlert) {
      throw Errors.conflictOpenAlert(
        `Cannot anonymize pilgrim while open ${openAlert.type} alert exists`,
        `لا يمكن تعمية بيانات حاج مع وجود بلاغ ${openAlert.type} مفتوح`
      );
    }

    const token = `ANON-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const unlinkedKeptWatches: string[] = [];

    withImmediateTransaction(this.db, () => {
      this.db
        .prepare(`
          UPDATE pilgrims
          SET name_enc = NULL,
              passport_id_enc = NULL,
              external_ref_id_enc = NULL,
              accommodation_room = NULL,
              accommodation_camp = NULL,
              accommodation_tent = NULL,
              anonymized_token = ?,
              is_anonymized = 1,
              anonymized_at = ?,
              updated_at = ?
          WHERE id = ?
        `)
        .run(token, now, now, pilgrimId);

      this.db
        .prepare(`
          UPDATE pilgrim_medical_profiles
          SET blood_type_enc = NULL,
              chronic_illnesses_enc = NULL,
              consent_granted = 0,
              consent_revoked_at = ?,
              updated_at = ?
          WHERE pilgrim_id = ?
        `)
        .run(now, now, pilgrimId);

      // Option A: unlink any ownership_transferred_kept watch without returning to hotel inventory
      const keptRows = this.db
        .prepare('SELECT id FROM watches WHERE kept_by_pilgrim_id = ?')
        .all(pilgrimId) as Array<{ id: string }>;
      for (const kw of keptRows) {
        this.db.prepare('UPDATE watches SET kept_by_pilgrim_id = NULL WHERE id = ?').run(kw.id);
        unlinkedKeptWatches.push(kw.id);
      }

      // Feature 002 PDPL anonymization of pilgrim journeys (D-033, D-050)
      this.db
        .prepare(`
          UPDATE pilgrim_journeys
          SET status = 'anonymized',
              current_stage_summary = NULL,
              hotel_view_active = 0,
              updated_at = ?
          WHERE pilgrim_id = ?
        `)
        .run(now, pilgrimId);

      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: null,
        action: 'pdpl_anonymize',
        targetType: 'pilgrim',
        targetId: pilgrimId,
        outcome: 'allowed',
        sensitiveDataAccessed: true,
        simTimestampMs: simNowMs,
        metadata: { anonymizedToken: token, unlinkedKeptWatches }
      });
    });

    for (const wId of unlinkedKeptWatches) {
      this.sse.broadcast('watch_state_reset', { watchId: wId, stateEpoch: 0 });
    }

    return {
      pilgrimId,
      isAnonymized: true,
      anonymizedToken: token,
      unlinkedKeptWatches
    };
  }
}
