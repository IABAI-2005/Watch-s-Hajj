import crypto from 'node:crypto';
import type { WatchState, WaypointRoute } from '@spw/watch-core';
import {
  hasJourneyOperationsCapability,
  requireRole,
  requireSameHotel,
  type AuthUser
} from '../auth/policy.ts';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { JourneyRepository } from '../repositories/journey.repository.ts';
import { ProvisioningRepository } from '../repositories/provisioning.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { CommandService } from './command.service.ts';

const HOS_ALLOWLIST_KEYS = new Set([
  'assigned_route_id',
  'assigned_assembly_point_id',
  'pref_locale',
  'pref_volume_pct',
  'pref_default_visual_mode',
  'triggerOperationalSync'
]);

export class JourneyService {
  private readonly db: SqliteDb;
  readonly journeyRepo: JourneyRepository;
  private readonly provisioningRepo: ProvisioningRepository;
  private readonly audit: AuditService;

  constructor(db: SqliteDb, audit: AuditService, _commandService?: CommandService) {
    this.db = db;
    this.journeyRepo = new JourneyRepository(db);
    this.provisioningRepo = new ProvisioningRepository(db);
    this.audit = audit;
  }

  listJourneys(user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'journeys_list',
      'pilgrim_journeys'
    );

    if (user.role === 'operations_room_operator') {
      return { journeys: this.journeyRepo.listAllForOps() };
    }

    if (user.role === 'group_supervisor') {
      return { journeys: this.journeyRepo.listForGroups(user.groupIds) };
    }

