import type { SqliteDb } from '../db/client.ts';

export type AuditOutcome = 'allowed' | 'denied' | 'conflict';

export interface AuditEntryInput {
  actorUserId?: string | null;
  actorRole?: string | null;
  actorHotelId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  outcome: AuditOutcome;
  sensitiveDataAccessed?: boolean;
  metadata?: Record<string, unknown> | null;
  simTimestampMs: number;
}

const SCRUB_KEY_RE = /(blood|chronic|medical|passport|password|secret|token|name_enc|enc$)/i;

function scrubMetadata(meta: Record<string, unknown> | null | undefined): string | null {
  if (!meta) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SCRUB_KEY_RE.test(k)) {
      clean[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      clean[k] = JSON.parse(scrubMetadata(v as Record<string, unknown>) || '{}');
    } else {
      clean[k] = v;
    }
  }
  return JSON.stringify(clean);
}

export class AuditService {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  log(entry: AuditEntryInput): void {
    const stmt = this.db.prepare(`
      INSERT INTO audit_logs (
        actor_user_id, actor_role, actor_hotel_id, action, target_type, target_id,
        outcome, sensitive_data_accessed, metadata_json, sim_timestamp_ms, wall_timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.actorUserId ?? null,
      entry.actorRole ?? null,
      entry.actorHotelId ?? null,
      entry.action,
      entry.targetType ?? null,
      entry.targetId ?? null,
      entry.outcome,
      entry.sensitiveDataAccessed ? 1 : 0,
      scrubMetadata(entry.metadata),
      entry.simTimestampMs,
      new Date().toISOString()
    );
  }

  list(filters: {
    action?: string;
    role?: string;
    outcome?: string;
    sensitiveOnly?: boolean;
    limit?: number;
  } = {}): Array<Record<string, unknown>> {
    const clauses: string[] = [];
    const params: (string | number)[] = [];
    if (filters.action) {
      clauses.push('action = ?');
      params.push(filters.action);
    }
    if (filters.role) {
      clauses.push('actor_role = ?');
      params.push(filters.role);
    }
    if (filters.outcome) {
      clauses.push('outcome = ?');
      params.push(filters.outcome);
    }
    if (filters.sensitiveOnly) {
      clauses.push('sensitive_data_accessed = 1');
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const limit = Math.min(Math.max(filters.limit ?? 500, 1), 5000);
    params.push(limit);
    return this.db
      .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params) as Array<Record<string, unknown>>;
  }

  exportCsv(actor: { userId: string; role: string; hotelId: string | null }, simTimestampMs: number): string {
    const rows = this.list({ limit: 5000 });
    // Self-log every ADM audit export per D-029
    this.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      actorHotelId: actor.hotelId,
      action: 'audit_log_exported',
      targetType: 'audit_logs',
      targetId: 'csv',
      outcome: 'allowed',
      sensitiveDataAccessed: true,
      metadata: { rowCount: rows.length },
      simTimestampMs
    });

    const headers = [
      'id', 'actor_user_id', 'actor_role', 'actor_hotel_id', 'action',
      'target_type', 'target_id', 'outcome', 'sensitive_data_accessed',
      'metadata_json', 'sim_timestamp_ms', 'wall_timestamp'
    ];
    const escape = (v: unknown): string => {
      const s = v === null || v === undefined ? '' : String(v);
      return `"${s.replaceAll('"', '""')}"`;
    };
    return [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))
    ].join('\n');
  }
}
