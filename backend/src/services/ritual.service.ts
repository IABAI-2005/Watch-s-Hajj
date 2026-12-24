import crypto from 'node:crypto';
import type { AuthUser } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import type { AuditService } from './audit.service.ts';
import {
  RitualRepository,
  type JourneyTemplateRow,
  type RitualPackageRow
} from '../repositories/ritual.repository.ts';
import type { SqliteDb } from '../db/client.ts';

const VALID_PATHWAYS = new Set(['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad']);
const ISO_8601_UTC_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

function parseProvenanceObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Non-JSON string provenance is treated as non-synthetic unless flagged
  }
  return {};
}

function isValidIsoUtcTimestamp(value: string): boolean {
  const match = ISO_8601_UTC_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    date.getUTCHours() === hour &&
    date.getUTCMinutes() === minute &&
    date.getUTCSeconds() === second
  );
}

function requireTrimmedString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw Errors.validation(
      `${fieldName} must be a non-empty string`,
      `يجب أن يكون الحقل ${fieldName} نصاً غير فارغ`
    );
  }
  return value.trim();
}

function optionalTrimmedString(value: unknown, fieldName: string): string | undefined {
  if (value === undefined) return undefined;
  return requireTrimmedString(value, fieldName);
}

function optionalNullableId(value: unknown, fieldName: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return requireTrimmedString(value, fieldName);
}

export class RitualService {
  private readonly repo: RitualRepository;
  private readonly audit: AuditService;

  constructor(db: SqliteDb, audit: AuditService) {
    this.repo = new RitualRepository(db);
    this.audit = audit;
  }

  listPackages(): RitualPackageRow[] {
    return this.repo.listPackages();
  }