    // HOS requires sixth independent capability flag cap_journey_operations = 1 (D-043)
    if (!hasJourneyOperationsCapability(user) || !user.hotelId) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journeys_list',
        targetType: 'pilgrim_journeys',
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'cap_journey_operations_disabled' }
      });
      throw Errors.forbidden(
        'cap_journey_operations capability is required to view active hotel journeys',
        'صلاحية عمليات الرحلات مطلوبة لعرض رحلات الفندق النشطة'
      );
    }

    return { journeys: this.journeyRepo.listActiveForHotel(user.hotelId) };
  }

  patchOperational(journeyId: string, rawBody: unknown, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['hotel_operations_staff', 'operations_room_operator'],
      this.audit,
      simNowMs,
      'journey_operational_patch',
      'pilgrim_journeys',
      journeyId
    );

    if (user.role === 'hotel_operations_staff' && !hasJourneyOperationsCapability(user)) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_operational_patch',
        targetType: 'pilgrim_journeys',
        targetId: journeyId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'cap_journey_operations_disabled' }
      });
      throw Errors.forbidden(
        'cap_journey_operations capability is required to perform operational journey changes',
        'صلاحية عمليات الرحلات مطلوبة لتعديل العمليات المسموح بها'
      );
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.validation('Request body must be a JSON object', 'يجب أن يكون جسم الطلب كائن JSON');
    }
    const body = rawBody as Record<string, unknown>;

    // Strict denylist enforcement: ANY key outside the exclusive 4-item allowlist -> 403 + audit (D-043)
    const deniedKeys = Object.keys(body).filter((k) => !HOS_ALLOWLIST_KEYS.has(k));
    if (deniedKeys.length > 0) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_operational_denylist_blocked',
        targetType: 'pilgrim_journeys',
        targetId: journeyId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { deniedKeys }
      });
      throw Errors.forbidden(
        'Operation denied: field(s) are outside the exclusive operational allowlist',
        'الإجراء مرفوض: الحقول المطلوبة خارج القائمة المسموح بها حصرياً',
        { deniedKeys }
      );
    }

    const journey = this.journeyRepo.findById(journeyId);
    if (!journey) throw Errors.notFound('Journey not found', 'الرحلة غير موجودة');

    // Enforce lifecycle & anonymization invariants for ALL roles including OPS (D-033, D-050)
    if (journey.status === 'ended_return' || journey.status === 'anonymized') {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_operational_patch',
        targetType: 'pilgrim_journeys',
        targetId: journeyId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'journey_closed_or_anonymized', status: journey.status }
      });
      throw Errors.forbidden(
        'Closed or anonymized journeys cannot be modified or synced',
        'لا يمكن تعديل أو مزامنة رحلة منتهية أو مجهّلة الهوية'
      );
    }

    const journeyPilgrim = this.db
      .prepare('SELECT id, is_anonymized FROM pilgrims WHERE id = ?')
      .get(journey.pilgrim_id) as { id: string; is_anonymized: number } | undefined;
    if (!journeyPilgrim || journeyPilgrim.is_anonymized === 1) {
      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'journey_operational_patch',
        targetType: 'pilgrim_journeys',
        targetId: journeyId,
        outcome: 'denied',
        simTimestampMs: simNowMs,
        metadata: { reason: 'pilgrim_anonymized' }
      });
      throw Errors.forbidden(
        'Pilgrim record is anonymized and cannot be modified or synced',
        'سجل الحاج مجهّل الهوية ولا يمكن تعديله أو مزامنته'
      );
    }

    if (user.role === 'hotel_operations_staff') {
      if (journey.status === 'kept_detached' || journey.hotel_view_active !== 1 || !journey.hotel_id) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'journey_operational_patch',
          targetType: 'pilgrim_journeys',
          targetId: journeyId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'hotel_access_ended_or_detached' }
        });
        throw Errors.forbidden(
          'Hotel no longer has operational access to this journey',
          'لم يعد للفندق صلاحية وصول تشغيلي لهذه الرحلة'
        );
      }
      requireSameHotel(
        user,
        journey.hotel_id,
        this.audit,
        simNowMs,
        'journey_operational_patch',
        'pilgrim_journeys',
        journeyId
      );

      // T031: Verify linked hotel_stays record is still active and hotel_view_active = 1
      const activeStay = journey.hotel_stay_id
        ? (this.db
            .prepare(`
              SELECT id FROM hotel_stays
              WHERE id = ? AND hotel_id = ? AND status = 'active' AND hotel_view_active = 1
              LIMIT 1
            `)
            .get(journey.hotel_stay_id, user.hotelId) as { id: string } | undefined)
        : undefined;
      if (!activeStay) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'journey_operational_patch',
          targetType: 'pilgrim_journeys',
          targetId: journeyId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'hotel_stay_inactive_or_hidden' }
        });
        throw Errors.forbidden(
          'Hotel stay is no longer active or visible to the hotel',
          'إقامة الفندق لم تعد نشطة أو متاحة للعرض'
        );
      }
    }

    // Validate route & assembly point within the pilgrim's group boundaries
    let assignedRouteId: string | null | undefined;
    if ('assigned_route_id' in body) {
      if (body.assigned_route_id === null) {
        assignedRouteId = null;
      } else if (typeof body.assigned_route_id === 'string' && body.assigned_route_id.trim()) {
        const route = this.db
          .prepare('SELECT id, group_id FROM waypoint_routes WHERE id = ? AND is_approved = 1')
          .get(body.assigned_route_id.trim()) as { id: string; group_id: string | null } | undefined;
        if (!route) throw Errors.notFound('Approved route not found', 'المسار المعتمد غير موجود');
        if (route.group_id && route.group_id !== journey.group_id) {
          this.audit.log({
            actorUserId: user.id,
            actorRole: user.role,
            actorHotelId: user.hotelId,
            action: 'journey_operational_cross_group_route_blocked',
            targetType: 'pilgrim_journeys',
            targetId: journeyId,
            outcome: 'denied',
            simTimestampMs: simNowMs,
            metadata: { routeId: route.id, routeGroup: route.group_id, journeyGroup: journey.group_id }
          });
          throw Errors.forbidden(
            'Assigned route must belong to the pilgrim group',
            'يجب أن يكون المسار ضمن مجموعة الحاج'
          );
        }
        assignedRouteId = route.id;
      } else {
        throw Errors.validation('Invalid assigned_route_id', 'معرف المسار غير صالح');
      }
    }

    let assignedAssemblyPointId: string | null | undefined;
    if ('assigned_assembly_point_id' in body) {
      if (body.assigned_assembly_point_id === null) {
        assignedAssemblyPointId = null;
      } else if (typeof body.assigned_assembly_point_id === 'string' && body.assigned_assembly_point_id.trim()) {
        const ap = this.db
          .prepare('SELECT id, group_id FROM assembly_points WHERE id = ?')
          .get(body.assigned_assembly_point_id.trim()) as { id: string; group_id: string } | undefined;
        if (!ap) throw Errors.notFound('Assembly point not found', 'نقطة التجمع غير موجودة');
        if (ap.group_id !== journey.group_id) {
          this.audit.log({
            actorUserId: user.id,
            actorRole: user.role,
            actorHotelId: user.hotelId,
            action: 'journey_operational_cross_group_ap_blocked',
            targetType: 'pilgrim_journeys',
            targetId: journeyId,
            outcome: 'denied',
            simTimestampMs: simNowMs,
            metadata: { apId: ap.id, apGroup: ap.group_id, journeyGroup: journey.group_id }
          });
          throw Errors.forbidden(
            'Assembly point must belong to the pilgrim group',
            'يجب أن تكون نقطة التجمع ضمن مجموعة الحاج'
          );
        }
        assignedAssemblyPointId = ap.id;
      } else {
        throw Errors.validation('Invalid assigned_assembly_point_id', 'معرف نقطة التجمع غير صالح');
      }
    }

    let prefLocale: 'ar' | 'en' | undefined;
    if ('pref_locale' in body) {
      if (body.pref_locale !== 'ar' && body.pref_locale !== 'en') {
        throw Errors.validation('pref_locale must be ar or en', 'لغة التفضيل غير صالحة');
      }
      prefLocale = body.pref_locale;
    }

    let prefVolumePct: number | undefined;
    if ('pref_volume_pct' in body) {
      if (
        typeof body.pref_volume_pct !== 'number' ||
        !Number.isInteger(body.pref_volume_pct) ||
        body.pref_volume_pct < 0 ||
        body.pref_volume_pct > 100
      ) {
        throw Errors.validation('pref_volume_pct must be integer 0–100', 'مستوى الصوت غير صالح');
      }
      prefVolumePct = body.pref_volume_pct;
    }

    let prefDefaultVisualMode: 'simple_primary' | 'high_contrast' | undefined;
    if ('pref_default_visual_mode' in body) {
      if (body.pref_default_visual_mode !== 'simple_primary' && body.pref_default_visual_mode !== 'high_contrast') {
        throw Errors.validation(
          'pref_default_visual_mode must be simple_primary or high_contrast',
          'وضع التباين البصري غير صالح'
        );
      }
      prefDefaultVisualMode = body.pref_default_visual_mode;
    }

    if ('triggerOperationalSync' in body && typeof body.triggerOperationalSync !== 'boolean') {
      throw Errors.validation(
        'triggerOperationalSync must be a boolean',
        'قيمة المزامنة التشغيلية يجب أن تكون منطقية'
      );
    }

    if (body.triggerOperationalSync === true) {
      const targetWatch = this.db
        .prepare('SELECT id, pool_status, kept_by_pilgrim_id FROM watches WHERE id = ?')
        .get(journey.watch_id) as { id: string; pool_status: string; kept_by_pilgrim_id: string | null } | undefined;
      let bindingValid = false;
      if (targetWatch) {
        if (targetWatch.pool_status === 'assigned') {
          const activeAssign = this.db
            .prepare('SELECT pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
            .get(targetWatch.id) as { pilgrim_id: string } | undefined;
          bindingValid = activeAssign?.pilgrim_id === journey.pilgrim_id;
        } else if (targetWatch.pool_status === 'ownership_transferred_kept') {
          bindingValid = targetWatch.kept_by_pilgrim_id === journey.pilgrim_id;
        } else if (
          targetWatch.pool_status === 'available' &&
          (journey.status === 'provisioned' || journey.status === 'active')
        ) {
          // Checkout-provisioned journey on own-hotel available watch before/at handoff
          bindingValid = true;
        }
      }
      if (!bindingValid) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'journey_operational_patch',
          targetType: 'pilgrim_journeys',
          targetId: journeyId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'watch_binding_invalid_for_sync', poolStatus: targetWatch?.pool_status ?? null }
        });
        throw Errors.forbidden(
          'Target watch is not eligible for operational sync on this journey',
          'الساعة المستهدفة غير مؤهلة للمزامنة التشغيلية لهذه الرحلة'
        );
      }
    }

    let operationalSyncQueued = false;
    let operationalSyncJobId: string | null = null;
    const updated = withImmediateTransaction(this.db, () => {
      const nextJourney = this.journeyRepo.updateOperationalFields(journeyId, {
        assignedRouteId,
        assignedAssemblyPointId,
        prefLocale,
        prefVolumePct,
        prefDefaultVisualMode
      })!;

      if (body.triggerOperationalSync === true) {
        const jobId = `OPS-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
        const bundleManifest = {
          syncKind: 'operational_sync',
          journeyId: nextJourney.id,
          assignedRouteId: nextJourney.assigned_route_id,
          assignedAssemblyPointId: nextJourney.assigned_assembly_point_id,
          prefLocale: nextJourney.pref_locale,
          prefVolumePct: nextJourney.pref_volume_pct,
          prefDefaultVisualMode: nextJourney.pref_default_visual_mode
        };
        this.provisioningRepo.createJob({
          id: jobId,
          watchId: nextJourney.watch_id,
          hotelId: nextJourney.hotel_id,
          journeyId: nextJourney.id,
          templateId: nextJourney.template_id,
          ritualPackageId: nextJourney.ritual_package_id,
          channelMode: 'hotel_provisioning_local',
          bundleManifest,
          status: 'queued',
          initiatedByUserId: user.id,
          initiatedByRole: user.role,
          createdSimMs: simNowMs
        });
        this.provisioningRepo.updateStatus(jobId, 'transferring');
        this.provisioningRepo.updateStatus(jobId, 'verified');
        this.provisioningRepo.updateStatus(jobId, 'applied', simNowMs);
        operationalSyncJobId = jobId;

        const watchRow = this.db
          .prepare('SELECT active_route_id, synced_route_version, simulated_device_state_json FROM watches WHERE id = ?')
          .get(nextJourney.watch_id) as {
          active_route_id: string | null;
          synced_route_version: number | null;
          simulated_device_state_json: string | null;
        } | undefined;

        let syncedRoute: WaypointRoute | null = null;
        if (nextJourney.assigned_route_id) {
          const r = this.db
            .prepare('SELECT id, version, waypoints_json, published_at_sim_ms FROM waypoint_routes WHERE id = ? AND is_approved = 1')
            .get(nextJourney.assigned_route_id) as {
            id: string;
            version: number;
            waypoints_json: string;
            published_at_sim_ms: number;
          } | undefined;
          if (r) {
            syncedRoute = {
              id: r.id,
              version: r.version,
              publishedAtSimMs: r.published_at_sim_ms,
              waypoints: JSON.parse(r.waypoints_json)
            };
          }
        }
        const routeCleared = assignedRouteId === null;

        if (watchRow?.simulated_device_state_json) {
          const parsed = JSON.parse(watchRow.simulated_device_state_json) as WatchState;
          const nextStoredRoutes = routeCleared
            ? parsed.storedRoutes
            : syncedRoute
              ? [syncedRoute, ...parsed.storedRoutes.filter((sr) => sr.id !== syncedRoute!.id)]
              : parsed.storedRoutes;
          const nextActiveRouteId = routeCleared
            ? null
            : syncedRoute
              ? syncedRoute.id
              : parsed.activeRouteId;
          const nextState: WatchState = {
            ...parsed,
            activeRouteId: nextActiveRouteId,
            storedRoutes: nextStoredRoutes,
            syncedAtSimMs: simNowMs,
            journeyPlan: parsed.journeyPlan
              ? {
                  ...parsed.journeyPlan,
                  prefLocale: nextJourney.pref_locale,
                  prefVolumePct: nextJourney.pref_volume_pct,
                  prefDefaultVisualMode: nextJourney.pref_default_visual_mode
                }
              : parsed.journeyPlan
          };
          this.db
            .prepare('UPDATE watches SET active_route_id = ?, synced_route_version = ?, synced_at_sim_ms = ?, simulated_device_state_json = ? WHERE id = ?')
            .run(
              routeCleared ? null : syncedRoute ? syncedRoute.id : watchRow.active_route_id,
              routeCleared ? null : syncedRoute ? syncedRoute.version : watchRow.synced_route_version,
              simNowMs,
              JSON.stringify(nextState),
              nextJourney.watch_id
            );
        } else if (routeCleared) {
          this.db
            .prepare('UPDATE watches SET active_route_id = NULL, synced_route_version = NULL, synced_at_sim_ms = ? WHERE id = ?')
            .run(simNowMs, nextJourney.watch_id);
        } else if (syncedRoute) {
          this.db
            .prepare('UPDATE watches SET active_route_id = ?, synced_route_version = ?, synced_at_sim_ms = ? WHERE id = ?')
            .run(syncedRoute.id, syncedRoute.version, simNowMs, nextJourney.watch_id);
        }
        operationalSyncQueued = true;
      }

      return nextJourney;
    });

    this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action: 'journey_operational_patch',
      targetType: 'pilgrim_journeys',
      targetId: journeyId,
      outcome: 'allowed',
      simTimestampMs: simNowMs,
      metadata: {
        updatedFields: Object.keys(body),
        operationalSyncQueued,
        ...(operationalSyncJobId ? { operationalSyncJobId } : {})
      }
    });

    return { journey: updated, operationalSyncQueued };
  }
}
