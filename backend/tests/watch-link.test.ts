import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { normalizePublicBaseUrl } from '../src/config.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

function assignedWatchForHotel(db: any, hotelId: string) {
  return db
    .prepare("SELECT id, current_hotel_id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 AND current_hotel_id = ? ORDER BY id ASC LIMIT 1")
    .get(hotelId) as { id: string; current_hotel_id: string } | undefined;
}

describe('Part 2: Full watch link generation (PUBLIC_BASE_URL fallback, hash-only storage, RBAC)', () => {
  it('builds the full link from PUBLIC_BASE_URL and stores only the code hash; status never reveals the link', async () => {
    const inst = await createTestApp([], { publicBaseUrl: 'https://demo.example.ts.net/' });
    try {
      const ops = await loginAs(inst.app, 'ops');
      const watch = inst.db
        .prepare("SELECT id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 ORDER BY id ASC LIMIT 1")
        .get() as { id: string };

      const res = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: ops, 'x-spw-csrf': '1' }
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { code: string; path: string; url: string };
      expect(body.path).toBe(`/p/${body.code}`);
      expect(body.url).toBe(`https://demo.example.ts.net/p/${body.code}`);
      expect(body.code.length).toBeGreaterThanOrEqual(16);

      const row = inst.db
        .prepare('SELECT code_hash FROM watch_access_codes WHERE watch_id = ? ORDER BY created_sim_ms DESC LIMIT 1')
        .get(watch.id) as { code_hash: string };
      const expectedHash = createHash('sha256').update(body.code).digest('hex');
      expect(row.code_hash).toBe(expectedHash);
      expect(row.code_hash).not.toBe(body.code);
      const rawColumns = JSON.stringify(row);
      expect(rawColumns).not.toContain(body.code);
      expect(rawColumns).not.toContain('https://demo.example.ts.net');

      const status = await inst.app.inject({
        method: 'GET',
        url: `/api/v1/watches/${watch.id}/access-code/status`,
        headers: { cookie: ops }
      });
      expect(status.statusCode).toBe(200);
      const statusJson = status.json();
      expect(statusJson.active).toBe(true);
      const statusText = JSON.stringify(statusJson);
      expect(statusText).not.toContain(body.code);
      expect(statusText).not.toContain('/p/');
      expect(statusText).not.toContain('demo.example.ts.net');
    } finally {
      await inst.close();
    }
  });

  it('falls back to the current request origin when PUBLIC_BASE_URL is not configured', async () => {
    const inst = await createTestApp([], { publicBaseUrl: null });
    try {
      const ops = await loginAs(inst.app, 'ops');
      const watch = inst.db
        .prepare("SELECT id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 ORDER BY id ASC LIMIT 1")
        .get() as { id: string };

      const res = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: ops, 'x-spw-csrf': '1', host: 'pilgrim.local:3000', origin: 'http://pilgrim.local:3000' }
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { code: string; url: string };
      expect(body.url).toBe(`http://pilgrim.local:3000/p/${body.code}`);
    } finally {
      await inst.close();
    }
  });

  it('allows only OPS, ADM, and same-hotel HIS; denies HOS, supervisors, viewers, and cross-hotel HIS with audit', async () => {
    const inst = await createTestApp();
    try {
      const watch = assignedWatchForHotel(inst.db, 'H-MON');
      expect(watch).toBeTruthy();
      const allowed = ['ops', 'admin', 'his_mon'];
      for (const account of allowed) {
        const cookie = await loginAs(inst.app, account);
        const res = await inst.app.inject({
          method: 'POST',
          url: `/api/v1/watches/${watch!.id}/access-code`,
          headers: { cookie, 'x-spw-csrf': '1' }
        });
        expect(res.statusCode, account).toBe(200);
        expect(res.json().url).toContain('/p/');
      }

      for (const [account, expected] of [
        ['hos_mon', 403],
        ['his_sos', 403],
        ['supervisor1', 403],
        ['viewer', 403],
        ['his_inv', 403]
      ] as const) {
        const cookie = await loginAs(inst.app, account);
        const res = await inst.app.inject({
          method: 'POST',
          url: `/api/v1/watches/${watch!.id}/access-code`,
          headers: { cookie, 'x-spw-csrf': '1' }
        });
        expect(res.statusCode, account).toBe(expected);
      }
    } finally {
      await inst.close();
    }
  });

  it('regenerating invalidates the previous link and revoking invalidates the current link', async () => {
    const inst = await createTestApp();
    try {
      const his = await loginAs(inst.app, 'his_mon');
      const watch = assignedWatchForHotel(inst.db, 'H-MON')!;
      const issue = async () =>
        (await inst.app.inject({
          method: 'POST',
          url: `/api/v1/watches/${watch.id}/access-code`,
          headers: { cookie: his, 'x-spw-csrf': '1' }
        })).json() as { code: string; url: string };

      const first = await issue();
      const second = await issue();
      expect(second.code).not.toBe(first.code);
      expect(second.url).not.toBe(first.url);

      const oldSession = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: first.code }
      });
      expect(oldSession.statusCode).toBe(401);

      const activeSession = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: second.code }
      });
      expect(activeSession.statusCode).toBe(200);

      const revoked = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code/revoke`,
        headers: { cookie: his, 'x-spw-csrf': '1' }
      });
      expect(revoked.statusCode).toBe(200);
      expect(revoked.json().revoked).toBe(true);

      const afterRevoke = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: second.code }
      });
      expect(afterRevoke.statusCode).toBe(401);
    } finally {
      await inst.close();
    }
  });

  it('normalizes PUBLIC_BASE_URL and rejects non-http/query values', () => {
    expect(normalizePublicBaseUrl('')).toBeNull();
    expect(normalizePublicBaseUrl(undefined)).toBeNull();
    expect(normalizePublicBaseUrl('REPLACE_WITH_PUBLIC_URL')).toBeNull();
    expect(normalizePublicBaseUrl('https://my-box.tail1234.ts.net/')).toBe('https://my-box.tail1234.ts.net');
    expect(normalizePublicBaseUrl('https://example.org/app/')).toBe('https://example.org/app');
    expect(normalizePublicBaseUrl('http://localhost:3000')).toBe('http://localhost:3000');
    expect(() => normalizePublicBaseUrl('ftp://example.org')).toThrow();
    expect(() => normalizePublicBaseUrl('not a url')).toThrow();
    expect(() => normalizePublicBaseUrl('https://example.org/?a=1')).toThrow();
  });
});
