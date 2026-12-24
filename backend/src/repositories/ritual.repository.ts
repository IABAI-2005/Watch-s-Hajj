import type { SqliteDb } from '../db/client.ts';

export interface RitualPackageRow {
  id: string;
  package_key: string;
  content_version: string;
  approval_status: 'draft_synthetic' | 'scholarly_approved';
  reviewer_authority: string | null;
  approved_at: string | null;
  provenance_json: string;
  rules_json: string;
  assistant_intents_json: string;
  audio_manifest_json: string;
  created_by_user_id: string;
  created_at: string;
}

export interface JourneyTemplateRow {
  id: string;
  name_en: string;
  name_ar: string;
  pathway_type: 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
  ritual_package_id: string;
  default_route_id: string | null;
  default_assembly_point_id: string | null;
  is_active: number;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  approval_status?: 'draft_synthetic' | 'scholarly_approved';
  content_version?: string;
}

export class RitualRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  listPackages(): RitualPackageRow[] {
    return this.db
      .prepare('SELECT * FROM ritual_content_packages ORDER BY created_at DESC, id ASC')
      .all() as unknown as RitualPackageRow[];
  }

  findPackageById(id: string): RitualPackageRow | undefined {
    return this.db
      .prepare('SELECT * FROM ritual_content_packages WHERE id = ?')
      .get(id) as unknown as RitualPackageRow | undefined;
  }

  findPackageByKeyAndVersion(packageKey: string, contentVersion: string): RitualPackageRow | undefined {
    return this.db
      .prepare('SELECT * FROM ritual_content_packages WHERE package_key = ? AND content_version = ?')
      .get(packageKey, contentVersion) as unknown as RitualPackageRow | undefined;
  }

  routeExists(routeId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM waypoint_routes WHERE id = ?').get(routeId));
  }

  assemblyPointExists(assemblyPointId: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM assembly_points WHERE id = ?').get(assemblyPointId));
  }

  createPackage(input: {
    id: string;
    packageKey: string;
    contentVersion: string;
    provenanceJson: string;
    rulesJson: string;
    assistantIntentsJson: string;
    audioManifestJson: string;
    createdByUserId: string;
    createdAt: string;
  }): RitualPackageRow {
    // Always insert new packages strictly as draft_synthetic (D-044, FR-008)
    this.db
      .prepare(`
        INSERT INTO ritual_content_packages (
          id, package_key, content_version, approval_status, reviewer_authority, approved_at,
          provenance_json, rules_json, assistant_intents_json, audio_manifest_json,
          created_by_user_id, created_at
        ) VALUES (?, ?, ?, 'draft_synthetic', NULL, NULL, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id,
        input.packageKey,
        input.contentVersion,
        input.provenanceJson,
        input.rulesJson,
        input.assistantIntentsJson,
        input.audioManifestJson,
        input.createdByUserId,
        input.createdAt
      );
    return this.findPackageById(input.id)!;
  }

  promotePackageApproval(input: {
    id: string;
    reviewerAuthority: string;
    approvedAt: string;
    provenanceJson: string;
  }): RitualPackageRow {
    this.db
      .prepare(`
        UPDATE ritual_content_packages
        SET approval_status = 'scholarly_approved',
            reviewer_authority = ?,
            approved_at = ?,
            provenance_json = ?
        WHERE id = ?
      `)
      .run(input.reviewerAuthority, input.approvedAt, input.provenanceJson, input.id);
    return this.findPackageById(input.id)!;
  }

  listTemplates(activeOnly = false): JourneyTemplateRow[] {
    const where = activeOnly ? 'WHERE t.is_active = 1' : '';
    return this.db
      .prepare(`
        SELECT t.*, p.approval_status AS approval_status, p.content_version AS content_version
        FROM journey_templates t
        JOIN ritual_content_packages p ON p.id = t.ritual_package_id
        ${where}
        ORDER BY t.id ASC
      `)
      .all() as unknown as JourneyTemplateRow[];
  }

  findTemplateById(id: string): JourneyTemplateRow | undefined {
    return this.db
      .prepare(`
        SELECT t.*, p.approval_status AS approval_status, p.content_version AS content_version
        FROM journey_templates t
        JOIN ritual_content_packages p ON p.id = t.ritual_package_id
        WHERE t.id = ?
      `)
      .get(id) as unknown as JourneyTemplateRow | undefined;
  }

  createTemplate(input: {
    id: string;
    nameEn: string;
    nameAr: string;
    pathwayType: 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
    ritualPackageId: string;
    defaultRouteId: string | null;
    defaultAssemblyPointId: string | null;
    isActive: number;
    createdByUserId: string;
    nowIso: string;
  }): JourneyTemplateRow {
    this.db
      .prepare(`
        INSERT INTO journey_templates (
          id, name_en, name_ar, pathway_type, ritual_package_id,
          default_route_id, default_assembly_point_id, is_active,
          created_by_user_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id,
        input.nameEn,
        input.nameAr,
        input.pathwayType,
        input.ritualPackageId,
        input.defaultRouteId,
        input.defaultAssemblyPointId,
        input.isActive,
        input.createdByUserId,
        input.nowIso,
        input.nowIso
      );
    return this.findTemplateById(input.id)!;
  }

  updateTemplate(
    id: string,
    patch: {
      nameEn?: string;
      nameAr?: string;
      ritualPackageId?: string;
      defaultRouteId?: string | null;
      defaultAssemblyPointId?: string | null;
      isActive?: number;
      nowIso: string;
    }
  ): JourneyTemplateRow {
    const existing = this.findTemplateById(id)!;
    this.db
      .prepare(`
        UPDATE journey_templates
        SET name_en = ?, name_ar = ?, ritual_package_id = ?,
            default_route_id = ?, default_assembly_point_id = ?,
            is_active = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.nameEn ?? existing.name_en,
        patch.nameAr ?? existing.name_ar,
        patch.ritualPackageId ?? existing.ritual_package_id,
        patch.defaultRouteId !== undefined ? patch.defaultRouteId : existing.default_route_id,
        patch.defaultAssemblyPointId !== undefined ? patch.defaultAssemblyPointId : existing.default_assembly_point_id,
        patch.isActive !== undefined ? patch.isActive : existing.is_active,
        patch.nowIso,
        id
      );
    return this.findTemplateById(id)!;
  }
}
