import type { SqliteDb } from '../db/client.ts';

export class GroupRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  listAll(): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM pilgrim_groups ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  }

  listByIds(ids: string[]): Array<Record<string, unknown>> {
    if (ids.length === 0) return [];
    const ph = ids.map(() => '?').join(',');
    return this.db
      .prepare(`SELECT * FROM pilgrim_groups WHERE id IN (${ph}) ORDER BY id ASC`)
      .all(...ids) as Array<Record<string, unknown>>;
  }

  listAssemblyPoints(groupId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare('SELECT * FROM assembly_points WHERE group_id = ?')
      .all(groupId) as Array<Record<string, unknown>>;
  }
}