  createPackage(
    actor: AuthUser,
    input: {
      id?: unknown;
      package_key?: unknown;
      content_version?: unknown;
      provenance?: unknown;
      rules?: unknown;
      assistant_intents?: unknown;
      audio_manifest?: unknown;
    },
    simNowMs: number
  ): RitualPackageRow {
    const packageKey = requireTrimmedString(input.package_key, 'package_key');
    const contentVersion = requireTrimmedString(input.content_version, 'content_version');
    const customId = optionalTrimmedString(input.id, 'id');

    if (this.repo.findPackageByKeyAndVersion(packageKey, contentVersion)) {
      throw Errors.conflictAlreadyClaimed(
        `Ritual package '${packageKey}' version '${contentVersion}' already exists`,
        'توجد حزمة مناسك بنفس المعرّف والإصدار بالفعل',
        { package_key: packageKey, content_version: contentVersion }
      );
    }

    const id = customId || `PKG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    if (this.repo.findPackageById(id)) {
      throw Errors.conflictAlreadyClaimed(
        `Ritual package id '${id}' already exists`,
        'معرّف حزمة المناسك مستخدم بالفعل',
        { id }
      );
    }

    const provenanceJson =
      input.provenance === undefined
        ? JSON.stringify({ source: 'manual_draft', synthetic_only: true })
        : typeof input.provenance === 'string'
          ? requireTrimmedString(input.provenance, 'provenance')
          : JSON.stringify(input.provenance);
    if (!provenanceJson.trim() || provenanceJson === 'null' || provenanceJson === '{}') {
      throw Errors.validation(
        'provenance must be a non-empty value',
        'يجب أن يكون المصدر (provenance) غير فارغ'
      );
    }

    const rulesJson =
      typeof input.rules === 'string' ? input.rules : JSON.stringify(input.rules ?? {});
    const assistantIntentsJson =
      typeof input.assistant_intents === 'string'
        ? input.assistant_intents
        : JSON.stringify(input.assistant_intents ?? []);
    const audioManifestJson =
      typeof input.audio_manifest === 'string'
        ? input.audio_manifest
        : JSON.stringify(input.audio_manifest ?? []);

    const created = this.repo.createPackage({
      id,
      packageKey,
      contentVersion,
      provenanceJson,
      rulesJson,
      assistantIntentsJson,
      audioManifestJson,
      createdByUserId: actor.id,
      createdAt: new Date().toISOString()
    });

    this.audit.log({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorHotelId: actor.hotelId,
      action: 'ritual_package_create',
      targetType: 'ritual_content_package',
      targetId: created.id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        package_key: created.package_key,
        content_version: created.content_version,
        approval_status: created.approval_status
      }
    });

    return created;
  }

  /**
   * Scholarly Approval Gate (D-044, FR-007, FR-008, SC-004).
   * Strictly rejects with 409 CONFLICT_APPROVAL_GATE when:
   * - package provenance OR submitted approval provenance flags `synthetic_only: true`, OR
   * - `reviewer_authority`, `approved_at` (ISO-8601 UTC), or `provenance` is missing/empty/invalid.
   * Every attempt (blocked or allowed) is recorded in the immutable audit log.
   */
  approvePackage(
    actor: AuthUser,
    packageId: string,
    input: {
      reviewer_authority?: unknown;
      approved_at?: unknown;
      provenance?: unknown;
    },
    simNowMs: number
  ): RitualPackageRow {
    const existing = this.repo.findPackageById(packageId);
    if (!existing) {
      throw Errors.notFound('Ritual content package not found', 'حزمة محتوى المناسك غير موجودة');
    }

    const existingProv = parseProvenanceObject(existing.provenance_json);
    const reviewer = typeof input.reviewer_authority === 'string' ? input.reviewer_authority.trim() : '';
    const approvedAt = typeof input.approved_at === 'string' ? input.approved_at.trim() : '';
    const providedProv =
      input.provenance === undefined
        ? ''
        : typeof input.provenance === 'string'
          ? input.provenance.trim()
          : JSON.stringify(input.provenance);
    const submittedProvObj = parseProvenanceObject(providedProv);

    if (existingProv.synthetic_only === true || submittedProvObj.synthetic_only === true) {
      this.audit.log({
        actorUserId: actor.id,
        actorRole: actor.role,
        actorHotelId: actor.hotelId,
        action: 'ritual_package_approve',
        targetType: 'ritual_content_package',
        targetId: packageId,
        outcome: 'conflict',
        simTimestampMs: simNowMs,
        metadata: { reason: 'synthetic_only_package_blocked_gate1' }
      });
      throw Errors.conflictApprovalGate(
        'Synthetic/draft content package cannot be promoted to scholarly_approved (Gate 1 open)',
        'لا يمكن ترقية حزمة محتوى تجريبية (draft_synthetic) إلى معتمدة شرعياً (البوابة 1 مفتوحة)',
        { packageId, approval_status: existing.approval_status }
      );
    }

    const hasValidApprovedAt = Boolean(approvedAt) && isValidIsoUtcTimestamp(approvedAt);
    const hasValidProvenance = Boolean(providedProv) && providedProv !== '{}' && providedProv !== 'null';

    if (!reviewer || !hasValidApprovedAt || !hasValidProvenance) {
      this.audit.log({
        actorUserId: actor.id,
        actorRole: actor.role,
        actorHotelId: actor.hotelId,
        action: 'ritual_package_approve',
        targetType: 'ritual_content_package',
        targetId: packageId,
        outcome: 'conflict',
        simTimestampMs: simNowMs,
        metadata: {
          reason: 'missing_or_invalid_scholarly_metadata',
          hasReviewer: Boolean(reviewer),
          hasValidApprovedAt,
          hasValidProvenance
        }
      });
      throw Errors.conflictApprovalGate(
        'Complete valid scholarly approval metadata (reviewer_authority, ISO-8601 UTC approved_at, non-empty provenance) is required',
        'يلزم توفير كامل بيانات الاعتماد الشرعي الصالحة (الجهة المراجعة، تاريخ ISO-8601 UTC، المصدر غير الفارغ) قبل الترقية',
        { packageId, approval_status: existing.approval_status }
      );
    }

    const updated = this.repo.promotePackageApproval({
      id: packageId,
      reviewerAuthority: reviewer,
      approvedAt,
      provenanceJson: providedProv
    });

    this.audit.log({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorHotelId: actor.hotelId,
      action: 'ritual_package_approve',
      targetType: 'ritual_content_package',
      targetId: packageId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        reviewer_authority: reviewer,
        approved_at: approvedAt,
        approval_status: updated.approval_status
      }
    });

    return updated;
  }

  listTemplates(activeOnly = false): JourneyTemplateRow[] {
    return this.repo.listTemplates(activeOnly);
  }

  createTemplate(
    actor: AuthUser,
    input: {
      id?: unknown;
      name_en?: unknown;
      name_ar?: unknown;
      pathway_type?: unknown;
      ritual_package_id?: unknown;
      default_route_id?: unknown;
      default_assembly_point_id?: unknown;
      is_active?: unknown;
    },
    simNowMs: number
  ): JourneyTemplateRow {
    const nameEn = requireTrimmedString(input.name_en, 'name_en');
    const nameAr = requireTrimmedString(input.name_ar, 'name_ar');
    const pathwayType = requireTrimmedString(input.pathway_type, 'pathway_type');
    const pkgId = requireTrimmedString(input.ritual_package_id, 'ritual_package_id');
    const customId = optionalTrimmedString(input.id, 'id');
    const defaultRouteId = optionalNullableId(input.default_route_id, 'default_route_id') ?? null;
    const defaultApId = optionalNullableId(input.default_assembly_point_id, 'default_assembly_point_id') ?? null;

    if (!VALID_PATHWAYS.has(pathwayType)) {
      throw Errors.validation(
        'pathway_type must be one of umrah, hajj_tamattu, hajj_qiran, hajj_ifrad',
        'نوع المسار غير صالح'
      );
    }

    const pkg = this.repo.findPackageById(pkgId);
    if (!pkg) {
      throw Errors.notFound('Referenced ritual content package not found', 'حزمة المناسك المرجعية غير موجودة');
    }
    if (defaultRouteId && !this.repo.routeExists(defaultRouteId)) {
      throw Errors.notFound('Referenced default_route_id not found', 'المسار الافتراضي المرجعي غير موجود');
    }
    if (defaultApId && !this.repo.assemblyPointExists(defaultApId)) {
      throw Errors.notFound('Referenced default_assembly_point_id not found', 'نقطة التجمع المرجعية غير موجودة');
    }

    const id = customId || `JT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    if (this.repo.findTemplateById(id)) {
      throw Errors.conflictAlreadyClaimed(
        `Journey template id '${id}' already exists`,
        'معرّف قالب الرحلة مستخدم بالفعل',
        { id }
      );
    }

    const created = this.repo.createTemplate({
      id,
      nameEn,
      nameAr,
      pathwayType: pathwayType as JourneyTemplateRow['pathway_type'],
      ritualPackageId: pkgId,
      defaultRouteId,
      defaultAssemblyPointId: defaultApId,
      isActive: input.is_active === false || input.is_active === 0 ? 0 : 1,
      createdByUserId: actor.id,
      nowIso: new Date().toISOString()
    });

    this.audit.log({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorHotelId: actor.hotelId,
      action: 'journey_template_create',
      targetType: 'journey_template',
      targetId: created.id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        pathway_type: created.pathway_type,
        ritual_package_id: created.ritual_package_id,
        approval_status: created.approval_status
      }
    });

