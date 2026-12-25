/**
 * Feature 002 — Safe, Versioned, Transactional Additive Demo Seeder.
 * - Seeds `system_settings` keys (`ritual_correction_window_seconds=120`, `guide_referral_escalation_minutes=10`)
 *   preserving any pre-existing customized values.
 * - Seeds `PKG-HAJJ-UMRAH-V1-DRAFT` strictly as `draft_synthetic` (`synthetic_only: true`).
 * - Seeds 4 default `journey_templates` referencing that draft package, resolving optional
 *   demo route/assembly-point FKs safely to NULL if absent in a custom legacy DB.
 * - Uses `ON CONFLICT DO NOTHING` (NOT `INSERT OR IGNORE`) so foreign-key/CHECK failures
 *   throw and roll back the enclosing transaction instead of failing silently.
 * - Records `feature002_bootstrap_version = '2.0.0'` only as the final step after all inserts succeed.
 * - Fresh seed (seed.ts) enables `cap_journey_operations = 1` on exactly one demo hotel (H-MON);
 *   legacy Feature 001 upgrades keep every existing hotel at the column default 0 (D-043).
 */

import {
  DRAFT_ASSISTANT_INTENTS,
  DRAFT_AUDIO_MANIFEST,
  DRAFT_HAJJ_UMRAH_PACKAGE
} from '@spw/watch-core';
import type { SqliteDb } from './client.ts';

export const FEATURE002_BOOTSTRAP_MARKER_KEY = 'feature002_bootstrap_version';
export const FEATURE002_BOOTSTRAP_VERSION = '2.0.0';

function resolveCreatedByUserId(db: SqliteDb): string {
  const defaultAdmin = db
    .prepare("SELECT id FROM users WHERE id = 'U-ADM' LIMIT 1")
    .get() as { id: string } | undefined;
  if (defaultAdmin) return defaultAdmin.id;

  const activeAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'system_admin' AND is_active = 1 ORDER BY id ASC LIMIT 1")
    .get() as { id: string } | undefined;
  if (activeAdmin) return activeAdmin.id;

  const fallbackPrivileged = db
    .prepare("SELECT id FROM users WHERE role IN ('system_admin', 'operations_room_operator') ORDER BY id ASC LIMIT 1")
    .get() as { id: string } | undefined;
  if (fallbackPrivileged) return fallbackPrivileged.id;

  throw new Error('Feature 002 bootstrap requires an existing admin or operator user');
}

function resolveOptionalRouteId(db: SqliteDb, routeId: string): string | null {
  const row = db
    .prepare('SELECT id FROM waypoint_routes WHERE id = ? LIMIT 1')
    .get(routeId) as { id: string } | undefined;
  return row ? row.id : null;
}

function resolveOptionalAssemblyPointId(db: SqliteDb, apId: string): string | null {
  const row = db
    .prepare('SELECT id FROM assembly_points WHERE id = ? LIMIT 1')
    .get(apId) as { id: string } | undefined;
  return row ? row.id : null;
}

export function seedDatabaseV2(db: SqliteDb): void {
  const nowIso = new Date().toISOString();
  const createdByUserId = resolveCreatedByUserId(db);

  // 1. Additive Feature 002 configurable defaults (Q1, Q2) — preserve customized values
  const insertSetting = db.prepare(`
    INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
    VALUES (?, ?, NULL, ?)
    ON CONFLICT(key) DO NOTHING
  `);
  insertSetting.run('ritual_correction_window_seconds', '120', nowIso);
  insertSetting.run('guide_referral_escalation_minutes', '10', nowIso);

  // 2. Ensure default draft_synthetic ritual content package exists (Gate 1 NOT approved)
  db.prepare(`
    INSERT INTO ritual_content_packages (
      id, package_key, content_version, approval_status, reviewer_authority, approved_at,
      provenance_json, rules_json, assistant_intents_json, audio_manifest_json,
      created_by_user_id, created_at
    ) VALUES (?, ?, ?, 'draft_synthetic', NULL, NULL, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `).run(
    DRAFT_HAJJ_UMRAH_PACKAGE.id,
    DRAFT_HAJJ_UMRAH_PACKAGE.packageKey,
    DRAFT_HAJJ_UMRAH_PACKAGE.contentVersion,
    DRAFT_HAJJ_UMRAH_PACKAGE.provenance,
    JSON.stringify(DRAFT_HAJJ_UMRAH_PACKAGE.pathways),
    JSON.stringify(DRAFT_ASSISTANT_INTENTS),
    JSON.stringify(DRAFT_AUDIO_MANIFEST),
    createdByUserId,
    nowIso
  );

  // 3. Seed 4 reusable journey templates (referencing draft_synthetic package visibly)
  const insertTemplate = db.prepare(`
    INSERT INTO journey_templates (
      id, name_en, name_ar, pathway_type, ritual_package_id,
      default_route_id, default_assembly_point_id, is_active,
      created_by_user_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT DO NOTHING
  `);

  const templates: Array<[string, string, string, string, string, string]> = [
    ['JT-UMRAH-01', 'Umrah Journey (Draft Synthetic)', 'رحلة العمرة (مسودة تجريبية)', 'umrah', 'R-HARAM-01', 'AP-G-1'],
    ['JT-TAMATTU-01', 'Hajj Tamattu (Draft Synthetic)', 'حج التمتع (مسودة تجريبية)', 'hajj_tamattu', 'R-MINA-01', 'AP-G-2'],
    ['JT-QIRAN-01', 'Hajj Qiran (Draft Synthetic)', 'حج القران (مسودة تجريبية)', 'hajj_qiran', 'R-ARAFAT-01', 'AP-G-3'],
    ['JT-IFRAD-01', 'Hajj Ifrad (Draft Synthetic)', 'حج الإفراد (مسودة تجريبية)', 'hajj_ifrad', 'R-MUZD-01', 'AP-G-4']
  ];

  for (const [id, nameEn, nameAr, pathwayType, defaultRouteId, defaultApId] of templates) {
    insertTemplate.run(
      id,
      nameEn,
      nameAr,
      pathwayType,
      DRAFT_HAJJ_UMRAH_PACKAGE.id,
      resolveOptionalRouteId(db, defaultRouteId),
      resolveOptionalAssemblyPointId(db, defaultApId),
      createdByUserId,
      nowIso,
      nowIso
    );
  }

  // 4. Record explicit versioned completion marker ONLY after all required inserts succeed
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
    VALUES (?, ?, NULL, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(FEATURE002_BOOTSTRAP_MARKER_KEY, FEATURE002_BOOTSTRAP_VERSION, nowIso);
}
