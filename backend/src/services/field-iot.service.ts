import { requireRole, type AuthUser } from '../auth/policy.ts';
import type { SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { FieldIoTRepository, type FieldIoTEventRow } from '../repositories/field-iot.repository.ts';
import type { AuditService } from './audit.service.ts';
import type { JourneyAlertService } from './journey-alert.service.ts';

const VALID_EVENT_TYPES = new Set<FieldIoTEventRow['event_type']>([
  'stage_summary',
  'guide_referral',
  'ritual_sequence_conflict',
  'confirmation_reversal_notice',
  'operational_sync_ack'
]);

const FORBIDDEN_WIRE_KEYS = new Set([
  'name',
  'passport',
  'passportid',
  'externalrefid',
  'rawaudio',
  'voice',
  'audiobase64',
  'audio',
  'medical',
  'bloodtype',
  'chronicillnesses',
  'transcript',
  'conversation'
]);

function containsForbiddenKey(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenKey(item);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_WIRE_KEYS.has(k.toLowerCase())) {
      return k;
    }
    const nested = containsForbiddenKey(v);
    if (nested) return nested;
  }
  return null;
}

export class FieldIoTService {
  private readonly db: SqliteDb;
  readonly repo: FieldIoTRepository;
  private readonly audit: AuditService;
  private readonly journeyAlertService: JourneyAlertService;

  constructor(db: SqliteDb, audit: AuditService, journeyAlertService: JourneyAlertService) {
    this.db = db;
    this.repo = new FieldIoTRepository(db);
    this.audit = audit;
    this.journeyAlertService = journeyAlertService;
  }

  ingestUplink(
    rawBody: unknown,
    user: AuthUser | null,
    simNowMs: number,
    watchSession?: { watchId: string; codeId: string }
  ) {
    if (user) {
      requireRole(
        user,
        ['operations_room_operator', 'system_admin'],
        this.audit,
        simNowMs,
        'field_iot_uplink',
        'field_iot_events'
      );
    } else if (!watchSession) {
      throw Errors.unauthorized();
    }
    // A null user means the server already verified a watch-scoped session for this watch.
    const actorUserId = user?.id ?? null;
    const actorRole = user?.role ?? 'watch_device';
    const actorHotelId = user?.hotelId ?? null;

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw Errors.validation('Field IoT payload must be a JSON object', 'يجب أن تكون حزمة إنترنت الأشياء كائن JSON');
    }
    const body = rawBody as Record<string, unknown>;
    const watchId = typeof body.watchId === 'string' ? body.watchId.trim() : '';
    const clientEventId = typeof body.clientEventId === 'string' ? body.clientEventId.trim() : '';
    const stateEpoch = body.stateEpoch;
    const eventType = body.eventType as FieldIoTEventRow['event_type'];
    const simTimestampMs = typeof body.simTimestampMs === 'number' && Number.isFinite(body.simTimestampMs)
      ? body.simTimestampMs
      : simNowMs;
    const compactPayload =
      body.compactPayload && typeof body.compactPayload === 'object' && !Array.isArray(body.compactPayload)
        ? (body.compactPayload as Record<string, unknown>)
        : {};

    if (!watchId || !clientEventId) {
      throw Errors.validation('watchId and clientEventId are required', 'معرف الساعة ومعرف الحدث مطلوبان');
    }
    if (typeof stateEpoch !== 'number' || !Number.isInteger(stateEpoch) || stateEpoch < 1) {
      throw Errors.validation('Valid integer stateEpoch is required', 'رقم epoch صالح مطلوب');
    }
    if (!VALID_EVENT_TYPES.has(eventType)) {
      throw Errors.validation('Invalid Field IoT eventType', 'نوع حدث إنترنت الأشياء غير صالح');
    }

    // Strict local-first privacy gate: reject direct PII & raw voice on wire (D-050, SC-008)
    const forbiddenKey = containsForbiddenKey(body);
    if (forbiddenKey) {
      throw Errors.validation(
        `Forbidden PII or raw audio field '${forbiddenKey}' rejected on Field IoT wire`,
        `تم رفض حقل محظور (${forbiddenKey}) على قناة إنترنت الأشياء`,
        { forbiddenKey }
      );
    }

