import type { SqliteDb } from '../db/client.ts';

export interface ProvisioningJobRow {
  id: string;
  watch_id: string;
  hotel_id: string | null;
  journey_id: string | null;
  template_id: string | null;
  ritual_package_id: string;
  channel_mode: string;
  bundle_manifest_json: string;
  status: 'queued' | 'transferring' | 'verified' | 'applied' | 'failed';
  initiated_by_user_id: string;
  initiated_by_role: string;
  created_sim_ms: number;
  completed_sim_ms: number | null;
  failure_reason: string | null;
}

export class ProvisioningRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  createJob(input: {
    id: string;
    watchId: string;
    hotelId: string | null;
    journeyId: string | null;
    templateId: string | null;
    ritualPackageId: string;
    channelMode?: string;
    bundleManifest: Record<string, unknown>;
    status: ProvisioningJobRow['status'];
    initiatedByUserId: string;
    initiatedByRole: string;
    createdSimMs: number;
    completedSimMs?: number | null;
    failureReason?: string | null;
  }): ProvisioningJobRow {
    this.db
      .prepare(`
        INSERT INTO provisioning_jobs (
          id, watch_id, hotel_id, journey_id, template_id, ritual_package_id,
          channel_mode, bundle_manifest_json, status,
          initiated_by_user_id, initiated_by_role, created_sim_ms, completed_sim_ms, failure_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id,
        input.watchId,
        input.hotelId,
        input.journeyId,
        input.templateId,
        input.ritualPackageId,
        input.channelMode ?? 'hotel_provisioning_local',
        JSON.stringify(input.bundleManifest),
        input.status,
        input.initiatedByUserId,
        input.initiatedByRole,
        input.createdSimMs,
        input.completedSimMs ?? null,
        input.failureReason ?? null
      );
    return this.findById(input.id)!;
  }

  updateStatus(
    id: string,
    status: ProvisioningJobRow['status'],
    completedSimMs: number | null = null,
    failureReason: string | null = null
  ): ProvisioningJobRow | undefined {
    this.db
      .prepare('UPDATE provisioning_jobs SET status = ?, completed_sim_ms = ?, failure_reason = ? WHERE id = ?')
      .run(status, completedSimMs, failureReason, id);
    return this.findById(id);
  }

  findById(id: string): ProvisioningJobRow | undefined {
    return this.db
      .prepare('SELECT * FROM provisioning_jobs WHERE id = ?')
      .get(id) as ProvisioningJobRow | undefined;
  }

  listByWatch(watchId: string, hotelIdScope: string | null): ProvisioningJobRow[] {
    if (hotelIdScope) {
      return this.db
        .prepare(`
          SELECT * FROM provisioning_jobs
          WHERE watch_id = ? AND hotel_id = ?
          ORDER BY created_sim_ms DESC, rowid DESC
        `)
        .all(watchId, hotelIdScope) as unknown as ProvisioningJobRow[];
    }
    return this.db
      .prepare(`
        SELECT * FROM provisioning_jobs
        WHERE watch_id = ?
        ORDER BY created_sim_ms DESC, rowid DESC
      `)
      .all(watchId) as unknown as ProvisioningJobRow[];
  }
}
