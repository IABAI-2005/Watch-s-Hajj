import crypto from 'node:crypto';
import {
  createInitialRitualState,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  type RitualContentPackage,
  type WatchState
} from '@spw/watch-core';
import { requireRole, requireSameHotel, type AuthUser } from '../auth/policy.ts';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { JourneyRepository } from '../repositories/journey.repository.ts';
import { ProvisioningRepository } from '../repositories/provisioning.repository.ts';
import { StayRepository } from '../repositories/stay.repository.ts';
import { WatchRepository } from '../repositories/watch.repository.ts';
import type { AuditService } from './audit.service.ts';

const FORBIDDEN_PROVISIONING_KEYS = new Set([
  'pathway_type',
  'pathwayType',
  'rules_json',
  'rulesJson',
  'ritual_package_id',
  'ritualPackageId',
  'stages',
  'customRules',
  'approval_status',
  'approvalStatus'
]);

const ALLOWED_PROVISIONING_KEYS = new Set([
  'pilgrimId',
  'templateId',
  'pref_locale',
  'pref_volume_pct',
  'pref_default_visual_mode'
]);

export class ProvisioningService {
  private readonly db: SqliteDb;
  readonly provisioningRepo: ProvisioningRepository;
  readonly journeyRepo: JourneyRepository;
  private readonly watchRepo: WatchRepository;
  private readonly stayRepo: StayRepository;
  private readonly audit: AuditService;

  constructor(db: SqliteDb, audit: AuditService) {
    this.db = db;
    this.provisioningRepo = new ProvisioningRepository(db);
    this.journeyRepo = new JourneyRepository(db);
    this.watchRepo = new WatchRepository(db);
    this.stayRepo = new StayRepository(db);
    this.audit = audit;
  }

