import type { SqliteDb } from '../db/client.ts';

export class StayRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findActiveByPilgrim(pilgrimId: string): Record<string, unknown> | undefined {
    return this.db
      .prepare("SELECT * FROM hotel_stays WHERE pilgrim_id = ? AND status = 'active' LIMIT 1")
      .get(pilgrimId) as Record<string, unknown> | undefined;
  }

  endStayForPilgrim(pilgrimId: string, status: 'ended_return' | 'ended_keep_transfer' | 'ended_checkout', simNowMs: number): void {
    this.db
      .prepare(`
        UPDATE hotel_stays
        SET status = ?, hotel_view_active = 0, ended_at_sim_ms = ?
        WHERE pilgrim_id = ? AND status = 'active'
      `)
      .run(status, simNowMs, pilgrimId);
  }

  createActiveStay(input: {
    id: string;
    pilgrimId: string;
    hotelId: string;
    room: string | null;
    simNowMs: number;
  }): void {
    this.db
      .prepare(`
        INSERT INTO hotel_stays (id, pilgrim_id, hotel_id, room, status, hotel_view_active, started_at_sim_ms, ended_at_sim_ms)
        VALUES (?, ?, ?, ?, 'active', 1, ?, NULL)
      `)
      .run(input.id, input.pilgrimId, input.hotelId, input.room, input.simNowMs);
  }
}
