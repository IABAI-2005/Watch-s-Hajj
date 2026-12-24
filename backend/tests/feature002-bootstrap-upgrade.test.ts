import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applySchema, openDatabase } from '../src/db/client.ts';
import { bootstrapDatabase } from '../src/db/bootstrap.ts';
import { FEATURE002_BOOTSTRAP_MARKER_KEY, FEATURE002_BOOTSTRAP_VERSION } from '../src/db/seed-v2.ts';

function createLegacyFeature001Db() {
  const db = openDatabase(':memory:');
  applySchema(db, 'src/db/schema.sql');

  const now = '2026-01-01T00:00:00.000Z';
  db.prepare(`
    INSERT INTO hotels (id, name_en, name_ar, code, tier1_routing_mode, created_at, updated_at)
    VALUES ('H-LEG-1', 'Legacy Hotel', 'فندق قديم', 'LEG1', 'supervisor_only', ?, ?)
  `).run(now, now);

  db.prepare(`
    INSERT INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at)
    VALUES ('U-ADM', 'admin', 'Legacy Admin', 'hash', 'system_admin', NULL, 'en', 1, ?)
  `).run(now);

  for (const [g, r] of [
    ['G-1', 'R-HARAM-01'],
    ['G-2', 'R-MINA-01'],
    ['G-3', 'R-ARAFAT-01'],
    ['G-4', 'R-MUZD-01']
  ]) {
    db.prepare('INSERT INTO pilgrim_groups (id, name_en, name_ar, created_at) VALUES (?, ?, ?, ?)').run(g, g, g, now);
    db.prepare(`
      INSERT INTO waypoint_routes (id, group_id, name_en, name_ar, version, waypoints_json, published_at_sim_ms, is_approved, created_at)
      VALUES (?, ?, ?, ?, 1, '[]', 1000, 1, ?)
    `).run(r, g, r, r, now);
    db.prepare('INSERT INTO assembly_points (id, group_id, name_en, name_ar, lat, lon) VALUES (?, ?, ?, ?, 21.4, 39.8)')
      .run(`AP-${g}`, g, 'AP', 'نقطة');
  }

  db.prepare(`
    INSERT INTO watches (id, pool_status, current_hotel_id, battery_pct, connection_status, duty_cycle_mode)
    VALUES ('W-LEG-1', 'available', 'H-LEG-1', 88, 'connected', 'normal')
  `).run();

  db.prepare(`
    INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
    VALUES ('sos_escalation_minutes', '5', 'U-ADM', ?)
  `).run(now);

  return db;
}

