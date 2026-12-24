import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openDatabase, applySchema } from '../src/db/client.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { buildApp } from '../src/server.ts';
import { loginAs } from './test-helpers.ts';

describe('Offline Map Authenticated Serving & HTTP Range (US4)', () => {
  it('enforces auth, loads dynamic manifest.json, and serves HTTP 206 Partial Content', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spw-map-test-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'manifest.json'), JSON.stringify({
        verified: false,
        source: 'test-fixture-only',
        license: 'test-only',
        attribution: 'Test Fixture',
        bounds: [39.8, 21.3, 40.0, 21.5],
        minZoom: 10,
        maxZoom: 16
      }));
      fs.writeFileSync(path.join(tmpDir, 'style.json'), JSON.stringify({ version: 8, sources: {}, layers: [] }));
      fs.writeFileSync(path.join(tmpDir, 'makkah.pmtiles'), Buffer.from('0123456789ABCDEF'));

      const fieldEncKey = crypto.randomBytes(32);
      const db = openDatabase(':memory:');
      applySchema(db);
      seedDatabase(db, fieldEncKey);
      const inst = await buildApp({
        port: 0, host: '127.0.0.1', nodeEnv: 'test', dbPath: ':memory:',
        mapDataDir: tmpDir, jwtSecret: crypto.randomBytes(32).toString('base64'), fieldEncKey
      }, { db, startClockInterval: false, frontendDistDir: '__none__' });

      try {
        // Unauthenticated -> 401
        expect((await inst.app.inject({ method: 'GET', url: '/api/v1/map/status' })).statusCode).toBe(401);

        const ops = await loginAs(inst.app, 'ops');
        const st = await inst.app.inject({ method: 'GET', url: '/api/v1/map/status', headers: { cookie: ops } });
        expect(st.statusCode).toBe(200);
        expect(st.json().installed).toBe(true);
        expect(st.json().attribution).toBe('Test Fixture');

        const range = await inst.app.inject({
          method: 'GET', url: '/api/v1/map/makkah.pmtiles',
          headers: { cookie: ops, range: 'bytes=0-3' }
        });
        expect(range.statusCode).toBe(206);
        expect(range.headers['content-range']).toBe('bytes 0-3/16');
        expect(range.body).toBe('0123');
      } finally {
        await inst.close();
        db.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
