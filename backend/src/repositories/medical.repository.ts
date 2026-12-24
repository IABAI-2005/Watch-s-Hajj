import type { SqliteDb } from '../db/client.ts';
import { decryptField, encryptField } from '../crypto/field-crypto.ts';

/**
 * Separate table repository for defense-in-depth medical isolation (D-026, D-037).
 * NEVER queried by hotel, report, notification, or ADM endpoints.
 */
export class MedicalRepository {
  private readonly db: SqliteDb;
  private readonly fieldEncKey: Buffer;

  constructor(db: SqliteDb, fieldEncKey: Buffer) {
    this.db = db;
    this.fieldEncKey = fieldEncKey;
  }

  getRow(pilgrimId: string) {
    return this.db
      .prepare('SELECT * FROM pilgrim_medical_profiles WHERE pilgrim_id = ?')
      .get(pilgrimId) as {
      pilgrim_id: string;
      blood_type_enc: string | null;
      chronic_illnesses_enc: string | null;
      consent_granted: number;
      consent_granted_at: string | null;
      consent_revoked_at: string | null;
      updated_at: string;
    } | undefined;
  }

  readDecryptedForOps(pilgrimId: string) {
    const row = this.getRow(pilgrimId);
    if (!row) return null;
    return {
      pilgrimId: row.pilgrim_id,
      consentGranted: row.consent_granted === 1,
      bloodType: row.consent_granted === 1 ? decryptField(row.blood_type_enc, this.fieldEncKey) : null,
      chronicIllnesses: row.consent_granted === 1 ? decryptField(row.chronic_illnesses_enc, this.fieldEncKey) : null,
      updatedAt: row.updated_at
    };
  }

  upsertValuesForOps(pilgrimId: string, bloodType: string | null, chronicIllnesses: string | null): void {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        UPDATE pilgrim_medical_profiles
        SET blood_type_enc = ?, chronic_illnesses_enc = ?, updated_at = ?
        WHERE pilgrim_id = ?
      `)
      .run(
        encryptField(bloodType, this.fieldEncKey),
        encryptField(chronicIllnesses, this.fieldEncKey),
        now,
        pilgrimId
      );
  }

  setConsentForAdm(pilgrimId: string, granted: boolean): {
    pilgrimId: string;
    consentGranted: boolean;
    consentGrantedAt: string | null;
    consentRevokedAt: string | null;
  } {
    const now = new Date().toISOString();
    const existing = this.getRow(pilgrimId);
    if (!existing) {
      this.db
        .prepare(`
          INSERT INTO pilgrim_medical_profiles (
            pilgrim_id, blood_type_enc, chronic_illnesses_enc, consent_granted,
            consent_granted_at, consent_revoked_at, updated_at
          ) VALUES (?, NULL, NULL, ?, ?, ?, ?)
        `)
        .run(pilgrimId, granted ? 1 : 0, granted ? now : null, granted ? null : now, now);
    } else if (granted) {
      this.db
        .prepare(`
          UPDATE pilgrim_medical_profiles
          SET consent_granted = 1, consent_granted_at = ?, updated_at = ?
          WHERE pilgrim_id = ?
        `)
        .run(now, now, pilgrimId);
    } else {
      // Revoking consent scrubs medical values immediately to NULL (D-008, D-037)
      this.db
        .prepare(`
          UPDATE pilgrim_medical_profiles
          SET consent_granted = 0, blood_type_enc = NULL, chronic_illnesses_enc = NULL,
              consent_revoked_at = ?, updated_at = ?
          WHERE pilgrim_id = ?
        `)
        .run(now, now, pilgrimId);
    }

    const updated = this.getRow(pilgrimId)!;
    // STRICT D-037 response shape: NEVER return medical field values
    return {
      pilgrimId: updated.pilgrim_id,
      consentGranted: updated.consent_granted === 1,
      consentGrantedAt: updated.consent_granted_at,
      consentRevokedAt: updated.consent_revoked_at
    };
  }
}