    return created;
  }

  updateTemplate(
    actor: AuthUser,
    id: string,
    input: {
      name_en?: unknown;
      name_ar?: unknown;
      ritual_package_id?: unknown;
      default_route_id?: unknown;
      default_assembly_point_id?: unknown;
      is_active?: unknown;
    },
    simNowMs: number
  ): JourneyTemplateRow {
    const existing = this.repo.findTemplateById(id);
    if (!existing) {
      throw Errors.notFound('Journey template not found', 'قالب الرحلة غير موجود');
    }

    const nameEn = optionalTrimmedString(input.name_en, 'name_en');
    const nameAr = optionalTrimmedString(input.name_ar, 'name_ar');
    const ritualPackageId = optionalTrimmedString(input.ritual_package_id, 'ritual_package_id');
    const defaultRouteId = optionalNullableId(input.default_route_id, 'default_route_id');
    const defaultAssemblyPointId = optionalNullableId(input.default_assembly_point_id, 'default_assembly_point_id');

    if (ritualPackageId && !this.repo.findPackageById(ritualPackageId)) {
      throw Errors.notFound('Referenced ritual content package not found', 'حزمة المناسك المرجعية غير موجودة');
    }
    if (defaultRouteId && !this.repo.routeExists(defaultRouteId)) {
      throw Errors.notFound('Referenced default_route_id not found', 'المسار الافتراضي المرجعي غير موجود');
    }
    if (defaultAssemblyPointId && !this.repo.assemblyPointExists(defaultAssemblyPointId)) {
      throw Errors.notFound('Referenced default_assembly_point_id not found', 'نقطة التجمع المرجعية غير موجودة');
    }

    const updated = this.repo.updateTemplate(id, {
      nameEn,
      nameAr,
      ritualPackageId,
      defaultRouteId,
      defaultAssemblyPointId,
      isActive: input.is_active !== undefined ? (Boolean(input.is_active) ? 1 : 0) : undefined,
      nowIso: new Date().toISOString()
    });

    this.audit.log({
      actorUserId: actor.id,
      actorRole: actor.role,
      actorHotelId: actor.hotelId,
      action: 'journey_template_update',
      targetType: 'journey_template',
      targetId: id,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        ritual_package_id: updated.ritual_package_id,
        is_active: updated.is_active
      }
    });

    return updated;
  }
}