    const watch = this.db
      .prepare('SELECT id, state_epoch, pool_status, current_hotel_id, kept_by_pilgrim_id FROM watches WHERE id = ?')
      .get(watchId) as {
      id: string;
      state_epoch: number;
      pool_status: string;
      current_hotel_id: string | null;
      kept_by_pilgrim_id: string | null;
    } | undefined;
    if (!watch) throw Errors.notFound('Watch not found', 'الساعة غير موجودة');

    if (stateEpoch !== Number(watch.state_epoch)) {
      throw Errors.conflictStaleEpoch(Number(watch.state_epoch), stateEpoch);
    }

    // Server-side resolution ONLY (never sent on wire) -> pseudonymous_on_wire_server_identifiable
    const activeJourney = this.db
      .prepare("SELECT id, pilgrim_id, hotel_id, group_id, hotel_view_active FROM pilgrim_journeys WHERE watch_id = ? AND status IN ('provisioned', 'active') LIMIT 1")
      .get(watchId) as { id: string; pilgrim_id: string; hotel_id: string | null; group_id: string; hotel_view_active: number } | undefined;

    if ('journeyId' in compactPayload && compactPayload.journeyId !== undefined && compactPayload.journeyId !== null) {
      if (typeof compactPayload.journeyId !== 'string' || !compactPayload.journeyId.trim()) {
        throw Errors.validation('Invalid journeyId', 'معرف الرحلة غير صالح');
      }
      const requestedId = compactPayload.journeyId.trim();
      const requestedJourney = this.db
        .prepare('SELECT id, watch_id, pilgrim_id, hotel_id, group_id, status, hotel_view_active FROM pilgrim_journeys WHERE id = ?')
        .get(requestedId) as {
        id: string;
        watch_id: string;
        pilgrim_id: string;
        hotel_id: string | null;
        group_id: string;
        status: string;
        hotel_view_active: number;
      } | undefined;

      if (!requestedJourney) {
        throw Errors.notFound('Journey not found', 'الرحلة غير موجودة');
      }

      const denyJourney = (reason: string, messageEn: string, messageAr: string): never => {
        this.audit.log({
          actorUserId,
          actorRole,
          actorHotelId,
          action: 'field_iot_uplink',
          targetType: 'pilgrim_journeys',
          targetId: requestedId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason, watchId }
        });
        throw Errors.forbidden(messageEn, messageAr);
      };