describe('Feature 002 Database Bootstrap & Upgrade (Slice 1)', () => {
  it('upgrades an existing Feature 001 DB with users already present without altering Feature 001 records', () => {
    const db = createLegacyFeature001Db();
    const encKey = crypto.randomBytes(32);
    try {
      applySchema(db);

      const res = bootstrapDatabase(db, encKey);
      expect(res).toEqual({ mode: 'v2_upgraded', markerVersion: FEATURE002_BOOTSTRAP_VERSION });

      // Feature 002 content & settings inserted
      const pkg = db
        .prepare('SELECT id, approval_status, reviewer_authority, approved_at FROM ritual_content_packages WHERE id = ?')
        .get('PKG-HAJJ-UMRAH-V1-DRAFT') as { id: string; approval_status: string; reviewer_authority: string | null; approved_at: string | null };
      expect(pkg.approval_status).toBe('draft_synthetic');
      expect(pkg.reviewer_authority).toBeNull();
      expect(pkg.approved_at).toBeNull();

      const tplCount = (db.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c;
      expect(tplCount).toBe(4);

      const marker = db
        .prepare('SELECT value FROM system_settings WHERE key = ?')
        .get(FEATURE002_BOOTSTRAP_MARKER_KEY) as { value: string };
      expect(marker.value).toBe(FEATURE002_BOOTSTRAP_VERSION);

      const v2Settings = db
        .prepare("SELECT key, value FROM system_settings WHERE key IN ('ritual_correction_window_seconds', 'guide_referral_escalation_minutes')")
        .all() as Array<{ key: string; value: string }>;
      expect(new Map(v2Settings.map((s) => [s.key, s.value]))).toEqual(
        new Map([
          ['ritual_correction_window_seconds', '120'],
          ['guide_referral_escalation_minutes', '10']
        ])
      );

      // Feature 001 records unchanged
      expect((db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBe(1);
      const hotel = db.prepare('SELECT name_en, cap_journey_operations FROM hotels WHERE id = ?').get('H-LEG-1') as { name_en: string; cap_journey_operations: number };
      expect(hotel).toEqual({ name_en: 'Legacy Hotel', cap_journey_operations: 0 });
      const watch = db.prepare('SELECT battery_pct, pool_status FROM watches WHERE id = ?').get('W-LEG-1') as { battery_pct: number; pool_status: string };
      expect(watch).toEqual({ battery_pct: 88, pool_status: 'available' });
      const f1Setting = db.prepare("SELECT value FROM system_settings WHERE key = 'sos_escalation_minutes'").get() as { value: string };
      expect(f1Setting.value).toBe('5');
    } finally {
      db.close();
    }
  });

  it('keeps fresh empty-database seeding intact and marks repeat calls as already_bootstrapped', () => {
    const db = openDatabase(':memory:');
    const encKey = crypto.randomBytes(32);
    try {
      applySchema(db);
      const first = bootstrapDatabase(db, encKey);
      expect(first).toEqual({ mode: 'fresh_full_seed', markerVersion: FEATURE002_BOOTSTRAP_VERSION });
      expect((db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c).toBe(11);
      expect((db.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c).toBe(4);

      const second = bootstrapDatabase(db, encKey);
      expect(second).toEqual({ mode: 'already_bootstrapped', markerVersion: FEATURE002_BOOTSTRAP_VERSION });
    } finally {
      db.close();
    }
  });
});

describe('Feature 002 Database Bootstrap & Upgrade — Safety & Edge Cases (Slice 2)', () => {
  it('preserves pre-existing customized V2 settings while inserting missing defaults', () => {
    const db = createLegacyFeature001Db();
    const encKey = crypto.randomBytes(32);
    try {
      applySchema(db);
      db.prepare(`
        INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
        VALUES ('ritual_correction_window_seconds', '90', 'U-ADM', '2026-06-01T00:00:00.000Z')
      `).run();

      const res = bootstrapDatabase(db, encKey);
      expect(res.mode).toBe('v2_upgraded');

      const win = db.prepare("SELECT value FROM system_settings WHERE key = 'ritual_correction_window_seconds'").get() as { value: string };
      const esc = db.prepare("SELECT value FROM system_settings WHERE key = 'guide_referral_escalation_minutes'").get() as { value: string };
      expect(win.value).toBe('90');
      expect(esc.value).toBe('10');
    } finally {
      db.close();
    }
  });

  it('never resurrects intentionally deleted templates or packages on repeated startups (marker governs completion)', () => {
    const db = createLegacyFeature001Db();
    const encKey = crypto.randomBytes(32);
    try {
      applySchema(db);
      expect(bootstrapDatabase(db, encKey).mode).toBe('v2_upgraded');

      // Delete a single template
      db.prepare("DELETE FROM journey_templates WHERE id = 'JT-IFRAD-01'").run();
      expect(bootstrapDatabase(db, encKey).mode).toBe('already_bootstrapped');
      expect((db.prepare("SELECT COUNT(*) AS c FROM journey_templates WHERE id = 'JT-IFRAD-01'").get() as { c: number }).c).toBe(0);
      expect((db.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c).toBe(3);

      // Even deleting ALL templates & packages must NOT re-trigger bootstrap when marker is present
      db.prepare('DELETE FROM journey_templates').run();
      db.prepare('DELETE FROM ritual_content_packages').run();
      expect(bootstrapDatabase(db, encKey).mode).toBe('already_bootstrapped');
      expect((db.prepare('SELECT COUNT(*) AS c FROM ritual_content_packages').get() as { c: number }).c).toBe(0);
      expect((db.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c).toBe(0);
    } finally {
      db.close();
    }
  });

  it('upgrades a custom legacy DB without demo U-ADM or demo route/AP IDs safely', () => {
    const db = openDatabase(':memory:');
    const encKey = crypto.randomBytes(32);
    try {
      applySchema(db, 'src/db/schema.sql');
      db.prepare(`
        INSERT INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at)
        VALUES ('U-CUSTOM-ADM', 'custom_admin', 'Custom Admin', 'hash', 'system_admin', NULL, 'en', 1, '2026-01-01T00:00:00.000Z')
      `).run();

      applySchema(db);
      const res = bootstrapDatabase(db, encKey);
      expect(res.mode).toBe('v2_upgraded');

      const pkg = db
        .prepare('SELECT created_by_user_id, approval_status FROM ritual_content_packages WHERE id = ?')
        .get('PKG-HAJJ-UMRAH-V1-DRAFT') as { created_by_user_id: string; approval_status: string };
      expect(pkg).toEqual({ created_by_user_id: 'U-CUSTOM-ADM', approval_status: 'draft_synthetic' });

      const tpls = db
        .prepare('SELECT created_by_user_id, default_route_id, default_assembly_point_id FROM journey_templates')
        .all() as Array<{ created_by_user_id: string; default_route_id: string | null; default_assembly_point_id: string | null }>;
      expect(tpls.length).toBe(4);
      for (const tpl of tpls) {
        expect(tpl.created_by_user_id).toBe('U-CUSTOM-ADM');
        expect(tpl.default_route_id).toBeNull();
        expect(tpl.default_assembly_point_id).toBeNull();
      }
    } finally {
      db.close();
    }
  });

  it('rolls back all V2 inserts and marker when no admin/operator user exists or when a mid-bootstrap error occurs', () => {
    const encKey = crypto.randomBytes(32);

    // Case A: Only non-admin hotel user exists
    const dbNoAdmin = openDatabase(':memory:');
    try {
      applySchema(dbNoAdmin, 'src/db/schema.sql');
      dbNoAdmin.prepare(`
        INSERT INTO hotels (id, name_en, name_ar, code, tier1_routing_mode, created_at, updated_at)
        VALUES ('H-1', 'H', 'ف', 'H1', 'supervisor_only', '2026-01-01', '2026-01-01')
      `).run();
      dbNoAdmin.prepare(`
        INSERT INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at)
        VALUES ('U-HIS-ONLY', 'his', 'HIS', 'hash', 'hotel_inventory_staff', 'H-1', 'en', 1, '2026-01-01')
      `).run();
      applySchema(dbNoAdmin);

      expect(() => bootstrapDatabase(dbNoAdmin, encKey)).toThrow(/admin or operator/i);
      expect((dbNoAdmin.prepare('SELECT COUNT(*) AS c FROM ritual_content_packages').get() as { c: number }).c).toBe(0);
      expect((dbNoAdmin.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c).toBe(0);
      expect(dbNoAdmin.prepare('SELECT value FROM system_settings WHERE key = ?').get(FEATURE002_BOOTSTRAP_MARKER_KEY)).toBeUndefined();
    } finally {
      dbNoAdmin.close();
    }

    // Case B: Mid-bootstrap fault trigger on journey_templates rolls back package, settings, and marker
    const dbFault = createLegacyFeature001Db();
    try {
      applySchema(dbFault);
      dbFault.exec(`
        CREATE TRIGGER trg_fault_jt_insert
        BEFORE INSERT ON journey_templates
        WHEN NEW.id = 'JT-QIRAN-01'
        BEGIN
          SELECT RAISE(ABORT, 'simulated mid-bootstrap failure');
        END;
      `);

      expect(() => bootstrapDatabase(dbFault, encKey)).toThrow(/simulated mid-bootstrap failure/);
      expect((dbFault.prepare('SELECT COUNT(*) AS c FROM ritual_content_packages').get() as { c: number }).c).toBe(0);
      expect((dbFault.prepare('SELECT COUNT(*) AS c FROM journey_templates').get() as { c: number }).c).toBe(0);
      expect(
        (dbFault.prepare("SELECT COUNT(*) AS c FROM system_settings WHERE key IN ('ritual_correction_window_seconds', 'guide_referral_escalation_minutes')").get() as { c: number }).c
      ).toBe(0);
      expect(dbFault.prepare('SELECT value FROM system_settings WHERE key = ?').get(FEATURE002_BOOTSTRAP_MARKER_KEY)).toBeUndefined();
    } finally {
      dbFault.close();
    }
  });
});
