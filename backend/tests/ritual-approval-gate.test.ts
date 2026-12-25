import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { applySchema } from '../src/db/client.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { seedDatabaseV2 } from '../src/db/seed-v2.ts';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Feature 002 US1 — Ritual Approval Gate, Templates RBAC & Additive Schema (T016, SC-004)', () => {
  it('enforces draft_synthetic block (409 CONFLICT_APPROVAL_GATE), template RBAC, cap_journey_operations=0 default, and idempotent migration', async () => {
    const inst = await createTestApp();
    try {
      // 1. Verify idempotent re-application of schema + seed
      expect(() => applySchema(inst.db)).not.toThrow();
      expect(() => seedDatabase(inst.db, inst.ctx.config.fieldEncKey)).not.toThrow();

      // 2. Verify system_settings seeded defaults (Q1, Q2)
      const settingsRows = inst.db
        .prepare(
          "SELECT key, value FROM system_settings WHERE key IN ('ritual_correction_window_seconds', 'guide_referral_escalation_minutes')"
        )
        .all() as Array<{ key: string; value: string }>;
      const settingsMap = new Map(settingsRows.map((r) => [r.key, r.value]));
      expect(settingsMap.get('ritual_correction_window_seconds')).toBe('120');
      expect(settingsMap.get('guide_referral_escalation_minutes')).toBe('10');

      // 3. Verify all existing Feature 001 hotels default cap_journey_operations = 0 (D-043),
      //    except Step 8's explicit flag on H-MON (Al-Safwa), which is 1.
      const hotels = inst.db
        .prepare('SELECT id, cap_journey_operations FROM hotels')
        .all() as Array<{ id: string; cap_journey_operations: number }>;
      expect(hotels.length).toBeGreaterThanOrEqual(3);
      for (const h of hotels) {
        if (h.id === 'H-MON') expect(h.cap_journey_operations).toBe(1);
        else expect(h.cap_journey_operations).toBe(0);
      }

      // Login as all 6 roles
      const cookies = {
        ops: await loginAs(inst.app, 'ops'),
        adm: await loginAs(inst.app, 'admin'),
        mv: await loginAs(inst.app, 'viewer'),
        gs: await loginAs(inst.app, 'supervisor1'),
        his: await loginAs(inst.app, 'his_sos'),
        hos: await loginAs(inst.app, 'hos_sos')
      };

      // Even if a hotel enables cap_journey_operations = 1, HIS MUST NEVER receive it (D-043)
      inst.db.prepare("UPDATE hotels SET cap_journey_operations = 1 WHERE id = 'H-SOS'").run();
      const hisMe = await inst.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: cookies.his } });
      expect(hisMe.statusCode).toBe(200);
      expect(hisMe.json().user.hotelCapabilities.cap_journey_operations).toBe(false);
      const hosMe = await inst.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: cookies.hos } });
      expect(hosMe.statusCode).toBe(200);
      expect(hosMe.json().user.hotelCapabilities.cap_journey_operations).toBe(true);

      // 4. GET /ritual-packages restricted to ADM & OPS only
      for (const [role, cookie] of Object.entries(cookies) as Array<[keyof typeof cookies, string]>) {
        const res = await inst.app.inject({ method: 'GET', url: '/api/v1/ritual-packages', headers: { cookie } });
        if (role === 'adm' || role === 'ops') {
          expect(res.statusCode).toBe(200);
        } else {
          expect(res.statusCode).toBe(403);
        }
      }

      // 5. Attempt to promote seeded synthetic_only draft package -> 409 CONFLICT_APPROVAL_GATE + audit log
      const promoteSynthetic = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages/PKG-HAJJ-UMRAH-V1-DRAFT/approve',
        headers: { cookie: cookies.adm },
        payload: {
          reviewer_authority: 'Unauthorized Test Authority',
          approved_at: '2026-12-23T00:00:00Z',
          provenance: { source: 'test' }
        }
      });
      expect(promoteSynthetic.statusCode).toBe(409);
      expect(promoteSynthetic.json().error.code).toBe('CONFLICT_APPROVAL_GATE');

      // 6. Creating a new package forces approval_status = 'draft_synthetic' even if caller tries to sneak scholarly_approved
      const createRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: cookies.ops },
        payload: {
          package_key: 'custom-test-pkg',
          content_version: '0.1.0-draft',
          approval_status: 'scholarly_approved',
          provenance: { source: 'draft_review_candidate' },
          rules: {}
        }
      });
      expect(createRes.statusCode).toBe(201);
      const createdPkg = createRes.json().package;
      expect(createdPkg.approval_status).toBe('draft_synthetic');

      // 7. Promoting without complete scholarly metadata -> 409 CONFLICT_APPROVAL_GATE
      const promoteMissing = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
        headers: { cookie: cookies.ops },
        payload: { reviewer_authority: '  ', approved_at: '' }
      });
      expect(promoteMissing.statusCode).toBe(409);
      expect(promoteMissing.json().error.code).toBe('CONFLICT_APPROVAL_GATE');

      // 8. Journey templates read: ADM, OPS, HIS allowed; HOS, GS, MV denied; draft_synthetic visibly exposed
      for (const [role, cookie] of Object.entries(cookies) as Array<[keyof typeof cookies, string]>) {
        const res = await inst.app.inject({ method: 'GET', url: '/api/v1/journey-templates', headers: { cookie } });
        if (role === 'adm' || role === 'ops' || role === 'his') {
          expect(res.statusCode).toBe(200);
          const templates = res.json().templates;
          expect(templates.length).toBeGreaterThanOrEqual(4);
          expect(templates.every((t: { approval_status: string }) => t.approval_status === 'draft_synthetic')).toBe(true);
        } else {
          expect(res.statusCode).toBe(403);
        }
      }

      // 9. Journey template writes: ADM & OPS only; HIS/HOS/GS/MV denied
      const hisWrite = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-templates',
        headers: { cookie: cookies.his },
        payload: {
          name_en: 'Forbidden Template',
          name_ar: 'قالب مرفوض',
          pathway_type: 'umrah',
          ritual_package_id: 'PKG-HAJJ-UMRAH-V1-DRAFT'
        }
      });
      expect(hisWrite.statusCode).toBe(403);

      const opsWrite = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-templates',
        headers: { cookie: cookies.ops },
        payload: {
          name_en: 'OPS Umrah Template',
          name_ar: 'قالب عمرة للعمليات',
          pathway_type: 'umrah',
          ritual_package_id: 'PKG-HAJJ-UMRAH-V1-DRAFT'
        }
      });
      expect(opsWrite.statusCode).toBe(201);
      const newTemplateId = opsWrite.json().template.id;

      const patchTemplate = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journey-templates/${newTemplateId}`,
        headers: { cookie: cookies.adm },
        payload: { name_en: 'OPS Umrah Template Updated', is_active: false }
      });
      expect(patchTemplate.statusCode).toBe(200);
      expect(patchTemplate.json().template.is_active).toBe(0);

      // 10. Verify immutable audit log recorded blocked promotions and RBAC denials
      const conflictLogs = inst.db
        .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'ritual_package_approve' AND outcome = 'conflict'")
        .get() as { c: number };
      expect(conflictLogs.c).toBe(2);

      const hisDeniedLogs = inst.db
        .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'journey_template_create' AND outcome = 'denied'")
        .get() as { c: number };
      expect(hisDeniedLogs.c).toBe(1);

      // 11. H2 — Strict API input validation, ISO-8601 UTC approved_at, synthetic_only in submitted provenance, duplicate & FK errors
      const badIsoApprove = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
        headers: { cookie: cookies.adm },
        payload: {
          reviewer_authority: 'Test Scholarly Council',
          approved_at: 'not-a-valid-iso-date',
          provenance: { source: 'signed_review' }
        }
      });
      expect(badIsoApprove.statusCode).toBe(409);
      expect(badIsoApprove.json().error.code).toBe('CONFLICT_APPROVAL_GATE');

      const submittedSyntheticApprove = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
        headers: { cookie: cookies.adm },
        payload: {
          reviewer_authority: 'Test Scholarly Council',
          approved_at: '2026-12-23T10:00:00Z',
          provenance: { source: 'test', synthetic_only: true }
        }
      });
      expect(submittedSyntheticApprove.statusCode).toBe(409);
      expect(submittedSyntheticApprove.json().error.code).toBe('CONFLICT_APPROVAL_GATE');

      const nonStringPkgKey = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: cookies.ops },
        payload: { package_key: 123, content_version: '1.0.0' }
      });
      expect(nonStringPkgKey.statusCode).toBe(400);
      expect(nonStringPkgKey.json().error.code).toBe('VALIDATION_ERROR');

      const emptyProvPkg = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: cookies.ops },
        payload: { package_key: 'empty-prov', content_version: '1.0.0', provenance: '   ' }
      });
      expect(emptyProvPkg.statusCode).toBe(400);
      expect(emptyProvPkg.json().error.code).toBe('VALIDATION_ERROR');

      const dupPkg = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: cookies.ops },
        payload: { package_key: 'custom-test-pkg', content_version: '0.1.0-draft' }
      });
      expect(dupPkg.statusCode).toBe(409);

      const badRouteTemplate = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-templates',
        headers: { cookie: cookies.ops },
        payload: {
          name_en: 'Bad Route',
          name_ar: 'مسار غير موجود',
          pathway_type: 'umrah',
          ritual_package_id: 'PKG-HAJJ-UMRAH-V1-DRAFT',
          default_route_id: 'NO-SUCH-ROUTE'
        }
      });
      expect(badRouteTemplate.statusCode).toBe(404);

      const badApTemplate = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-templates',
        headers: { cookie: cookies.ops },
        payload: {
          name_en: 'Bad AP',
          name_ar: 'نقطة تجمع غير موجودة',
          pathway_type: 'umrah',
          ritual_package_id: 'PKG-HAJJ-UMRAH-V1-DRAFT',
          default_assembly_point_id: 'NO-SUCH-AP'
        }
      });
      expect(badApTemplate.statusCode).toBe(404);

      const whitespacePatch = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journey-templates/${newTemplateId}`,
        headers: { cookie: cookies.adm },
        payload: { name_en: '   ' }
      });
      expect(whitespacePatch.statusCode).toBe(400);
      expect(whitespacePatch.json().error.code).toBe('VALIDATION_ERROR');

      const badPatchRoute = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journey-templates/${newTemplateId}`,
        headers: { cookie: cookies.adm },
        payload: { default_route_id: 'NO-SUCH-ROUTE' }
      });
      expect(badPatchRoute.statusCode).toBe(404);

      // 12. M2 — Full 403 RBAC matrix across ALL unauthorized roles on POST/PATCH endpoints
      const unauthorizedRoles: Array<keyof typeof cookies> = ['his', 'hos', 'gs', 'mv'];
      for (const roleKey of unauthorizedRoles) {
        const cookie = cookies[roleKey];
        expect(
          (await inst.app.inject({
            method: 'POST',
            url: '/api/v1/ritual-packages',
            headers: { cookie },
            payload: { package_key: 'x', content_version: '1' }
          })).statusCode
        ).toBe(403);
        expect(
          (await inst.app.inject({
            method: 'POST',
            url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
            headers: { cookie },
            payload: { reviewer_authority: 'x', approved_at: '2026-12-23T10:00:00Z', provenance: { s: 1 } }
          })).statusCode
        ).toBe(403);
        expect(
          (await inst.app.inject({
            method: 'POST',
            url: '/api/v1/journey-templates',
            headers: { cookie },
            payload: {
              name_en: 'x',
              name_ar: 'س',
              pathway_type: 'umrah',
              ritual_package_id: 'PKG-HAJJ-UMRAH-V1-DRAFT'
            }
          })).statusCode
        ).toBe(403);
        expect(
          (await inst.app.inject({
            method: 'PATCH',
            url: `/api/v1/journey-templates/${newTemplateId}`,
            headers: { cookie },
            payload: { name_en: 'changed' }
          })).statusCode
        ).toBe(403);
      }

      // 13. M2 & L2 — Upgrade pure Feature 001 DB (schema.sql ONLY) -> applySchema() twice + direct SQL CHECK constraints
      // 12b. C1 — Strict ISO-8601 UTC calendar & time validation (all rejections keep 409 CONFLICT_APPROVAL_GATE)
      const invalidTimestamps = [
        '2026-02-29T12:00:00Z', // Invalid leap day (2026 is not a leap year)
        '2026-02-30T00:00:00Z', // Impossible calendar date
        '2026-13-01T00:00:00Z', // Invalid month 13
        '2026-00-10T00:00:00Z', // Invalid month 00
        '2026-04-31T00:00:00Z', // Invalid day for April
        '2026-01-00T00:00:00Z', // Invalid day 00
        '2026-06-15T24:00:00Z', // Invalid hour 24
        '2026-06-15T12:60:00Z', // Invalid minute 60
        '2026-06-15T12:00:60Z', // Invalid second 60
        '2026-12-23T10:00:00+03:00', // Non-UTC offset
        '2026-12-23T10:00:00' // Missing UTC Z suffix
      ];
      for (const badTs of invalidTimestamps) {
        const res = await inst.app.inject({
          method: 'POST',
          url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
          headers: { cookie: cookies.adm },
          payload: {
            reviewer_authority: 'Test Scholarly Council',
            approved_at: badTs,
            provenance: { source: 'signed_review' }
          }
        });
        expect(res.statusCode, `Expected 409 for invalid approved_at=${badTs}`).toBe(409);
        expect(res.json().error.code).toBe('CONFLICT_APPROVAL_GATE');
      }

      // Valid leap day (2024-02-29) accepted on non-synthetic package
      const leapOk = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/ritual-packages/${createdPkg.id}/approve`,
        headers: { cookie: cookies.adm },
        payload: {
          reviewer_authority: 'Test Scholarly Council',
          approved_at: '2024-02-29T12:00:00Z',
          provenance: { source: 'signed_review_fixture' }
        }
      });
      expect(leapOk.statusCode).toBe(200);
      expect(leapOk.json().package.approval_status).toBe('scholarly_approved');

      // Valid UTC timestamp with milliseconds accepted on a second non-synthetic package
      const secondPkgRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: cookies.ops },
        payload: {
          package_key: 'custom-test-pkg-2',
          content_version: '0.2.0-draft',
          provenance: { source: 'draft_review_candidate' },
          rules: {}
        }
      });
      expect(secondPkgRes.statusCode).toBe(201);
      const validMsOk = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/ritual-packages/${secondPkgRes.json().package.id}/approve`,
        headers: { cookie: cookies.adm },
        payload: {
          reviewer_authority: 'Test Scholarly Council',
          approved_at: '2026-12-23T10:00:00.123Z',
          provenance: { source: 'signed_review_fixture_ms' }
        }
      });
      expect(validMsOk.statusCode).toBe(200);
      expect(validMsOk.json().package.approval_status).toBe('scholarly_approved');

      // 13. M2 & L2 — Upgrade pure Feature 001 DB (schema.sql ONLY) -> applySchema() twice + direct SQL CHECK constraints
      const legacyDb = new DatabaseSync(':memory:');
      try {
        applySchema(legacyDb, 'src/db/schema.sql');
        legacyDb
          .prepare("INSERT INTO hotels (id, name_en, name_ar, code, tier1_routing_mode, created_at, updated_at) VALUES ('H-LEG','Legacy','قديم','LEG-1','supervisor_only','2026-01-01','2026-01-01')")
          .run();
        legacyDb
          .prepare("INSERT INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at) VALUES ('U-ADM','admin','Admin','x','system_admin',NULL,'en',1,'2026-01-01')")
          .run();
        for (const [g, r] of [['G-1','R-HARAM-01'],['G-2','R-MINA-01'],['G-3','R-ARAFAT-01'],['G-4','R-MUZD-01']]) {
          legacyDb.prepare("INSERT INTO pilgrim_groups (id, name_en, name_ar, created_at) VALUES (?,?,?,'2026-01-01')").run(g, g, g);
          legacyDb.prepare("INSERT INTO waypoint_routes (id, group_id, name_en, name_ar, version, waypoints_json, published_at_sim_ms, is_approved, created_at) VALUES (?,?,?,?,1,'[]',1,1,'2026-01-01')").run(r, g, r, r);
          legacyDb.prepare("INSERT INTO assembly_points (id, group_id, name_en, name_ar, lat, lon) VALUES (?,?,?,?,21.4,39.8)").run(`AP-${g}`, g, 'AP', 'AP');
        }
        applySchema(legacyDb);
        applySchema(legacyDb);
        seedDatabaseV2(legacyDb);
        seedDatabaseV2(legacyDb);

        const legHotel = legacyDb
          .prepare("SELECT cap_journey_operations FROM hotels WHERE id = 'H-LEG'")
          .get() as { cap_journey_operations: number };
        expect(legHotel.cap_journey_operations).toBe(0);

        // Direct SQL CHECK: scholarly_approved without reviewer_authority must throw
        expect(() =>
          legacyDb
            .prepare("INSERT INTO ritual_content_packages (id, package_key, content_version, approval_status, reviewer_authority, approved_at, provenance_json, rules_json, assistant_intents_json, audio_manifest_json, created_by_user_id, created_at) VALUES ('P-CHK-1','k1','1','scholarly_approved',NULL,NULL,'{\"a\":1}','{}','[]','[]','U-ADM','2026-01-01')")
            .run()
        ).toThrow();

        // Direct SQL CHECK (L2): whitespace-only provenance_json must throw
        expect(() =>
          legacyDb
            .prepare("INSERT INTO ritual_content_packages (id, package_key, content_version, approval_status, reviewer_authority, approved_at, provenance_json, rules_json, assistant_intents_json, audio_manifest_json, created_by_user_id, created_at) VALUES ('P-CHK-2','k2','1','draft_synthetic',NULL,NULL,'   ','{}','[]','[]','U-ADM','2026-01-01')")
            .run()
        ).toThrow();
      } finally {
        legacyDb.close();
      }
    } finally {
      await inst.close();
      inst.db.close();
    }
  });
});
