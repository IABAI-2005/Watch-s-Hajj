import crypto from 'node:crypto';
import type { WatchCommand } from '@spw/watch-core';
import type { SqliteDb } from '../db/client.ts';

export interface WatchCommandRow {
  id: string;
  watch_id: string;
  command_type: WatchCommand['type'];
  payload_json: string;
  status: 'queued' | 'delivered' | 'acknowledged' | 'failed';
  result: 'applied' | 'rejected' | null;
  issued_by_user_id: string;
  issued_by_role: string;
  created_sim_ms: number;
  delivered_sim_ms: number | null;
  acked_sim_ms: number | null;
}

export class CommandRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  enqueue(input: {
    watchId: string;
    commandType: WatchCommand['type'];
    payload: Omit<WatchCommand, 'id' | 'type' | 'issuedSimMs'>;
    issuedByUserId: string;
    issuedByRole: string;
    createdSimMs: number;
  }): WatchCommandRow {
    const id = `CMD-${crypto.randomUUID().slice(0, 8)}`;
    const payloadJson = JSON.stringify(input.payload);
    this.db
      .prepare(`
        INSERT INTO watch_commands (
          id, watch_id, command_type, payload_json, status, result,
          issued_by_user_id, issued_by_role, created_sim_ms, delivered_sim_ms, acked_sim_ms
        ) VALUES (?, ?, ?, ?, 'queued', NULL, ?, ?, ?, NULL, NULL)
      `)
      .run(id, input.watchId, input.commandType, payloadJson, input.issuedByUserId, input.issuedByRole, input.createdSimMs);
    return this.db.prepare('SELECT * FROM watch_commands WHERE id = ?').get(id) as unknown as WatchCommandRow;
  }

  pullAndMarkDelivered(watchId: string, simNowMs: number): WatchCommand[] {
    const rows = this.db
      .prepare("SELECT * FROM watch_commands WHERE watch_id = ? AND status = 'queued' ORDER BY created_sim_ms ASC")
      .all(watchId) as unknown as WatchCommandRow[];
    if (rows.length === 0) return [];
    const upd = this.db.prepare(
      "UPDATE watch_commands SET status = 'delivered', delivered_sim_ms = ? WHERE id = ?"
    );
    return rows.map((r) => {
      upd.run(simNowMs, r.id);
      const payload = JSON.parse(r.payload_json) as Omit<WatchCommand, 'id' | 'type' | 'issuedSimMs'>;
      return {
        id: r.id,
        type: r.command_type,
        ...payload,
        issuedSimMs: r.created_sim_ms
      };
    });
  }

  acknowledge(commandId: string, watchId: string, result: 'applied' | 'rejected', simNowMs: number): boolean {
    const res = this.db
      .prepare(`
        UPDATE watch_commands
        SET status = 'acknowledged', result = ?, acked_sim_ms = ?
        WHERE id = ? AND watch_id = ?
      `)
      .run(result, simNowMs, commandId, watchId);
    return Number(res.changes) > 0;
  }

  listByWatch(watchId: string, onlyRouteSync = false): WatchCommandRow[] {
    if (onlyRouteSync) {
      return this.db
        .prepare("SELECT * FROM watch_commands WHERE watch_id = ? AND command_type = 'route_sync' ORDER BY created_sim_ms DESC")
        .all(watchId) as unknown as WatchCommandRow[];
    }
    return this.db
      .prepare('SELECT * FROM watch_commands WHERE watch_id = ? ORDER BY created_sim_ms DESC')
      .all(watchId) as unknown as WatchCommandRow[];
  }
}