  provisionJourney(
    watchId: string,
    rawBody: unknown,
    user: AuthUser,
    simNowMs: number
  ) {
    requireRole(
      user,
      ['hotel_inventory_staff', 'system_admin', 'operations_room_operator'],
      this.audit,
      simNowMs,
      'journey_provision',
      'watch',
      watchId
    );

    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    const watchHotelId = (watch.current_hotel_id as string | null) ?? null;
    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watchHotelId, this.audit, simNowMs, 'journey_provision', 'watch', watchId);
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.validation('Request body must be a JSON object', 'يجب أن يكون جسم الطلب كائن JSON');
    }
    const body = rawBody as Record<string, unknown>;

    // Block attempts to inject custom religious rules/sequences (D-043, D-044)
    const forbiddenFound = Object.keys(body).filter((k) => FORBIDDEN_PROVISIONING_KEYS.has(k));
    if (forbiddenFound.length > 0) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_provision_custom_rules_blocked',
        targetType: 'watch',
        targetId: watchId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { forbiddenKeys: forbiddenFound }
      });
      throw Errors.forbidden(
        'Cannot create or override religious ritual rules or sequences during hotel provisioning',
        'لا يمكن إنشاء أو تعديل أحكام أو تسلسل المناسك أثناء التجهيز الفندقي',
        { forbiddenKeys: forbiddenFound }
      );
    }

    const unsupportedKeys = Object.keys(body).filter((k) => !ALLOWED_PROVISIONING_KEYS.has(k));
    if (unsupportedKeys.length > 0) {
      throw Errors.validation(
        'Unsupported provisioning field(s)',
        'حقول تجهيز غير مدعومة',
        { unsupportedKeys }
      );
    }

    const pilgrimId = typeof body.pilgrimId === 'string' ? body.pilgrimId.trim() : '';
    const templateId = typeof body.templateId === 'string' ? body.templateId.trim() : '';
    if (!pilgrimId || !templateId) {
      throw Errors.validation('pilgrimId and templateId are required', 'معرف الحاج والقالب مطلوبان');
    }

    const prefLocale = body.pref_locale === undefined ? 'ar' : body.pref_locale;
    if (prefLocale !== 'ar' && prefLocale !== 'en') {
      throw Errors.validation('pref_locale must be ar or en', 'لغة التفضيل يجب أن تكون ar أو en');
    }
    const prefVolumePct = body.pref_volume_pct === undefined ? 80 : body.pref_volume_pct;
    if (typeof prefVolumePct !== 'number' || !Number.isInteger(prefVolumePct) || prefVolumePct < 0 || prefVolumePct > 100) {
      throw Errors.validation('pref_volume_pct must be an integer between 0 and 100', 'مستوى الصوت يجب أن يكون بين 0 و100');
    }
    const prefVisualMode = body.pref_default_visual_mode === undefined ? 'simple_primary' : body.pref_default_visual_mode;
    if (prefVisualMode !== 'simple_primary' && prefVisualMode !== 'high_contrast') {
      throw Errors.validation(
        'pref_default_visual_mode must be simple_primary or high_contrast',
        'وضع التباين البصري غير صالح'
      );
    }

    if (watch.pool_status !== 'available' && watch.pool_status !== 'assigned') {
      throw Errors.validation(
        'Watch must be available or assigned for journey provisioning',
        'يجب أن تكون الساعة متاحة أو مسندة لتجهيز الرحلة'
      );
    }

    // T030: When watch is already assigned, pilgrimId MUST match its active assignment
    if (watch.pool_status === 'assigned') {
      const activeAssign = this.db
        .prepare('SELECT pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
        .get(watchId) as { pilgrim_id: string } | undefined;
      if (!activeAssign || activeAssign.pilgrim_id !== pilgrimId) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'journey_provision',
          targetType: 'watch',
          targetId: watchId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'assigned_watch_pilgrim_mismatch' }
        });
        throw Errors.forbidden(
          'Requested pilgrimId does not match the active watch assignment',
          'معرف الحاج لا يطابق الإسناد النشط للساعة'
        );
      }
    }

    const stay = this.stayRepo.findActiveByPilgrim(pilgrimId);
    if (!stay) {
      throw Errors.validation('Pilgrim does not have an active hotel stay', 'لا توجد إقامة فندقية نشطة للحاج');
    }
    const stayHotelId = stay.hotel_id as string;
    if (user.role === 'hotel_inventory_staff' && stayHotelId !== user.hotelId) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_provision',
        targetType: 'watch',
        targetId: watchId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'cross_hotel_guest_blocked' }
      });
      throw Errors.forbidden('Cannot provision watch for a guest from another hotel', 'لا يمكن تجهيز ساعة لنزيل من فندق آخر');
    }

    const pilgrim = this.db
      .prepare('SELECT id, group_id FROM pilgrims WHERE id = ?')
      .get(pilgrimId) as { id: string; group_id: string } | undefined;
    if (!pilgrim) throw Errors.notFound('Pilgrim not found', 'الحاج غير موجود');

    const template = this.db
      .prepare('SELECT * FROM journey_templates WHERE id = ? AND is_active = 1')
      .get(templateId) as {
      id: string;
      pathway_type: 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
      ritual_package_id: string;
      default_route_id: string | null;
      default_assembly_point_id: string | null;
    } | undefined;
    if (!template) throw Errors.notFound('Active journey template not found', 'قالب الرحلة غير موجود أو غير نشط');

    const pkg = this.db
      .prepare('SELECT id, package_key, content_version, approval_status, provenance_json, rules_json FROM ritual_content_packages WHERE id = ?')
      .get(template.ritual_package_id) as {
      id: string;
      package_key: string;
      content_version: string;
      approval_status: 'draft_synthetic' | 'scholarly_approved';
      provenance_json: string;
      rules_json: string;
    } | undefined;
    if (!pkg) throw Errors.notFound('Ritual content package not found', 'حزمة المناسك غير موجودة');

    let resolvedPackage: RitualContentPackage = DRAFT_HAJJ_UMRAH_PACKAGE;
    try {
      const parsedRules = JSON.parse(pkg.rules_json) as Partial<RitualContentPackage['pathways']>;
      const targetGraph = parsedRules?.[template.pathway_type];
      if (
        targetGraph &&
        typeof targetGraph.initialStageId === 'string' &&
        targetGraph.initialStageId.trim().length > 0 &&
        Array.isArray(targetGraph.stages) &&
        targetGraph.stages.length > 0
      ) {
        resolvedPackage = {
          ...DRAFT_HAJJ_UMRAH_PACKAGE,
          id: pkg.id,
          packageKey: pkg.package_key,
          contentVersion: pkg.content_version,
          approvalStatus: pkg.approval_status,
          provenance: pkg.provenance_json,
          pathways: {
            ...DRAFT_HAJJ_UMRAH_PACKAGE.pathways,
            ...parsedRules
          }
        };
      }
    } catch {
      resolvedPackage = DRAFT_HAJJ_UMRAH_PACKAGE;
    }

    const existingActive = this.journeyRepo.findActiveByWatch(watchId);
    if (existingActive) {
      throw Errors.validation(
        `Watch ${watchId} already has an active journey (${existingActive.id})`,
        'الساعة لديها رحلة نشطة بالفعل'
      );
    }

    return withImmediateTransaction(this.db, () => {
      const journeyId = `JRN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const jobId = `PRV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const initialRitual = createInitialRitualState(journeyId, template.pathway_type, resolvedPackage);
      const nextStateEpoch = Number(watch.state_epoch) + 1;

      const journey = this.journeyRepo.create({
        id: journeyId,
        pilgrimId,
        watchId,
        hotelId: stayHotelId,
        hotelStayId: stay.id as string,
        groupId: pilgrim.group_id,
        templateId: template.id,
        pathwayType: template.pathway_type,
        ritualPackageId: pkg.id,
        assignedRouteId: template.default_route_id,
        assignedAssemblyPointId: template.default_assembly_point_id,
        prefLocale,
        prefVolumePct,
        prefDefaultVisualMode: prefVisualMode,
        status: 'active',
        currentStageSummary: initialRitual.currentStageId,
        hotelViewActive: 1,
        startedAtSimMs: simNowMs
      });

      const bundleManifest = {
        channelMode: 'hotel_provisioning_local',
        journeyId,
        templateId: template.id,
        pathwayType: template.pathway_type,
        ritualPackageId: pkg.id,
        contentVersion: pkg.content_version,
        approvalStatus: pkg.approval_status,
        offlineMapArchiveRef: 'data/map/makkah.pmtiles (Gate 2 unverified)',
        audioPackRef: `msa-neutral-ui-${pkg.content_version}`,
        assistantResourceRef: `closed-domain-ar-${pkg.content_version}`
      };

      const job = this.provisioningRepo.createJob({
        id: jobId,
        watchId,
        hotelId: stayHotelId,
        journeyId,
        templateId: template.id,
        ritualPackageId: pkg.id,
        channelMode: 'hotel_provisioning_local',
        bundleManifest,
        status: 'queued',
        initiatedByUserId: user.id,
        initiatedByRole: user.role,
        createdSimMs: simNowMs
      });

      // Deterministic local provisioning progression: queued -> transferring -> verified -> applied
      this.provisioningRepo.updateStatus(jobId, 'transferring');
      this.provisioningRepo.updateStatus(jobId, 'verified');
      const appliedJob = this.provisioningRepo.updateStatus(jobId, 'applied', simNowMs)!;

      // Update simulated watch device state with provisioned journeyPlan + initial ritualState and bump state_epoch
      if (watch.simulated_device_state_json) {
        const parsed = JSON.parse(String(watch.simulated_device_state_json)) as WatchState;
        const updatedState: WatchState = {
          ...parsed,
          stateEpoch: nextStateEpoch,
          hasPilgrimData: true,
          journeyPlan: {
            journeyId,
            templateId: template.id,
            pathwayType: template.pathway_type,
            packageId: pkg.id,
            contentVersion: pkg.content_version,
            approvalStatus: pkg.approval_status,
            prefLocale,
            prefVolumePct,
            prefDefaultVisualMode: prefVisualMode
          },
          ritualState: {
            ...initialRitual,
            packageId: pkg.id,
            contentVersion: pkg.content_version,
            approvalStatus: pkg.approval_status
          }
        };
        this.db
          .prepare('UPDATE watches SET state_epoch = ?, simulated_device_state_json = ?, device_has_pilgrim_data = 1 WHERE id = ?')
          .run(nextStateEpoch, JSON.stringify(updatedState), watchId);
      } else {
        this.db
          .prepare('UPDATE watches SET state_epoch = ?, device_has_pilgrim_data = 1 WHERE id = ?')
          .run(nextStateEpoch, watchId);
      }

      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_provision',
        targetType: 'pilgrim_journeys',
        targetId: journeyId,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: {
          watchId,
          templateId: template.id,
          pathwayType: template.pathway_type,
          provisioningJobId: job.id,
          approvalStatus: pkg.approval_status,
          stateEpoch: nextStateEpoch
        }
      });

      return { journey, provisioningJob: appliedJob, stateEpoch: nextStateEpoch };
    });
  }

  listJobsForWatch(watchId: string, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['hotel_inventory_staff', 'system_admin', 'operations_room_operator'],
      this.audit,
      simNowMs,
      'provisioning_jobs_list',
      'watch',
      watchId
    );
    const watch = this.watchRepo.findById(watchId);
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    if (user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, watch.current_hotel_id as string | null, this.audit, simNowMs, 'provisioning_jobs_list', 'watch', watchId);
      const jobs = this.provisioningRepo.listByWatch(watchId, user.hotelId);
      return { jobs };
    }
    return { jobs: this.provisioningRepo.listByWatch(watchId, null) };
  }
}
