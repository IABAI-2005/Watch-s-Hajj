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

  findById(id: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM waypoint_routes WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  }
}
