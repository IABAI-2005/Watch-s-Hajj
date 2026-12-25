import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Feature 002 US4 — 6 Roles x 6 Flags RBAC, Hotel Provisioning & Exclusive HOS Allowlist (T029–T035, SC-009)', () => {
  it('enforces cap_journey_operations=0 default, HIS provisioning rules, exclusive 4-item HOS allowlist, strict denylist, cross-hotel isolation, and 0 seventh role', async () => {
    const inst = await createTestApp();
    try {
      const cookies = {
        ops: await loginAs(inst.app, 'ops'),
        adm: await loginAs(inst.app, 'admin'),
        mv: await loginAs(inst.app, 'viewer'),
        gs: await loginAs(inst.app, 'supervisor1'),
        hisSos: await loginAs(inst.app, 'his_sos'),
        hosSos: await loginAs(inst.app, 'hos_sos'),
        hisInv: await loginAs(inst.app, 'his_inv')
      };

      // 1. H-MON (Al-Safwa) has cap_journey_operations = 1 per Step 8 / Section 8; all other hotels stay 0
      const hotels = inst.db
        .prepare('SELECT id, cap_journey_operations FROM hotels')
        .all() as Array<{ id: string; cap_journey_operations: number }>;
      expect(hotels.length).toBeGreaterThanOrEqual(3);
      for (const h of hotels) {
        if (h.id === 'H-MON') expect(h.cap_journey_operations).toBe(1);
        else expect(h.cap_journey_operations).toBe(0);
      }

      // 2. While cap_journey_operations = 0, HOS is denied GET /journeys (403)
      const hosDeniedBefore = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journeys',
        headers: { cookie: cookies.hosSos }
      });
      expect(hosDeniedBefore.statusCode).toBe(403);

      // 3. ADM enables cap_journey_operations via PATCH /hotels/:id/capabilities (audited)
      const capRes = await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: cookies.adm },
        payload: { cap_journey_operations: true }
      });
      expect(capRes.statusCode).toBe(200);
      expect(capRes.json().hotel.cap_journey_operations).toBe(1);

      // HIS NEVER receives cap_journey_operations = true even when hotel enables it (D-043)
      const hisMe = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        headers: { cookie: cookies.hisSos }
      });
      expect(hisMe.json().user.hotelCapabilities.cap_journey_operations).toBe(false);

      // 4. Pick an available watch & active-stay guest at H-SOS
      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string } | undefined;
      expect(watchRow).toBeDefined();
      const watchId = watchRow!.id;

      // Ensure an active stay guest at H-SOS exists
      const stayRow = inst.db
        .prepare(`
          SELECT hs.pilgrim_id, p.group_id
          FROM hotel_stays hs
          JOIN pilgrims p ON p.id = hs.pilgrim_id
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string; group_id: string } | undefined;
      expect(stayRow).toBeDefined();
      const pilgrimId = stayRow!.pilgrim_id;
      const groupId = stayRow!.group_id;

      const templateRow = inst.db
        .prepare("SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1")
        .get() as { id: string } | undefined;
      expect(templateRow).toBeDefined();
      const templateId = templateRow!.id;

      // 5. Provisioning RBAC: HOS, GS, MV, cross-hotel HIS -> 403
      for (const badCookie of [cookies.hosSos, cookies.gs, cookies.mv, cookies.hisInv]) {
        const res = await inst.app.inject({
          method: 'POST',
          url: `/api/v1/watches/${watchId}/provision-journey`,
          headers: { cookie: badCookie },
          payload: { pilgrimId, templateId }
        });
        expect(res.statusCode).toBe(403);
      }

      // HIS cannot supply custom religious rules or ritual sequences (403 + audit)
      const customRulesAttempt = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchId}/provision-journey`,
        headers: { cookie: cookies.hisSos },
        payload: {
          pilgrimId,
          templateId,
          pathway_type: 'hajj_ifrad',
          rules_json: { custom: true }
        }
      });
      expect(customRulesAttempt.statusCode).toBe(403);

      // HIS succeeds for own-hotel checkout guest + approved template + non-religious prefs
      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchId}/provision-journey`,
        headers: { cookie: cookies.hisSos },
        payload: {
          pilgrimId,
          templateId,
          pref_locale: 'ar',
          pref_volume_pct: 75,
          pref_default_visual_mode: 'high_contrast'
        }
      });
      expect(provRes.statusCode).toBe(200);
      const provBody = provRes.json();
      expect(provBody.journey.pathway_type).toBeTruthy();
      expect(provBody.journey.pref_locale).toBe('ar');
      expect(provBody.journey.pref_volume_pct).toBe(75);
      expect(provBody.journey.pref_default_visual_mode).toBe('high_contrast');
      expect(provBody.provisioningJob.channel_mode).toBe('hotel_provisioning_local');
      expect(provBody.provisioningJob.status).toBe('applied');
      const journeyId = provBody.journey.id as string;

      // GET /watches/:id/provisioning-jobs: HIS (own), ADM, OPS -> 200; cross-hotel HIS, HOS, GS, MV -> 403
      for (const okCookie of [cookies.hisSos, cookies.adm, cookies.ops]) {
        const res = await inst.app.inject({
          method: 'GET',
          url: `/api/v1/watches/${watchId}/provisioning-jobs`,
          headers: { cookie: okCookie }
        });
        expect(res.statusCode).toBe(200);
        expect(res.json().jobs.length).toBeGreaterThanOrEqual(1);
      }
      for (const badCookie of [cookies.hisInv, cookies.hosSos, cookies.gs, cookies.mv]) {
        const res = await inst.app.inject({
          method: 'GET',
          url: `/api/v1/watches/${watchId}/provisioning-jobs`,
          headers: { cookie: badCookie }
        });
        expect(res.statusCode).toBe(403);
      }

      // 6. GET /journeys RBAC: HIS, ADM, MV -> 403; HOS(cap=1), GS, OPS -> 200
      for (const badCookie of [cookies.hisSos, cookies.adm, cookies.mv]) {
        const res = await inst.app.inject({
          method: 'GET',
          url: '/api/v1/journeys',
          headers: { cookie: badCookie }
        });
        expect(res.statusCode).toBe(403);
      }

      const hosJourneys = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journeys',
        headers: { cookie: cookies.hosSos }
      });
      expect(hosJourneys.statusCode).toBe(200);
      const found = (hosJourneys.json().journeys as Array<Record<string, unknown>>).find((j) => j.id === journeyId);
      expect(found).toBeDefined();
      // Minimized projection: zero medical, raw voice, or detailed history fields
      expect(found!.blood_type).toBeUndefined();
      expect(found!.raw_voice).toBeUndefined();
      expect(found!.confirmation_history).toBeUndefined();
      expect(found!.tracks).toBeUndefined();

      // 7. PATCH /journeys/:id/operational: exclusive 4-item allowlist for HOS (cap=1)
      const groupRoute = inst.db
        .prepare('SELECT id FROM waypoint_routes WHERE group_id = ? LIMIT 1')
        .get(groupId) as { id: string } | undefined;
      const groupAp = inst.db
        .prepare('SELECT id FROM assembly_points WHERE group_id = ? LIMIT 1')
        .get(groupId) as { id: string } | undefined;

      const allowPatch: Record<string, unknown> = {
        pref_locale: 'en',
        pref_volume_pct: 60,
        pref_default_visual_mode: 'simple_primary',
        triggerOperationalSync: true
      };
      if (groupRoute) allowPatch.assigned_route_id = groupRoute.id;
      if (groupAp) allowPatch.assigned_assembly_point_id = groupAp.id;

      const okPatch = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: cookies.hosSos },
        payload: allowPatch
      });
      expect(okPatch.statusCode).toBe(200);
      expect(okPatch.json().journey.pref_locale).toBe('en');
      expect(okPatch.json().journey.pref_volume_pct).toBe(60);
      expect(okPatch.json().journey.pref_default_visual_mode).toBe('simple_primary');
      expect(okPatch.json().operationalSyncQueued).toBe(true);

      // 8. Strict denylist for HOS (403 + audit)
      const denyPayloads: Array<Record<string, unknown>> = [
        { pathway_type: 'hajj_qiran' },
        { ritual_package_id: 'PKG-OTHER' },
        { template_id: 'TPL-OTHER' },
        { rules_json: '{}' },
        { confirmed_stage_ids: ['umrah_tawaf'] },
        { approval_status: 'scholarly_approved' }
      ];
      for (const badPayload of denyPayloads) {
        const denyRes = await inst.app.inject({
          method: 'PATCH',
          url: `/api/v1/journeys/${journeyId}/operational`,
          headers: { cookie: cookies.hosSos },
          payload: badPayload
        });
        expect(denyRes.statusCode).toBe(403);
      }

      // HIS, ADM, GS, MV cannot patch operational journey
      for (const badCookie of [cookies.hisSos, cookies.adm, cookies.gs, cookies.mv]) {
        const denyRes = await inst.app.inject({
          method: 'PATCH',
          url: `/api/v1/journeys/${journeyId}/operational`,
          headers: { cookie: badCookie },
          payload: { pref_volume_pct: 50 }
        });
        expect(denyRes.statusCode).toBe(403);
      }

      // 9. Kept-detached journey: HOS blocked, OPS/GS still see via LEFT JOIN
      inst.db
        .prepare("UPDATE pilgrim_journeys SET status = 'kept_detached', hotel_view_active = 0, hotel_id = NULL WHERE id = ?")
        .run(journeyId);

      const hosAfterDetach = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journeys',
        headers: { cookie: cookies.hosSos }
      });
      expect((hosAfterDetach.json().journeys as Array<{ id: string }>).some((j) => j.id === journeyId)).toBe(false);

      const hosPatchDetach = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: cookies.hosSos },
        payload: { pref_volume_pct: 40 }
      });
      expect(hosPatchDetach.statusCode).toBe(403);

      const opsAfterDetach = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journeys',
        headers: { cookie: cookies.ops }
      });
      expect((opsAfterDetach.json().journeys as Array<{ id: string }>).some((j) => j.id === journeyId)).toBe(true);

      // 10. Verify medical (OPS-only, D-037), tracks (OPS-only, D-038), and zero 7th role (D-040)
      const hosMed = await inst.app.inject({
        method: 'GET',
        url: `/api/v1/pilgrims/${pilgrimId}/medical`,
        headers: { cookie: cookies.hosSos }
      });
      expect(hosMed.statusCode).toBe(403);

      const hosTracks = await inst.app.inject({
        method: 'GET',
        url: `/api/v1/pilgrims/${pilgrimId}/tracks`,
        headers: { cookie: cookies.hosSos }
      });
      expect(hosTracks.statusCode).toBe(403);

      const roleRows = inst.db.prepare('SELECT DISTINCT role FROM users').all() as Array<{ role: string }>;
      expect(roleRows.length).toBeLessThanOrEqual(6);
      expect(roleRows.some((r) => r.role === 'hotel_admin')).toBe(false);
    } finally {
      await inst.close();
    }
  });

  it('T030: rejects provisioning when an assigned watch belongs to a different active pilgrim, and allows matching pilgrim', async () => {
    const inst = await createTestApp();
    try {
      const hisSos = await loginAs(inst.app, 'his_sos');
      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const guests = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 2")
        .all() as Array<{ pilgrim_id: string }>;
      expect(guests.length).toBe(2);
      const [p1, p2] = [guests[0].pilgrim_id, guests[1].pilgrim_id];
      const tpl = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };

      // Assign watch to p1
      const assignRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/assign-pilgrim`,
        headers: { cookie: hisSos },
        payload: { pilgrimId: p1 }
      });
      expect(assignRes.statusCode).toBe(200);

      // Mismatching pilgrim p2 must be rejected (403 + audit denied)
      const mismatchRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSos },
        payload: { pilgrimId: p2, templateId: tpl.id }
      });
      expect(mismatchRes.statusCode).toBe(403);
      expect(mismatchRes.json().error.code).toBe('FORBIDDEN');

      const deniedLog = inst.db
        .prepare("SELECT outcome FROM audit_logs WHERE action = 'journey_provision' AND target_id = ? AND outcome = 'denied' ORDER BY id DESC LIMIT 1")
        .get(watchRow.id) as { outcome: string } | undefined;
      expect(deniedLog?.outcome).toBe('denied');

      // Matching pilgrim p1 succeeds
      const matchRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSos },
        payload: { pilgrimId: p1, templateId: tpl.id }
      });
      expect(matchRes.statusCode).toBe(200);
      expect(matchRes.json().journey.pilgrim_id).toBe(p1);
    } finally {
      await inst.close();
    }
  });

  it('T031: rejects HOS patchOperational when linked hotel_stays is inactive or hotel_view_active = 0', async () => {
    const inst = await createTestApp();
    try {
      const adm = await loginAs(inst.app, 'admin');
      const hisSos = await loginAs(inst.app, 'his_sos');
      const hosSos = await loginAs(inst.app, 'hos_sos');

      await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: adm },
        payload: { cap_journey_operations: true }
      });

      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayRow = inst.db
        .prepare("SELECT id, pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1")
        .get() as { id: string; pilgrim_id: string };
      const tpl = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSos },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tpl.id }
      });
      expect(provRes.statusCode).toBe(200);
      const journeyId = provRes.json().journey.id as string;

      // Case 1: hotel_stays.hotel_view_active = 0 while pilgrim_journeys.hotel_view_active is still 1
      inst.db.prepare('UPDATE hotel_stays SET hotel_view_active = 0 WHERE id = ?').run(stayRow.id);
      const hiddenStayRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: hosSos },
        payload: { pref_volume_pct: 55 }
      });
      expect(hiddenStayRes.statusCode).toBe(403);
      expect(hiddenStayRes.json().error.code).toBe('FORBIDDEN');

      // Case 2: hotel_stays.status != 'active' while hotel_view_active = 1
      inst.db.prepare("UPDATE hotel_stays SET hotel_view_active = 1, status = 'ended_checkout' WHERE id = ?").run(stayRow.id);
      const inactiveStayRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: hosSos },
        payload: { pref_volume_pct: 55 }
      });
      expect(inactiveStayRes.statusCode).toBe(403);
      expect(inactiveStayRes.json().error.code).toBe('FORBIDDEN');

      const deniedLogs = inst.db
        .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'journey_operational_patch' AND target_id = ? AND outcome = 'denied'")
        .get(journeyId) as { c: number };
      expect(deniedLogs.c).toBe(2);

      // Case 3: Restore active & visible -> patch succeeds
      inst.db.prepare("UPDATE hotel_stays SET hotel_view_active = 1, status = 'active' WHERE id = ?").run(stayRow.id);
      const okRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: hosSos },
        payload: { pref_volume_pct: 55 }
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json().journey.pref_volume_pct).toBe(55);
    } finally {
      await inst.close();
    }
  });
});
