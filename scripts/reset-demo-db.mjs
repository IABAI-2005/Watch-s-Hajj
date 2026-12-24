import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../backend/src/config.ts';
import { openDatabase } from '../backend/src/db/client.ts';
import { resetSyntheticDemoDatabase } from '../backend/src/db/reset-demo.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const demoDir = path.join(repoRoot, 'data', 'demo');
const demoDbPath = path.join(demoDir, 'spw-demo.sqlite');
const configuredDb = process.env.DB_PATH
  ? path.resolve(repoRoot, process.env.DB_PATH)
  : path.join(repoRoot, 'data', 'spw.sqlite');

if (path.resolve(demoDbPath) === configuredDb) {
  throw new Error('Refusing to reset the configured project database.');
}

fs.mkdirSync(demoDir, { recursive: true });
for (const suffix of ['', '-wal', '-shm']) {
  const filePath = `${demoDbPath}${suffix}`;
  if (fs.existsSync(filePath)) fs.rmSync(filePath);
}

process.env.DB_PATH = demoDbPath;
const config = loadConfig(repoRoot);
const db = openDatabase(config.dbPath);

try {
  resetSyntheticDemoDatabase(db, config.fieldEncKey);
  console.log(`Reset synthetic demo database at ${demoDbPath}`);
  console.log('Seeded 50 pilgrims, 56 watches, 3 hotels, 4 routes, and all six product roles.');
} finally {
  db.close();
}
