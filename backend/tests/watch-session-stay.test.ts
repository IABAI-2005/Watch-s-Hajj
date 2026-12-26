import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

function getAssignedWatch(db: any): { id: string; current_hotel_id: string } {
  return db
    .prepare("SELECT id, current_hotel_id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 ORDER BY id ASC LIMIT 1")
    .get() as { id: string; current_hotel_id: string };
}

describe('Feature 003 Phase 1 — Stay-Duration Revocable Watch Session (D-054)', () => {
  it('issues sliding 24 h cookie for active hotel stay and refreshes it on GET /api/v1/pilgrim/me', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watch = getAssignedWatch(inst.db);

      const issued = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code } = issued.json();

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code }
      });
      expect(sess.statusCode).toBe(200);
      const setCookie = String(sess.headers['set-cookie']);
      expect(setCookie).toContain('Max-Age=86400');

      const watchCookie = setCookie.split(';')[0];
      const me = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(me.statusCode).toBe(200);
      expect(String(me.headers['set-cookie'])).toContain('Max-Age=86400');
    } finally {
      await inst.close();
    }
  });

  it('revokes session immediately on explicit revoke, code regeneration, and denies cross-hotel HIS revocation with audit log', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const hisSosCookie = await loginAs(inst.app, 'his_sos'); // H-SOS
      const watch = inst.db
        .prepare("SELECT id, current_hotel_id FROM watches WHERE pool_status = 'assigned' AND device_has_pilgrim_data = 1 AND current_hotel_id = 'H-MON' LIMIT 1")
        .get() as { id: string; current_hotel_id: string };
      expect(watch).toBeTruthy();
      const hisMonCookie = await loginAs(inst.app, 'his_mon'); // same hotel H-MON

      const issued = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code: code1 } = issued.json();

      const sess1 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: code1 }
      });
      const watchCookie1 = String(sess1.headers['set-cookie']).split(';')[0];

      // Cross-hotel HIS (H-SOS) MUST be denied (403) and audit-logged
      const crossRevoke = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code/revoke`,
        headers: { cookie: hisSosCookie, 'x-spw-csrf': '1' }
      });
      expect(crossRevoke.statusCode).toBe(403);
      const deniedAudit = inst.db
        .prepare("SELECT outcome FROM audit_logs WHERE action = 'watch_access_code_revoke' AND target_id = ? AND outcome = 'denied' LIMIT 1")
        .get(watch.id) as { outcome: string } | undefined;
      expect(deniedAudit?.outcome).toBe('denied');

      // Code regeneration immediately invalidates prior watch session
      const regen = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      expect(regen.statusCode).toBe(200);
      expect(
        (await inst.app.inject({ method: 'GET', url: '/api/v1/pilgrim/me', headers: { cookie: watchCookie1 } })).statusCode
      ).toBe(401);

      const sess2 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: regen.json().code }
      });
      const watchCookie2 = String(sess2.headers['set-cookie']).split(';')[0];

      // Same-hotel HIS revoke succeeds and invalidates the active session immediately
      const revoked = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code/revoke`,
        headers: { cookie: hisMonCookie, 'x-spw-csrf': '1' }
      });
      expect(revoked.statusCode).toBe(200);
      expect(revoked.json().revoked).toBe(true);

      const afterMe = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie2 }
      });
      expect(afterMe.statusCode).toBe(401);
    } finally {
      await inst.close();
    }
  });

  it('issues 12 h (Max-Age=43200) TTL for ownership_transferred_kept watches (D-036/D-054)', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watch = getAssignedWatch(inst.db);
      const pilgrim = inst.db
        .prepare('SELECT pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
        .get(watch.id) as { pilgrim_id: string };

      // Transition watch to ownership_transferred_kept (D-036)
      inst.db
        .prepare("UPDATE watches SET pool_status = 'ownership_transferred_kept', current_hotel_id = NULL, kept_by_pilgrim_id = ? WHERE id = ?")
        .run(pilgrim.pilgrim_id, watch.id);
      inst.db
        .prepare('UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ? WHERE watch_id = ? AND ended_at_sim_ms IS NULL')
        .run(inst.ctx.clockService.nowMs(), watch.id);

      const issued = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      expect(issued.statusCode).toBe(200);

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: issued.json().code }
      });
      expect(sess.statusCode).toBe(200);
      expect(String(sess.headers['set-cookie'])).toContain('Max-Age=43200');
    } finally {
      await inst.close();
    }
  });

  it('revokes session immediately when the linked hotel stay ends', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const watch = getAssignedWatch(inst.db);

      const issued = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const { code } = issued.json();

      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      // End the active hotel stay
      inst.db.prepare(`
        UPDATE hotel_stays
        SET status = 'ended_checkout', hotel_view_active = 0, ended_at_sim_ms = ?
        WHERE status = 'active' AND pilgrim_id = (
          SELECT pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1
        )
      `).run(inst.ctx.clockService.nowMs(), watch.id);

      const afterStayEnd = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(afterStayEnd.statusCode).toBe(401);
    } finally {
      await inst.close();
    }
  });
});
