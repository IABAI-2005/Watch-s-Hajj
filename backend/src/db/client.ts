import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type SqliteDb = DatabaseSync;

export function openDatabase(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function applySchemaV2(db: DatabaseSync, schemaV2Path?: string): void {
  // Idempotently add 6th independent hotel capability flag (D-043) defaulting to 0
  const hotelCols = db.prepare('PRAGMA table_info(hotels)').all() as Array<{ name: string }>;
  const hasJourneyOps = hotelCols.some((c) => c.name === 'cap_journey_operations');
  if (!hasJourneyOps) {
    db.exec(
      'ALTER TABLE hotels ADD COLUMN cap_journey_operations INTEGER NOT NULL DEFAULT 0 CHECK (cap_journey_operations IN (0, 1));'
    );
  }
  const resolvedV2 = schemaV2Path ?? path.join(__dirname, 'schema-v2.sql');
  const ddlV2 = fs.readFileSync(resolvedV2, 'utf8');
  db.exec(ddlV2);
}

export function applySchema(db: DatabaseSync, schemaPath?: string): void {
  const resolved = schemaPath ?? path.join(__dirname, 'schema.sql');
  const ddl = fs.readFileSync(resolved, 'utf8');
  db.exec(ddl);
  if (!schemaPath) {
    applySchemaV2(db);
  }
}

/**
 * Strictly synchronous BEGIN IMMEDIATE transaction helper for node:sqlite DatabaseSync.
 * CRITICAL: Never pass an async callback or await inside `fn` — DatabaseSync is
 * synchronous and shared per process, so awaiting would interleave transactions.
 */
export function withImmediateTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    if (result && typeof (result as unknown as { then?: unknown }).then === 'function') {
      throw new Error('withImmediateTransaction callback must be synchronous (no Promises/await)');
    }
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback failure if SQLite already rolled back
    }
    throw err;
  }
}
