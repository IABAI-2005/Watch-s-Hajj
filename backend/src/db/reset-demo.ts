import { applySchema, type SqliteDb } from './client.ts';
import { seedDatabase } from './seed.ts';

export function resetSyntheticDemoDatabase(db: SqliteDb, fieldEncKey: Buffer): void {
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    const views = db.prepare("SELECT name FROM sqlite_master WHERE type = 'view'").all() as Array<{ name: string }>;
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    for (const view of views) {
      db.exec(`DROP VIEW IF EXISTS "${view.name.replaceAll('"', '""')}";`);
    }
    for (const table of tables) {
      db.exec(`DROP TABLE IF EXISTS "${table.name.replaceAll('"', '""')}";`);
    }
    db.exec('COMMIT;');
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // The transaction may already have rolled back.
    }
    throw error;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }

  applySchema(db);
  seedDatabase(db, fieldEncKey);
}
