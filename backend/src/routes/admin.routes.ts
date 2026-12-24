import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { requireRole, type UserRole } from '../auth/policy.ts';
import { Errors } from '../http/errors.ts';
import { hashPassword } from '../crypto/password.ts';
import type { AppContext } from '../context.ts';
import type { PdplService } from '../services/pdpl.service.ts';
import type { ReportService } from '../services/report.service.ts';

const VALID_ROLES: UserRole[] = [
  'group_supervisor',
  'operations_room_operator',
  'system_admin',
  'ministry_viewer',
  'hotel_inventory_staff',
  'hotel_operations_staff'
];

export function registerAdminRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  pdplService: PdplService,
  reportService: ReportService
): void {
  // Users management (ADM only)
  app.get('/api/v1/users', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'users_list', 'user');
    const rows = ctx.db
      .prepare('SELECT id, username, display_name, role, hotel_id, locale, is_active, created_at FROM users ORDER BY id ASC')
      .all();
    return { users: rows };
  });

  app.post('/api/v1/users', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'user_create', 'user');
    const body = (request.body ?? {}) as {
      username?: string;
      display_name?: string;
      password?: string;
      role?: UserRole;
      hotel_id?: string | null;
      locale?: 'en' | 'ar';
    };
    if (!body.username || !body.display_name || !body.password || !body.role || !VALID_ROLES.includes(body.role)) {
      throw Errors.validation('Valid username, display_name, password, and role (6-role model) are required', 'بيانات المستخدم غير صالحة');
    }
    const isHotel = body.role === 'hotel_inventory_staff' || body.role === 'hotel_operations_staff';
    if (isHotel && !body.hotel_id) {
      throw Errors.validation('hotel_id is required for hotel roles', 'معرف الفندق مطلوب لأدوار الفنادق');
    }
    if (!isHotel && body.hotel_id) {
      throw Errors.validation('hotel_id must be NULL for non-hotel roles', 'يجب أن يكون معرف الفندق فارغاً لغير أدوار الفنادق');
    }
    const id = `U-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    ctx.db
      .prepare(`
        INSERT INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
      `)
      .run(id, body.username, body.display_name, hashPassword(body.password), body.role, isHotel ? (body.hotel_id ?? null) : null, body.locale ?? 'en', new Date().toISOString());
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'user_create', targetType: 'user', targetId: id,
      outcome: 'allowed', simTimestampMs: ctx.clockService.nowMs(), metadata: { role: body.role }
    });
    return { user: ctx.db.prepare('SELECT id, username, display_name, role, hotel_id, locale, is_active FROM users WHERE id = ?').get(id) };
  });

  app.patch('/api/v1/users/:id', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'user_update', 'user', id);
    const body = (request.body ?? {}) as { is_active?: boolean; display_name?: string };
    const existing = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) throw Errors.notFound('User not found', 'المستخدم غير موجود');
    ctx.db
      .prepare('UPDATE users SET is_active = ?, display_name = ? WHERE id = ?')
      .run(body.is_active !== undefined ? (body.is_active ? 1 : 0) : Number(existing.is_active), body.display_name ?? String(existing.display_name), id);
    return { user: ctx.db.prepare('SELECT id, username, display_name, role, hotel_id, locale, is_active FROM users WHERE id = ?').get(id) };
  });

  // System settings (D-028)
  app.get('/api/v1/settings', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin', 'operations_room_operator'], ctx.auditService, ctx.clockService.nowMs(), 'settings_read', 'system_settings');
    return { settings: ctx.db.prepare('SELECT key, value, updated_by_user_id, updated_at FROM system_settings ORDER BY key ASC').all() };
  });

  app.patch('/api/v1/settings', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'settings_update', 'system_settings');
    const body = (request.body ?? {}) as Record<string, string | number>;
    const now = new Date().toISOString();
    const stmt = ctx.db.prepare(`
      INSERT INTO system_settings (key, value, updated_by_user_id, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by_user_id = excluded.updated_by_user_id, updated_at = excluded.updated_at
    `);
    for (const [k, v] of Object.entries(body)) {
      stmt.run(k, String(v), user.id, now);
    }
    ctx.auditService.log({
      actorUserId: user.id, actorRole: user.role, actorHotelId: null,
      action: 'settings_update', targetType: 'system_settings', outcome: 'allowed',
      simTimestampMs: ctx.clockService.nowMs(), metadata: body
    });
    return { settings: ctx.db.prepare('SELECT key, value, updated_by_user_id, updated_at FROM system_settings ORDER BY key ASC').all() };
  });

  // PDPL endpoints (ADM only)
  app.put('/api/v1/pilgrims/:id/medical/consent', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { consentGranted?: boolean };
    if (typeof body.consentGranted !== 'boolean') {
      throw Errors.validation('consentGranted boolean is required', 'حقل الموافقة مطلوب');
    }
    // Strictly returns ONLY { pilgrimId, consentGranted, consentGrantedAt, consentRevokedAt }
    return pdplService.setConsent(id, body.consentGranted, user, ctx.clockService.nowMs());
  });

  app.post('/api/v1/pdpl/pilgrims/:id/anonymize', async (request) => {
    const user = ctx.requireAuth(request);
    const { id } = request.params as { id: string };
    return pdplService.anonymizePilgrim(id, user, ctx.clockService.nowMs());
  });

  app.get('/api/v1/pdpl/retention-candidates', async (request) => {
    const user = ctx.requireAuth(request);
    return pdplService.getRetentionCandidates(user, ctx.clockService.nowMs());
  });

  // Audit logs (ADM only; CSV export self-logs per D-029)
  app.get('/api/v1/audit-logs', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'audit_logs_read', 'audit_logs');
    const q = (request.query ?? {}) as { action?: string; role?: string; outcome?: string; sensitiveOnly?: string };
    return {
      logs: ctx.auditService.list({
        action: q.action,
        role: q.role,
        outcome: q.outcome,
        sensitiveOnly: q.sensitiveOnly === 'true'
      })
    };
  });

  app.get('/api/v1/audit-logs/export', async (request, reply) => {
    const user = ctx.requireAuth(request);
    requireRole(user, ['system_admin'], ctx.auditService, ctx.clockService.nowMs(), 'audit_logs_export', 'audit_logs');
    const csv = ctx.auditService.exportCsv(
      { userId: user.id, role: user.role, hotelId: user.hotelId },
      ctx.clockService.nowMs()
    );
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="spw-audit-logs.csv"')
      .send(csv);
  });

  // Daily aggregate reports (MV, OPS, ADM — strictly ZERO PII)
  app.get('/api/v1/reports/daily', async (request) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['ministry_viewer', 'operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'reports_daily_read',
      'report'
    );
    return reportService.getDailySummary();
  });

  app.get('/api/v1/reports/daily/export', async (request, reply) => {
    const user = ctx.requireAuth(request);
    requireRole(
      user,
      ['ministry_viewer', 'operations_room_operator', 'system_admin'],
      ctx.auditService,
      ctx.clockService.nowMs(),
      'reports_daily_export',
      'report'
    );
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="spw-daily-report.csv"')
      .send(reportService.exportDailyCsv());
  });
}
