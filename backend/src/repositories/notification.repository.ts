import type { SqliteDb } from '../db/client.ts';

export class NotificationRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  /**
   * Inserts simulated SMS/Push/Voice dispatch record.
   * STRICT NON-MEDICAL INVARIANT: messageEn/messageAr MUST NEVER contain blood_type,
   * chronic_illnesses, or decrypted passport numbers.
   */
  logDispatch(input: {
    alertId: string;
    channel: 'sms' | 'push' | 'voice';
    recipientRole: string;
    recipientUserId?: string | null;
    templateKey: string;
    messageEn: string;
    messageAr: string;
    simNowMs: number;
  }): void {
    this.db
      .prepare(`
        INSERT INTO notification_logs (
          alert_id, channel, recipient_role, recipient_user_id, template_key,
          message_en, message_ar, sim_timestamp_ms, wall_timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.alertId,
        input.channel,
        input.recipientRole,
        input.recipientUserId ?? null,
        input.templateKey,
        input.messageEn,
        input.messageAr,
        input.simNowMs,
        new Date().toISOString()
      );
  }

  listAll(limit = 200): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT n.*, a.type as alert_type, a.hotel_id, a.group_id
        FROM notification_logs n
        JOIN alerts a ON a.id = n.alert_id
        LEFT JOIN hotels h ON h.id = a.hotel_id
        ORDER BY n.id DESC
        LIMIT ?
      `)
      .all(limit) as Array<Record<string, unknown>>;
  }

  listForGroups(groupIds: string[], limit = 200): Array<Record<string, unknown>> {
    if (groupIds.length === 0) return [];
    const ph = groupIds.map(() => '?').join(',');
    return this.db
      .prepare(`
        SELECT n.*, a.type as alert_type, a.hotel_id, a.group_id
        FROM notification_logs n
        JOIN alerts a ON a.id = n.alert_id
        WHERE a.group_id IN (${ph})
        ORDER BY n.id DESC
        LIMIT ?
      `)
      .all(...groupIds, limit) as Array<Record<string, unknown>>;
  }

  listForHotel(hotelId: string, limit = 200): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT n.*, a.type as alert_type, a.hotel_id, a.group_id
        FROM notification_logs n
        JOIN alerts a ON a.id = n.alert_id
        JOIN hotel_stays hs ON hs.pilgrim_id = a.pilgrim_id
          AND hs.hotel_id = ? AND hs.hotel_view_active = 1
        WHERE a.hotel_id = ?
        ORDER BY n.id DESC
        LIMIT ?
      `)
      .all(hotelId, hotelId, limit) as Array<Record<string, unknown>>;
  }
}