      if (requestedJourney.watch_id !== watchId) {
        denyJourney(
          'journey_watch_mismatch',
          'Journey does not belong to the reporting watch',
          'الرحلة لا تخص الساعة المرسلة'
        );
      }
      if (requestedJourney.status === 'anonymized') {
        denyJourney(
          'journey_anonymized',
          'Journey has been anonymized and cannot accept updates',
          'الرحلة مجهّلة الهوية ولا يمكن تحديثها'
        );
      }
      if (requestedJourney.status !== 'provisioned' && requestedJourney.status !== 'active') {
        this.audit.log({
          actorUserId,
          actorRole,
          actorHotelId,
          action: 'field_iot_uplink',
          targetType: 'pilgrim_journeys',
          targetId: requestedId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'journey_not_active', status: requestedJourney.status, watchId }
        });
        throw Errors.validation('Journey is not active', 'الرحلة غير نشطة');
      }

      const journeyPilgrim = this.db
        .prepare('SELECT id, is_anonymized FROM pilgrims WHERE id = ?')
        .get(requestedJourney.pilgrim_id) as { id: string; is_anonymized: number } | undefined;
      if (!journeyPilgrim || journeyPilgrim.is_anonymized === 1) {
        denyJourney(
          'pilgrim_anonymized',
          'Pilgrim record is anonymized',
          'سجل الحاج مجهّل الهوية'
        );
      }
      if (requestedJourney.hotel_id !== watch.current_hotel_id) {
        denyJourney(
          'journey_hotel_mismatch',
          'Journey hotel does not match reporting watch hotel',
          'فندق الرحلة لا يطابق فندق الساعة'
        );
      }
      if (watch.pool_status === 'assigned') {
        const activeAssign = this.db
          .prepare('SELECT pilgrim_id FROM watch_pilgrim_assignments WHERE watch_id = ? AND ended_at_sim_ms IS NULL LIMIT 1')
          .get(watchId) as { pilgrim_id: string } | undefined;
        if (!activeAssign || activeAssign.pilgrim_id !== requestedJourney.pilgrim_id) {
          denyJourney(
            'journey_pilgrim_mismatch',
            'Journey pilgrim does not match active watch assignment',
            'حاج الرحلة لا يطابق الإسناد النشط للساعة'
          );
        }
      }
    }

    let validatedActiveJourney = activeJourney;
    if (validatedActiveJourney) {
      const pRow = this.db
        .prepare('SELECT is_anonymized FROM pilgrims WHERE id = ?')
        .get(validatedActiveJourney.pilgrim_id) as { is_anonymized: number } | undefined;
      if (!pRow || pRow.is_anonymized === 1) {
        validatedActiveJourney = undefined;
      }
    }

    let validatedKeptPilgrimId: string | null = null;
    if (!validatedActiveJourney && watch.kept_by_pilgrim_id) {
      const keptRow = this.db
        .prepare('SELECT id, is_anonymized FROM pilgrims WHERE id = ?')
        .get(watch.kept_by_pilgrim_id) as { id: string; is_anonymized: number } | undefined;
      if (keptRow && keptRow.is_anonymized === 0) {
        validatedKeptPilgrimId = keptRow.id;
      }
    }

    const journeyId = validatedActiveJourney?.id ?? null;
    const pilgrimId = validatedActiveJourney?.pilgrim_id ?? validatedKeptPilgrimId;

    const { inserted, row } = this.repo.insert({
      watchId,
      journeyId,
      pilgrimId,
      clientEventId,
      stateEpoch,
      eventType,
      compactPayload,
      simTimestampMs
    });

    let journeyAlertId: string | null = null;
    if (inserted) {
      // Update minimized stage summary if supplied
      if (eventType === 'stage_summary' && journeyId && typeof compactPayload.stageCode === 'string') {
        this.db
          .prepare("UPDATE pilgrim_journeys SET current_stage_summary = ?, updated_at = ? WHERE id = ? AND watch_id = ? AND status IN ('provisioned', 'active')")
          .run(compactPayload.stageCode, new Date().toISOString(), journeyId, watchId);
      }

      // Q1 / FR-005: Record immutable server-side audit event for bounded confirmation reversal notices (zero PII)
      if (eventType === 'confirmation_reversal_notice') {
        this.audit.log({
          actorUserId,
          actorRole,
          actorHotelId,
          action: 'ritual_confirmation_reversed',
          targetType: 'pilgrim_journeys',
          targetId: journeyId ?? watchId,
          outcome: 'allowed',
          simTimestampMs: simNowMs,
          metadata: {
            watchId,
            journeyId,
            stageCode: typeof compactPayload.stageCode === 'string' ? compactPayload.stageCode : null
          }
        });
      }

      if ((eventType === 'guide_referral' || eventType === 'ritual_sequence_conflict') && pilgrimId) {
        const pilgrim = this.db
          .prepare('SELECT group_id FROM pilgrims WHERE id = ?')
          .get(pilgrimId) as { group_id: string } | undefined;
        const groupId = validatedActiveJourney?.group_id ?? pilgrim?.group_id ?? 'G-1';
        const stageCode = typeof compactPayload.stageCode === 'string' ? compactPayload.stageCode : 'unspecified';
        const isGuide = eventType === 'guide_referral';

        const alert = this.journeyAlertService.openAlert({
          type: eventType,
          watchId,
          journeyId,
          pilgrimId,
          hotelId: validatedActiveJourney ? validatedActiveJourney.hotel_id : null,
          hotelViewActive: validatedActiveJourney ? validatedActiveJourney.hotel_view_active : 0,
          groupId,
          compactSummaryEn: isGuide
            ? `Guide referral requested (stage: ${stageCode})`
            : `Possible ritual sequence conflict (stage: ${stageCode})`,
          compactSummaryAr: isGuide
            ? `طلب تحويل إلى مرشد مخوّل (المرحلة: ${stageCode})`
            : `احتمال تعارض في ترتيب المناسك (المرحلة: ${stageCode})`,
          simNowMs
        });
        journeyAlertId = alert.id;
      }
    }

    return {
      accepted: true,
      deduplicated: !inserted,
      eventId: row.id,
      stateEpoch: Number(watch.state_epoch),
      wirePrivacyClass: 'pseudonymous_on_wire_server_identifiable' as const,
      journeyAlertId
    };
  }
}
