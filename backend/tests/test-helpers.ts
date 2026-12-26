import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openDatabase, applySchema } from '../src/db/client.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { requireDemoPassword } from '../src/db/demo-password.ts';
import type { AppConfig } from '../src/config.ts';
import { buildApp, type RouteRegistrar } from '../src/server.ts';

export async function createTestApp(
  extraRoutes: RouteRegistrar[] = [],
  configOverrides: Partial<AppConfig> = {}
) {
  const fieldEncKey = crypto.randomBytes(32);
  const config: AppConfig = {
    port: 0,
    host: '127.0.0.1',
    nodeEnv: 'test',
    dbPath: ':memory:',
    mapDataDir: 'data/map',
    jwtSecret: crypto.randomBytes(32).toString('base64'),
    fieldEncKey,
    ...configOverrides
  };
  const db = openDatabase(':memory:');
  applySchema(db);
  seedDatabase(db, fieldEncKey);
  const instance = await buildApp(config, {
    db,
    registerExtraRoutes: extraRoutes,
    startClockInterval: false,
    frontendDistDir: '__nonexistent_dist__'
  });
  return instance;
}

export async function loginAs(
  app: FastifyInstance,
  username: string,
  password = requireDemoPassword()
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { username, password }
  });
  if (res.statusCode !== 200) {
    throw new Error(`Login failed for ${username}: ${res.statusCode} ${res.body}`);
  }
  const cookieHeader = res.headers['set-cookie'];
  const raw = Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader;
  if (!raw) throw new Error('Missing Set-Cookie header');
  return raw.split(';')[0];
}
