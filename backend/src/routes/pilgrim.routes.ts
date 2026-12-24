import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import { encryptField } from '../crypto/field-crypto.ts';
import { PilgrimRepository } from '../repositories/pilgrim.repository.ts';
import { MedicalRepository } from '../repositories/medical.repository.ts';
import { StayRepository } from '../repositories/stay.repository.ts';
import type { AppContext } from '../context.ts';
import type { CommandService } from '../services/command.service.ts';

export function registerPilgrimRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  commandService: CommandService
): void {
  const pilgrimRepo = new PilgrimRepository(ctx.db, ctx.config.fieldEncKey);
  const medicalRepo = new MedicalRepository(ctx.db, ctx.config.fieldEncKey);
  const stayRepo = new StayRepository(ctx.db);

  app.get('/api/v1/pilgrims', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      [
        'operations_room_operator',
        'system_admin',
        'group_supervisor',
        'hotel_inventory_staff',
        'hotel_operations_staff'
      ],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'pilgrims_list',
      'pilgrim'
    );

    if (user.role === 'hotel_inventory_staff') {
      // Minimal check-in fields only for active hotel_stays (pre-assignment visible, zero GPS/medical)
      const rows = pilgrimRepo.listActiveForHotel(user.hotelId!);
      return {
        pilgrims: rows.map((r) => {
          const b = pilgrimRepo.decryptBasic(r);
          return {
            id: b.id,
            name: b.name,
            group_id: b.group_id,
            room: r.stay_room ?? b.accommodation_room,
            hotel_id: b.hotel_id,
            stay_status: b.stay_status
          };
        })
      };
    }

    if (user.role === 'hotel_operations_staff') {
      const rows = pilgrimRepo.listActiveForHotel(user.hotelId!);
      return {
        pilgrims: rows.map((r) => {
          const b = pilgrimRepo.decryptBasic(r);
          return {
            id: b.id,
            name: b.name,
            group_id: b.group_id,
            room: r.stay_room ?? b.accommodation_room,
            hotel_id: b.hotel_id,
            stay_status: b.stay_status
          };
        })
      };
    }

    if (user.role === 'group_supervisor') {
      const rows = pilgrimRepo.listForGroups(user.groupIds);
      return { pilgrims: rows.map((r) => pilgrimRepo.decryptBasic(r)) };
    }

    // OPS and ADM (zero medical fields returned here!)
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'pilgrims_list', targetType: 'pilgrim', outcome: 'allowed',
      sensitiveDataAccessed: true, simTimestampMs: ctx.clockService.nowMs()
    });
    return { pilgrims: pilgrimRepo.listAll().map((r) => pilgrimRepo.decryptBasic(r)) };
  });

  app.post('/api/v1/pilgrims', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'pilgrim_create', 'pilgrim');
    const body = (request.body ?? {}) as {
      id?: string;
      name?: string;
      passport_id?: string;
      external_ref_id?: string;
      group_id?: string;
      hotel_id?: string;
      room?: string;
      camp?: string;
      tent?: string;
    };
    if (!body.name || !body.group_id) {
      throw Errors.validation('name and group_id are required', 'الاسم والمجموعة مطلوبان');
    }
    const id = body.id || `P-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date().toISOString();
    const simNow = ctx.clockService.nowMs();
    ctx.db
      .prepare(`
        INSERT INTO pilgrims (
          id, name_enc, passport_id_enc, external_ref_id_enc, group_id,
          accommodation_room, accommodation_camp, accommodation_tent,
          is_anonymized, created_at_sim_ms, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `)
      .run(
        id,
        encryptField(body.name, ctx.config.fieldEncKey),
        encryptField(body.passport_id ?? null, ctx.config.fieldEncKey),
        encryptField(body.external_ref_id ?? null, ctx.config.fieldEncKey),
        body.group_id,
        body.room ?? null,
        body.camp ?? null,
        body.tent ?? null,
        simNow,
        now,
        now
      );
    ctx.db
      .prepare('INSERT INTO pilgrim_medical_profiles (pilgrim_id, consent_granted, updated_at) VALUES (?, 0, ?)')
      .run(id, now);
    if (body.hotel_id) {
      stayRepo.createActiveStay({
        id: `STAY-${id}`,
        pilgrimId: id,
        hotelId: body.hotel_id,
        room: body.room ?? null,
        simNowMs: simNow
      });
    }
    return { pilgrim: pilgrimRepo.decryptBasic(pilgrimRepo.findById(id)!) };
  });

  app.patch('/api/v1/pilgrims/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['system_admin', 'operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'pilgrim_update',
      'pilgrim',
      id
    );
    const existing = pilgrimRepo.findById(id);
    if (!existing) throw Errors.notFound('Pilgrim not found', 'الحاج غير موجود');
    const body = (request.body ?? {}) as { room?: string; camp?: string; tent?: string; external_ref_id?: string };
    ctx.db
      .prepare(`
        UPDATE pilgrims SET
          accommodation_room = ?, accommodation_camp = ?, accommodation_tent = ?,
          external_ref_id_enc = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(
        body.room ?? (existing.accommodation_room as string | null),
        body.camp ?? (existing.accommodation_camp as string | null),
        body.tent ?? (existing.accommodation_tent as string | null),
        body.external_ref_id !== undefined
          ? encryptField(body.external_ref_id, ctx.config.fieldEncKey)
          : (existing.external_ref_id_enc as string | null),
        new Date().toISOString(),
        id
      );
    return { pilgrim: pilgrimRepo.decryptBasic(pilgrimRepo.findById(id)!) };
  });

  // Strictly OPS ONLY (D-038): GS, ADM (even pseudonymized), MV, HIS, HOS receive 403
  app.get('/api/v1/pilgrims/:id/tracks', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'pilgrim_tracks_read',
      'pilgrim',
      id
    );
    const p = pilgrimRepo.findById(id);
    if (!p) throw Errors.notFound('Pilgrim not found', 'الحاج غير موجود');
    const tracks = commandService.telemetryRepo.listByPilgrimId(id);
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'pilgrim_tracks_read', targetType: 'pilgrim', targetId: id,
      outcome: 'allowed', sensitiveDataAccessed: p.is_anonymized === 0,
      simTimestampMs: ctx.clockService.nowMs(), metadata: { count: tracks.length }
    });
    return { pilgrimId: id, isAnonymized: p.is_anonymized === 1, tracks };
  });

  // Strictly OPS ONLY + consent_granted = 1 (D-026, D-037)
  app.get('/api/v1/pilgrims/:id/medical', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'pilgrim_medical_read',
      'pilgrim_medical_profiles',
      id
    );
    const med = medicalRepo.readDecryptedForOps(id);
    if (!med) throw Errors.notFound('Medical profile not found', 'الملف الطبي غير موجود');
    if (!med.consentGranted) {
      throw Errors.forbidden('Pilgrim consent has not been granted for medical fields', 'لم تُمنح موافقة الحاج للبيانات الطبية');
    }
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'pilgrim_medical_read', targetType: 'pilgrim_medical_profiles', targetId: id,
      outcome: 'allowed', sensitiveDataAccessed: true, simTimestampMs: ctx.clockService.nowMs()
    });
    return { medical: med };
  });

  // Strictly OPS ONLY + consent_granted = 1 (D-037)
  app.put('/api/v1/pilgrims/:id/medical', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(
      user,
      ['operations_room_operator'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'pilgrim_medical_write',
      'pilgrim_medical_profiles',
      id
    );
    const row = medicalRepo.getRow(id);
    if (!row) throw Errors.notFound('Medical profile not found', 'الملف الطبي غير موجود');
    if (row.consent_granted !== 1) {
      throw Errors.conflictOpenAlert('Cannot write medical values without active consent', 'لا يمكن إدخال بيانات طبية بدون موافقة فعّالة');
    }
    const body = (request.body ?? {}) as { bloodType?: string | null; chronicIllnesses?: string | null };
    medicalRepo.upsertValuesForOps(id, body.bloodType ?? null, body.chronicIllnesses ?? null);
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'pilgrim_medical_write', targetType: 'pilgrim_medical_profiles', targetId: id,
      outcome: 'allowed', sensitiveDataAccessed: true, simTimestampMs: ctx.clockService.nowMs(),
      metadata: { updated: true } // zero plaintext medical values
    });
    return { medical: medicalRepo.readDecryptedForOps(id) };
  });
}
