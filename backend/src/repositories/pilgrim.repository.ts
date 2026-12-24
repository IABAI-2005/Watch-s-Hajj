import type { SqliteDb } from '../db/client.ts';
import { decryptField } from '../crypto/field-crypto.ts';

export class PilgrimRepository {
  private readonly db: SqliteDb;
  private readonly fieldEncKey: Buffer;

  constructor(db: SqliteDb, fieldEncKey: Buffer) {
    this.db = db;
    this.fieldEncKey = fieldEncKey;
  }

  findById(id: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM pilgrims WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  }

  decryptBasic(row: Record<string, unknown>) {
    return {
      id: row.id,
      name: decryptField(row.name_enc as string | null, this.fieldEncKey),
      passport_id: decryptField(row.passport_id_enc as string | null, this.fieldEncKey),
      external_ref_id: decryptField(row.external_ref_id_enc as string | null, this.fieldEncKey),
      group_id: row.group_id,
      accommodation_room: row.accommodation_room,
      accommodation_camp: row.accommodation_camp,
      accommodation_tent: row.accommodation_tent,
      anonymized_token: row.anonymized_token,
      is_anonymized: row.is_anonymized === 1,
      hotel_id: row.hotel_id ?? null,
      stay_status: row.stay_status ?? null,
      created_at_sim_ms: row.created_at_sim_ms
    };
  }

  listAll(): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT p.*, hs.hotel_id, hs.status as stay_status
        FROM pilgrims p
        LEFT JOIN hotel_stays hs ON hs.pilgrim_id = p.id AND hs.status = 'active'
        ORDER BY p.id ASC
      `)
      .all() as Array<Record<string, unknown>>;
  }

  listForGroups(groupIds: string[]): Array<Record<string, unknown>> {
    if (groupIds.length === 0) return [];
    const ph = groupIds.map(() => '?').join(',');
    return this.db
      .prepare(`
        SELECT p.*, hs.hotel_id, hs.status as stay_status
        FROM pilgrims p
        LEFT JOIN hotel_stays hs ON hs.pilgrim_id = p.id AND hs.status = 'active'
        WHERE p.group_id IN (${ph})
        ORDER BY p.id ASC
      `)
      .all(...groupIds) as Array<Record<string, unknown>>;
  }

  /**
   * Strict hotel isolation via active hotel_stays (hotel_view_active = 1).
   * - Eligible active guests are visible to HIS BEFORE watch assignment.
   * - Returned / Keep-the-Watch guests immediately disappear (hotel_view_active = 0).
   */
  listActiveForHotel(hotelId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT p.*, hs.hotel_id, hs.status as stay_status, hs.room as stay_room
        FROM pilgrims p
        JOIN hotel_stays hs ON hs.pilgrim_id = p.id
          AND hs.hotel_id = ? AND hs.hotel_view_active = 1
        ORDER BY p.id ASC
      `)
      .all(hotelId) as Array<Record<string, unknown>>;
  }
}
