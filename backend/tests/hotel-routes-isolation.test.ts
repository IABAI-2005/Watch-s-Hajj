import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applySchemaV3 } from '../src/db/client.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Feature 003 Phase 3 — Hotel Routes (D-053), Packages, Handover, Honest Wipe & Cross-Hotel Isolation', () => {
  it('applies idempotent waypoint_routes Phase 3 columns on schema v3', async () => {
    const inst = await createTestApp();
    try {
      applySchemaV3(inst.db);
      applySchemaV3(inst.db);
      const cols = (inst.db.prepare('PRAGMA table_info(waypoint_routes)').all() as Array<{ name: string }>).map(
        (c) => c.name
      );
      expect(cols).toContain('hotel_id');
      expect(cols).toContain('activity_times_json');
      expect(cols).toContain('turn_points_json');
      expect(cols).toContain('approved_by_user_id');
      expect(cols).toContain('approved_at');
    } finally {
      await inst.close();
    }
  });

  it('enforces HOS draft -> OPS approve -> HIS provision, SHA-256 package, handover readiness, honest wipe, cross-hotel 403, and D-038 OPS-only tracks', async () => {
    const inst = await createTestApp();
    try {
      const hosMon = await loginAs(inst.app, 'hos_mon'); // H-MON, cap_journey_operations = 1
      const hisMon = await loginAs(inst.app, 'his_mon'); // H-MON
      const hosSos = await loginAs(inst.app, 'hos_sos'); // H-SOS, cap_journey_operations = 0
      const hisSos = await loginAs(inst.app, 'his_sos'); // H-SOS
      const opsCookie = await loginAs(inst.app, 'ops');
      const gsCookie = await loginAs(inst.app, 'supervisor1');
      const admCookie = await loginAs(inst.app, 'admin');
      const mvCookie = await loginAs(inst.app, 'viewer');

      // 1. HOS without cap_journey_operations is denied (403)
      const deniedDraft = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosSos, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Denied Route',
          name_ar: 'مسار مرفوض',
          waypoints: [
            { lat: 21.4225, lon: 39.8262 },
            { lat: 21.4235, lon: 39.8275 }
          ]
        }
      });
      expect(deniedDraft.statusCode).toBe(403);

      // 2. HIS cannot author routes (403)
      const hisAuthor = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'HIS Route',
          name_ar: 'مسار المخزون',
          waypoints: [
            { lat: 21.4225, lon: 39.8262 },
            { lat: 21.4235, lon: 39.8275 }
          ]
        }
      });
      expect(hisAuthor.statusCode).toBe(403);

      // 3. HOS (H-MON) authors own-hotel draft route with activity time -> forced is_approved = 0
      const createRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Al-Safwa Haram Walk',
          name_ar: 'مسار الصفوة للحرم',
          waypoints: [
            { lat: 21.4225, lon: 39.8262 },
            { lat: 21.4225, lon: 39.8275 },
            { lat: 21.4235, lon: 39.8275 }
          ],
          activityTimes: [
            {
              stageId: 'umrah_tawaf',
              labelAr: 'التوجه للحرم',
              labelEn: 'Walk to Haram',
              startsAtMs: Date.now() + 30 * 60_000
            }
          ]
        }
      });
      expect(createRes.statusCode).toBe(200);
      const draftRoute = createRes.json().route as { id: string; hotel_id: string; is_approved: number };
      expect(draftRoute.hotel_id).toBe('H-MON');
      expect(draftRoute.is_approved).toBe(0);

      // 4. Draft route invisible to H-MON HIS and H-SOS, visible to H-MON HOS and OPS
      const hisMonRoutes = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hisMon } });
      expect((hisMonRoutes.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(false);

      const hosSosRoutes = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hosSos } });
      expect((hosSosRoutes.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(false);

      const hosMonRoutes = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hosMon } });
      expect((hosMonRoutes.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(true);

      // 5. Cross-hotel edit attempt by H-SOS on H-MON route is denied (403)
      const crossEdit = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/routes/${draftRoute.id}`,
        headers: { cookie: hosSos, 'x-spw-csrf': '1' },
        payload: { name_en: 'Tampered' }
      });
      expect(crossEdit.statusCode).toBe(403);

      // 6. Unapproved route CANNOT be synced to a watch (403)
      const hMonAvail = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-MON' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string } | undefined;
      expect(hMonAvail).toBeTruthy();
      const syncDraft = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${hMonAvail!.id}/route-sync`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: { routeId: draftRoute.id }
      });
      expect(syncDraft.statusCode).toBe(403);

      // 7. HOS cannot self-approve (403); OPS approves -> computes turnPoints
      const selfApprove = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/routes/${draftRoute.id}/approve`,
        headers: { cookie: hosMon, 'x-spw-csrf': '1' }
      });
      expect(selfApprove.statusCode).toBe(403);

      const approveRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/routes/${draftRoute.id}/approve`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      expect(approveRes.statusCode).toBe(200);
      const approved = approveRes.json().route as { is_approved: number; turnPoints: unknown[]; approved_by_user_id: string };
      expect(approved.is_approved).toBe(1);
      expect(approved.turnPoints.length).toBeGreaterThanOrEqual(1);
      expect(approved.approved_by_user_id).toBe('U-OPS');

      // 8. Now visible to H-MON HIS, still invisible to H-SOS
      const hisMonAfter = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hisMon } });
      expect((hisMonAfter.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(true);
      const hisSosAfter = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hisSos } });
      expect((hisSosAfter.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(false);

      // 9. Build versioned SHA-256 hotel package for H-MON; cross-hotel read/build denied (403)
      const pkgRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/hotels/H-MON/packages',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' }
      });
      expect(pkgRes.statusCode).toBe(200);
      const pkg = pkgRes.json().package as { id: string; version: number; checksumSha256: string; manifestJson: string };
      const recomputed = crypto.createHash('sha256').update(pkg.manifestJson).digest('hex');
      expect(pkg.checksumSha256).toBe(recomputed);
      expect(pkg.version).toBe(1);

      const crossPkgRead = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/hotels/H-MON/packages/latest',
        headers: { cookie: hisSos }
      });
      expect(crossPkgRead.statusCode).toBe(403);

      // 10. Assigned H-MON watch reads /api/v1/pilgrim/package and pilgrimPlan via /api/v1/pilgrim/me
      const hMonAssigned = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-MON' AND pool_status = 'assigned' AND device_has_pilgrim_data = 1 LIMIT 1")
        .get() as { id: string } | undefined;
      expect(hMonAssigned).toBeTruthy();
      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${hMonAssigned!.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: issue.json().code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      const watchPkg = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/package',
        headers: { cookie: watchCookie }
      });
      expect(watchPkg.statusCode).toBe(200);
      expect(watchPkg.json().package.id).toBe(pkg.id);

      const watchMe = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(watchMe.statusCode).toBe(200);
      expect(watchMe.json().pilgrimPlan.hotelPackage.checksumSha256).toBe(pkg.checksumSha256);

      // D-053: Editing an approved HOS route resets approval to 0 and hides it from HIS until re-approved
      const editAfterApprove = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/routes/${draftRoute.id}`,
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: { name_en: 'Al-Safwa Haram Walk v2' }
      });
      expect(editAfterApprove.statusCode).toBe(200);
      const editedRoute = editAfterApprove.json().route as { is_approved: number; approved_by_user_id: string | null; turnPoints: unknown[] };
      expect(editedRoute.is_approved).toBe(0);
      expect(editedRoute.approved_by_user_id).toBeNull();
      expect(editedRoute.turnPoints).toHaveLength(0);
      const hisMonAfterEdit = await inst.app.inject({ method: 'GET', url: '/api/v1/routes', headers: { cookie: hisMon } });
      expect((hisMonAfterEdit.json().routes as Array<{ id: string }>).some((r) => r.id === draftRoute.id)).toBe(false);

      // 11. Handover readiness checklist + honest wipe + cross-hotel 403
      const targetWatch = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-MON' LIMIT 1")
        .get() as { id: string };

      const hoPending = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/handover`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: {
          packageId: pkg.id,
          packageComplete: true,
          gpsPermissionOk: true,
          soundTestOk: false,
          airplaneReloadOk: true
        }
      });
      expect(hoPending.statusCode).toBe(200);
      expect(hoPending.json().handover.status).toBe('pending');
      expect('last_lat' in hoPending.json().handover).toBe(false);

      const hoReady = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/handover`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: {
          packageId: pkg.id,
          packageComplete: true,
          gpsPermissionOk: true,
          soundTestOk: true,
          airplaneReloadOk: true
        }
      });
      expect(hoReady.statusCode).toBe(200);
      expect(hoReady.json().handover.status).toBe('ready');

      const hoCross = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/handover`,
        headers: { cookie: hisSos, 'x-spw-csrf': '1' },
        payload: { packageComplete: true, gpsPermissionOk: true, soundTestOk: true, airplaneReloadOk: true }
      });
      expect(hoCross.statusCode).toBe(403);

      // Missing packageId -> 404 (not unhandled SQLite FK 500); cross-hotel packageId -> 403
      const hoMissingPkg = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/handover`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: { packageId: 'PKG-DOES-NOT-EXIST', packageComplete: true, gpsPermissionOk: true, soundTestOk: true, airplaneReloadOk: true }
      });
      expect(hoMissingPkg.statusCode).toBe(404);

      const hSosPkg = (
        await inst.app.inject({
          method: 'POST',
          url: '/api/v1/hotels/H-SOS/packages',
          headers: { cookie: admCookie, 'x-spw-csrf': '1' }
        })
      ).json().package as { id: string };
      const hoCrossPkg = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/handover`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: { packageId: hSosPkg.id, packageComplete: true, gpsPermissionOk: true, soundTestOk: true, airplaneReloadOk: true }
      });
      expect(hoCrossPkg.statusCode).toBe(403);

      const wipePartial = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/wipe-report`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: {
          unsentEventsAction: 'handed_over',
          unsentEventsCount: 2,
          indexeddbWiped: true,
          cacheWiped: false,
          failureNote: 'Cache clear failed'
        }
      });
      expect(wipePartial.statusCode).toBe(200);
      expect(wipePartial.json().wipeReport.wipeConfirmed).toBe(false);

      const wipeDone = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/wipe-report`,
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload: {
          unsentEventsAction: 'flushed',
          unsentEventsCount: 0,
          indexeddbWiped: true,
          cacheWiped: true
        }
      });
      expect(wipeDone.statusCode).toBe(200);
      expect(wipeDone.json().wipeReport.wipeConfirmed).toBe(true);

      const wipeCross = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${targetWatch.id}/wipe-report`,
        headers: { cookie: hosSos, 'x-spw-csrf': '1' },
        payload: { unsentEventsAction: 'none', unsentEventsCount: 0, indexeddbWiped: true, cacheWiped: true }
      });
      expect(wipeCross.statusCode).toBe(403);

      // Verify denied cross-hotel actions were actually audit-logged
      for (const action of ['route_update', 'hotel_package_read', 'watch_handover_record', 'watch_device_wipe_report']) {
        const deniedRow = inst.db
          .prepare("SELECT outcome FROM audit_logs WHERE action = ? AND outcome = 'denied' LIMIT 1")
          .get(action) as { outcome: string } | undefined;
        expect(deniedRow?.outcome, `Expected denied audit row for ${action}`).toBe('denied');
      }

      // Cross-hotel alert isolation: H-SOS HOS cannot acknowledge an H-MON journey alert
      const monPilgrim = inst.db
        .prepare("SELECT wpa.pilgrim_id, wpa.watch_id, p.group_id FROM watch_pilgrim_assignments wpa JOIN pilgrims p ON p.id = wpa.pilgrim_id WHERE wpa.hotel_id = 'H-MON' AND wpa.ended_at_sim_ms IS NULL LIMIT 1")
        .get() as { pilgrim_id: string; watch_id: string; group_id: string };
      expect(monPilgrim).toBeTruthy();
      inst.db
        .prepare(`
          INSERT INTO journey_alerts (
            id, type, status, watch_id, journey_id, pilgrim_id, hotel_id, hotel_view_active,
            group_id, compact_summary_en, compact_summary_ar, opened_sim_ms
          ) VALUES ('JA-CROSS-1', 'guide_referral', 'active', ?, NULL, ?, 'H-MON', 1, ?, 'Lost', 'تائه', ?)
        `)
        .run(monPilgrim.watch_id, monPilgrim.pilgrim_id, monPilgrim.group_id, inst.ctx.clockService.nowMs());
      const crossAck = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-alerts/JA-CROSS-1/acknowledge',
        headers: { cookie: hosSos, 'x-spw-csrf': '1' }
      });
      expect(crossAck.statusCode).toBe(403);

      // 12. D-038: Server historical tracks strictly OPS-only
      const pilgrim = inst.db.prepare('SELECT id FROM pilgrims LIMIT 1').get() as { id: string };
      expect((await inst.app.inject({ method: 'GET', url: `/api/v1/pilgrims/${pilgrim.id}/tracks`, headers: { cookie: opsCookie } })).statusCode).toBe(200);
      for (const deniedCookie of [hisMon, hosMon, gsCookie, admCookie, mvCookie]) {
        expect((await inst.app.inject({ method: 'GET', url: `/api/v1/pilgrims/${pilgrim.id}/tracks`, headers: { cookie: deniedCookie } })).statusCode).toBe(403);
      }
    } finally {
      await inst.close();
    }
  });

  it('validates waypoint bounds, activity end times, and HOS PATCH edits while keeping D-053 approval gate', async () => {
    const inst = await createTestApp();
    try {
      const hosMon = await loginAs(inst.app, 'hos_mon');
      const admCookie = await loginAs(inst.app, 'admin');

      // Out-of-range latitude -> 400
      const badLat = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Bad Lat',
          name_ar: 'إحداثيات خاطئة',
          waypoints: [
            { lat: 95, lon: 39.8262 },
            { lat: 21.4235, lon: 39.8275 }
          ]
        }
      });
      expect(badLat.statusCode).toBe(400);

      // Fewer than 2 waypoints -> 400
      const oneWp = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'One Point',
          name_ar: 'نقطة واحدة',
          waypoints: [{ lat: 21.4225, lon: 39.8262 }]
        }
      });
      expect(oneWp.statusCode).toBe(400);

      // endsAtMs before startsAtMs -> 400
      const start = Date.parse('2026-12-27T09:00:00Z');
      const badAct = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Bad Activity',
          name_ar: 'نشاط خاطئ',
          waypoints: [
            { lat: 21.4225, lon: 39.8262 },
            { lat: 21.4235, lon: 39.8275 }
          ],
          activityTimes: [
            {
              labelAr: 'تجمع',
              labelEn: 'Assembly',
              startsAtMs: start,
              endsAtMs: start - 60_000
            }
          ]
        }
      });
      expect(badAct.statusCode).toBe(400);

      // Valid draft with custom waypoints and 2 explicit activities
      const created = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/routes',
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Custom Hotel Path',
          name_ar: 'مسار فندق مخصص',
          waypoints: [
            { lat: 21.4211, lon: 39.8251, labelAr: 'نقطة 1', labelEn: 'Point 1' },
            { lat: 21.4222, lon: 39.8262, labelAr: 'نقطة 2', labelEn: 'Point 2' }
          ],
          activityTimes: [
            { labelAr: 'انطلاق', labelEn: 'Departure', startsAtMs: start, endsAtMs: start + 1_800_000 },
            { labelAr: 'وصول', labelEn: 'Arrival', startsAtMs: start + 3_600_000 }
          ]
        }
      });
      expect(created.statusCode).toBe(200);
      const route = created.json().route as { id: string; is_approved: number; version: number };
      expect(route.is_approved).toBe(0);

      // Empty name on PATCH -> 400
      const emptyNamePatch = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/routes/${route.id}`,
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: { name_en: '   ' }
      });
      expect(emptyNamePatch.statusCode).toBe(400);

      // Valid HOS PATCH edits waypoints & activityTimes and stays is_approved = 0
      const edited = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/routes/${route.id}`,
        headers: { cookie: hosMon, 'x-spw-csrf': '1' },
        payload: {
          name_en: 'Custom Hotel Path Updated',
          waypoints: [
            { lat: 21.4211, lon: 39.8251, labelAr: 'بداية', labelEn: 'Start' },
            { lat: 21.4211, lon: 39.8265, labelAr: 'وسط', labelEn: 'Mid' },
            { lat: 21.4225, lon: 39.8265, labelAr: 'نهاية', labelEn: 'End' }
          ],
          activityTimes: [
            { labelAr: 'موعد محدّث', labelEn: 'Updated Time', startsAtMs: start + 600_000 }
          ]
        }
      });
      expect(edited.statusCode).toBe(200);
      const editedRoute = edited.json().route as {
        is_approved: number;
        version: number;
        waypoints: unknown[];
        activityTimes: Array<{ labelEn: string }>;
      };
      expect(editedRoute.is_approved).toBe(0);
      expect(editedRoute.version).toBe(route.version + 1);
      expect(editedRoute.waypoints).toHaveLength(3);
      expect(editedRoute.activityTimes[0].labelEn).toBe('Updated Time');

      // ADM approves -> computes turnPoints
      const admApprove = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/routes/${route.id}/approve`,
        headers: { cookie: admCookie, 'x-spw-csrf': '1' }
      });
      expect(admApprove.statusCode).toBe(200);
      expect(admApprove.json().route.is_approved).toBe(1);
      expect(admApprove.json().route.turnPoints.length).toBeGreaterThanOrEqual(1);
    } finally {
      await inst.close();
    }
  });

  it('returns real assemblyPoint from journey assignment or group fallback and never fabricates anonymized room/camp/tent', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const assigned = inst.db
        .prepare(`
          SELECT wpa.watch_id, wpa.pilgrim_id, wpa.hotel_id, p.group_id
          FROM watch_pilgrim_assignments wpa
          JOIN pilgrims p ON p.id = wpa.pilgrim_id
          WHERE wpa.ended_at_sim_ms IS NULL
          LIMIT 1
        `)
        .get() as { watch_id: string; pilgrim_id: string; hotel_id: string; group_id: string };

      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${assigned.watch_id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: issue.json().code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      // Case 1: No pilgrim_journeys row -> falls back to pilgrim's group assembly_points row
      const meFallback = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(meFallback.statusCode).toBe(200);
      const fallbackBody = meFallback.json();
      expect(fallbackBody.assemblyPoint).toBeTruthy();
      expect(fallbackBody.assemblyPoint.groupId).toBe(assigned.group_id);
      expect(fallbackBody.pilgrimPlan.assemblyPoint).toEqual(fallbackBody.assemblyPoint);

      // Case 2: Active journey with explicit assigned_assembly_point_id = 'AP-G-2' -> returns AP-G-2
      const tpl = inst.db.prepare('SELECT id, ritual_package_id, pathway_type FROM journey_templates LIMIT 1').get() as {
        id: string;
        ritual_package_id: string;
        pathway_type: string;
      };
      const nowIso = new Date().toISOString();
      inst.db
        .prepare(`
          INSERT INTO pilgrim_journeys (
            id, pilgrim_id, watch_id, hotel_id, hotel_stay_id, group_id,
            template_id, pathway_type, ritual_package_id, assigned_assembly_point_id,
            status, started_at_sim_ms, created_at, updated_at
          ) VALUES ('J-AP-TEST', ?, ?, ?, NULL, ?, ?, ?, ?, 'AP-G-2', 'active', ?, ?, ?)
        `)
        .run(
          assigned.pilgrim_id,
          assigned.watch_id,
          assigned.hotel_id,
          assigned.group_id,
          tpl.id,
          tpl.pathway_type,
          tpl.ritual_package_id,
          inst.ctx.clockService.nowMs(),
          nowIso,
          nowIso
        );

      const meJourney = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(meJourney.statusCode).toBe(200);
      const journeyBody = meJourney.json();
      expect(journeyBody.assemblyPoint.id).toBe('AP-G-2');
      expect(journeyBody.pilgrimPlan.assemblyPoint.id).toBe('AP-G-2');

      // Case 3: Anonymized pilgrim -> room/camp/tent strictly null (never fabricated)
      inst.db
        .prepare('UPDATE pilgrims SET is_anonymized = 1, accommodation_room = NULL, accommodation_camp = NULL, accommodation_tent = NULL WHERE id = ?')
        .run(assigned.pilgrim_id);
      const meAnon = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/pilgrim/me',
        headers: { cookie: watchCookie }
      });
      expect(meAnon.statusCode).toBe(200);
      expect(meAnon.json().pilgrimPlan.room).toBeNull();
      expect(meAnon.json().pilgrimPlan.camp).toBeNull();
      expect(meAnon.json().pilgrimPlan.tent).toBeNull();
    } finally {
      await inst.close();
    }
  });

  it('allows watch-session uplink coexistence when HIS flushes the watch own events, while keeping bare HIS 403', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const hisMon = await loginAs(inst.app, 'his_mon');
      const hMonAssigned = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-MON' AND pool_status = 'assigned' AND device_has_pilgrim_data = 1 LIMIT 1")
        .get() as { id: string };

      const payload = {
        watchId: hMonAssigned.id,
        clientEventId: 'handover-flush-1',
        seq: 1,
        stateEpoch: 1,
        simTimestampMs: inst.ctx.clockService.nowMs(),
        recordedAtMs: Date.now() - 10_000,
        lat: 21.4225,
        lon: 39.8262,
        batteryPct: 80,
        connectionStatus: 'connected',
        routeStatus: 'no_route',
        eventType: 'location'
      };

      // Bare HIS without watch session -> strictly 403
      const bareHis = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: hisMon, 'x-spw-csrf': '1' },
        payload
      });
      expect(bareHis.statusCode).toBe(403);

      // Issue watch session for this watch
      const issue = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${hMonAssigned.id}/access-code`,
        headers: { cookie: opsCookie, 'x-spw-csrf': '1' }
      });
      const sess = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/pilgrim/session',
        payload: { code: issue.json().code }
      });
      const watchCookie = String(sess.headers['set-cookie']).split(';')[0];

      // HIS + matching watch session -> allowed for that watch's own uplink
      const combined = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: `${hisMon}; ${watchCookie}`, 'x-spw-csrf': '1' },
        payload
      });
      expect(combined.statusCode).toBe(200);
      expect(combined.json().accepted).toBe(true);

      // HIS + watch session attempting another watchId -> strictly 403
      const mismatch = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/telemetry/uplink',
        headers: { cookie: `${hisMon}; ${watchCookie}`, 'x-spw-csrf': '1' },
        payload: { ...payload, watchId: 'W-OTHER-WATCH', clientEventId: 'handover-flush-2' }
      });
      expect(mismatch.statusCode).toBe(403);
    } finally {
      await inst.close();
    }
  });
});
