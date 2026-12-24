import type { SqliteDb } from '../db/client.ts';

/**
 * Strictly PII-FREE aggregate daily operational metrics for MV / OPS / ADM (D-006, D-016).
 */
export class ReportService {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  getDailySummary() {
    const activePilgrims = (this.db.prepare('SELECT COUNT(*) as c FROM pilgrims WHERE is_anonymized = 0').get() as { c: number }).c;
    const totalWatches = (this.db.prepare('SELECT COUNT(*) as c FROM watches').get() as { c: number }).c;
    const offlineWatches = (this.db.prepare("SELECT COUNT(*) as c FROM watches WHERE connection_status = 'offline'").get() as { c: number }).c;
    const lowBatteryWatches = (this.db.prepare('SELECT COUNT(*) as c FROM watches WHERE battery_pct <= 20').get() as { c: number }).c;
    const sosCount = (this.db.prepare("SELECT COUNT(*) as c FROM alerts WHERE type = 'sos'").get() as { c: number }).c;
    const offRouteCount = (this.db.prepare("SELECT COUNT(*) as c FROM alerts WHERE type = 'off_route'").get() as { c: number }).c;
    const falseAlarmCount = (this.db.prepare("SELECT COUNT(*) as c FROM alerts WHERE status = 'false_alarm'").get() as { c: number }).c;
    const escalatedCount = (this.db.prepare('SELECT COUNT(*) as c FROM alerts WHERE escalated_sim_ms IS NOT NULL').get() as { c: number }).c;
    const avgRow = this.db
      .prepare('SELECT AVG(acknowledged_sim_ms - opened_sim_ms) as avg_ms FROM alerts WHERE acknowledged_sim_ms IS NOT NULL')
      .get() as { avg_ms: number | null };

    return {
      generatedAt: new Date().toISOString(),
      activePilgrims,
      totalWatches,
      offlineWatches,
      lowBatteryWatches,
      sosCount,
      offRouteCount,
      falseAlarmCount,
      escalatedCount,
      avgResponseSeconds: avgRow.avg_ms !== null ? Math.round(avgRow.avg_ms / 1000) : null
    };
  }

  exportDailyCsv(): string {
    const s = this.getDailySummary();
    const rows = [
      ['metric', 'value'],
      ['generated_at', s.generatedAt],
      ['active_pilgrims', s.activePilgrims],
      ['total_watches', s.totalWatches],
      ['offline_watches', s.offlineWatches],
      ['low_battery_watches', s.lowBatteryWatches],
      ['sos_count', s.sosCount],
      ['off_route_count', s.offRouteCount],
      ['false_alarm_count', s.falseAlarmCount],
      ['escalated_count', s.escalatedCount],
      ['avg_response_seconds', s.avgResponseSeconds ?? '']
    ];
    return rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
  }
}
