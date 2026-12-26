import fs from 'node:fs';
import path from 'node:path';
import { requireDemoPassword } from './db/demo-password.ts';

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  dbPath: string;
  mapDataDir: string;
  jwtSecret: string;
  fieldEncKey: Buffer;
  /** Optional server-only Gemini API key for the bounded guidance assistant. Never sent to the browser. */
  geminiApiKey?: string | null;
  /** Optional Gemini model name (defaults to a currently available Flash-Lite model). */
  geminiModel?: string;
}

function loadDotEnvIfPresent(rootDir: string): void {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

export function loadConfig(repoRoot?: string): AppConfig {
  const root = repoRoot ?? path.resolve(process.cwd(), process.cwd().endsWith('backend') ? '..' : '.');
  loadDotEnvIfPresent(root);
  requireDemoPassword(process.env.DEMO_PASSWORD);

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 16 || jwtSecret.startsWith('REPLACE_WITH_')) {
    throw new Error('JWT_SECRET must be set to a non-placeholder secret (at least 16 chars) in environment or .env');
  }

  const fieldKeyB64 = process.env.FIELD_ENC_KEY_BASE64;
  if (!fieldKeyB64 || fieldKeyB64.startsWith('REPLACE_WITH_')) {
    throw new Error('FIELD_ENC_KEY_BASE64 must be set to a valid 32-byte base64 key in environment or .env');
  }
  const fieldEncKey = Buffer.from(fieldKeyB64, 'base64');
  if (fieldEncKey.length !== 32) {
    throw new Error(`FIELD_ENC_KEY_BASE64 must decode to exactly 32 bytes (got ${fieldEncKey.length})`);
  }

  const dbPathRaw = process.env.DB_PATH || 'data/spw.sqlite';
  const dbPath = path.isAbsolute(dbPathRaw) ? dbPathRaw : path.resolve(root, dbPathRaw);
  const mapDirRaw = process.env.MAP_DATA_DIR || 'data/map';
  const mapDataDir = path.isAbsolute(mapDirRaw) ? mapDirRaw : path.resolve(root, mapDirRaw);

  const rawGeminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiApiKey =
    rawGeminiKey && !rawGeminiKey.startsWith('REPLACE_WITH_') ? rawGeminiKey : null;

  return {
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || '127.0.0.1',
    nodeEnv: process.env.NODE_ENV || 'development',
    dbPath,
    mapDataDir,
    jwtSecret,
    fieldEncKey,
    geminiApiKey,
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite'
  };
}
