import type { SqliteDb } from '../db/client.ts';

export class WatchRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findById(id: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM watches WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  }

  /**
   * OPS and GS MUST use LEFT JOIN hotels and LEFT JOIN watch_pilgrim_assignments so
   * ownership_transferred_kept watches (current_hotel_id = NULL) are never excluded.
   */
  listAllWithJoins(): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT w.*,
               h.name_en as hotel_name_en,
               COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id) as active_pilgrim_id,
               p.group_id as active_group_id
        FROM watches w
        LEFT JOIN hotels h ON h.id = w.current_hotel_id
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.watch_id = w.id AND wpa.ended_at_sim_ms IS NULL
        LEFT JOIN pilgrims p ON p.id = COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id)
        ORDER BY w.id ASC
      `)
      .all() as Array<Record<string, unknown>>;
  }

  listForGroups(groupIds: string[]): Array<Record<string, unknown>> {
    if (groupIds.length === 0) return [];
    const ph = groupIds.map(() => '?').join(',');
    return this.db
      .prepare(`
        SELECT w.*,
               h.name_en as hotel_name_en,
               COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id) as active_pilgrim_id,
               p.group_id as active_group_id
        FROM watches w
        LEFT JOIN hotels h ON h.id = w.current_hotel_id
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.watch_id = w.id AND wpa.ended_at_sim_ms IS NULL
        LEFT JOIN pilgrims p ON p.id = COALESCE(wpa.pilgrim_id, w.kept_by_pilgrim_id)
        WHERE p.group_id IN (${ph})
        ORDER BY w.id ASC
      `)
      .all(...groupIds) as Array<Record<string, unknown>>;
  }

  /**
   * Strict hotel isolation: excludes kept watches (current_hotel_id = NULL) and any
   * pilgrim whose hotel_stays.hotel_view_active = 0.
   */
  listForHotel(hotelId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT w.*,
               CASE WHEN hs.hotel_view_active = 1 THEN wpa.pilgrim_id ELSE NULL END as active_pilgrim_id
        FROM watches w
        LEFT JOIN watch_pilgrim_assignments wpa ON wpa.watch_id = w.id
          AND wpa.hotel_id = ? AND wpa.ended_at_sim_ms IS NULL AND wpa.active_in_hotel_view = 1
        LEFT JOIN hotel_stays hs ON hs.pilgrim_id = wpa.pilgrim_id
          AND hs.hotel_id = ? AND hs.hotel_view_active = 1
        WHERE w.current_hotel_id = ?
        ORDER BY w.id ASC
      `)
      .all(hotelId, hotelId, hotelId) as Array<Record<string, unknown>>;
  }

  listLifecycleEvents(watchId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT id, watch_id, hotel_id, event_type, actor_user_id,
               device_status_note, sim_timestamp_ms, wall_timestamp
        FROM watch_lifecycle_events
        WHERE watch_id = ?
        ORDER BY sim_timestamp_ms DESC
      `)
      .all(watchId) as Array<Record<string, unknown>>;
  }
}
