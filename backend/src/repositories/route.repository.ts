import type { SqliteDb } from '../db/client.ts';

export class RouteRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  listAll(): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM waypoint_routes ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  }

  listForGroups(groupIds: string[]): Array<Record<string, unknown>> {
    if (groupIds.length === 0) return [];
    const ph = groupIds.map(() => '?').join(',');
    return this.db
      .prepare(`SELECT * FROM waypoint_routes WHERE group_id IN (${ph}) ORDER BY id ASC`)
      .all(...groupIds) as Array<Record<string, unknown>>;
  }

  /**
   * D-053 hotel-scoped listing:
   * - HOS (`includeUnapproved = true`): own hotel drafts + approved, plus approved global routes.
   * - HIS (`includeUnapproved = false`): own hotel approved only, plus approved global routes.
   */
  listForHotel(hotelId: string, includeUnapproved: boolean): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT * FROM waypoint_routes
        WHERE (hotel_id = ? AND (is_approved = 1 OR ? = 1))
           OR (hotel_id IS NULL AND is_approved = 1)
        ORDER BY id ASC
      `)
      .all(hotelId, includeUnapproved ? 1 : 0) as Array<Record<string, unknown>>;
  }

  listApprovedForHotelPackaging(hotelId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT * FROM waypoint_routes
        WHERE is_approved = 1 AND (hotel_id = ? OR hotel_id IS NULL)
        ORDER BY id ASC
      `)
      .all(hotelId) as Array<Record<string, unknown>>;
  }

  findById(id: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM waypoint_routes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  }
}
