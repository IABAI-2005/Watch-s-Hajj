import { withImmediateTransaction, type SqliteDb } from './client.ts';
import { seedDatabase } from './seed.ts';
import {
  FEATURE002_BOOTSTRAP_MARKER_KEY,
  FEATURE002_BOOTSTRAP_VERSION,
  seedDatabaseV2
} from './seed-v2.ts';

export type BootstrapResult = {
  mode: 'fresh_full_seed' | 'v2_upgraded' | 'already_bootstrapped';
  markerVersion: string;
};

/**
 * Startup database bootstrap & versioned Feature 002 upgrade guard.
 * - Fresh empty DB (`users = 0`): runs full `seedDatabase` (which atomically invokes `seedDatabaseV2`).
 * - Already bootstrapped (`system_settings[feature002_bootstrap_version] === '2.0.0'`): NO-OP
 *   (never overwrites customized settings and never resurrects deleted templates/packages).
 * - Legacy Feature 001 DB (`users > 0`, missing/older marker): runs `seedDatabaseV2` atomically
 *   inside `BEGIN IMMEDIATE` and records the versioned marker only after all inserts succeed.
 */
export function bootstrapDatabase(db: SqliteDb, fieldEncKey: Buffer): BootstrapResult {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (userCount.c === 0) {
    seedDatabase(db, fieldEncKey);
    return { mode: 'fresh_full_seed', markerVersion: FEATURE002_BOOTSTRAP_VERSION };
  }

  const marker = db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .get(FEATURE002_BOOTSTRAP_MARKER_KEY) as { value: string } | undefined;

  if (marker?.value === FEATURE002_BOOTSTRAP_VERSION) {
    return { mode: 'already_bootstrapped', markerVersion: FEATURE002_BOOTSTRAP_VERSION };
  }

  withImmediateTransaction(db, () => {
    seedDatabaseV2(db);
  });

  return { mode: 'v2_upgraded', markerVersion: FEATURE002_BOOTSTRAP_VERSION };
}
