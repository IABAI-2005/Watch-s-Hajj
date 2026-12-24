import type { SqliteDb } from '../db/client.ts';

export interface PilgrimJourneyRow {
  id: string;
  pilgrim_id: string;
  watch_id: string;
  hotel_id: string | null;
  hotel_stay_id: string | null;
  group_id: string;
  template_id: string;
  pathway_type: 'umrah' | 'hajj_tamattu' | 'hajj_qiran' | 'hajj_ifrad';
  ritual_package_id: string;
  assigned_route_id: string | null;
  assigned_assembly_point_id: string | null;
  pref_locale: 'ar' | 'en';
  pref_volume_pct: number;
  pref_default_visual_mode: 'simple_primary' | 'high_contrast';
  status: 'provisioned' | 'active' | 'ended_return' | 'kept_detached' | 'anonymized';
  current_stage_summary: string | null;
  hotel_view_active: number;
  started_at_sim_ms: number;
  ended_at_sim_ms: number | null;
  created_at: string;
  updated_at: string;
}

export class JourneyRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  findById(id: string): PilgrimJourneyRow | undefined {
    return this.db
      .prepare('SELECT * FROM pilgrim_journeys WHERE id = ?')
      .get(id) as PilgrimJourneyRow | undefined;
  }

  findActiveByWatch(watchId: string): PilgrimJourneyRow | undefined {
    return this.db
      .prepare(`
        SELECT * FROM pilgrim_journeys
        WHERE watch_id = ? AND status IN ('provisioned', 'active')
        LIMIT 1
      `)
      .get(watchId) as PilgrimJourneyRow | undefined;
  }

  create(input: {
    id: string;
    pilgrimId: string;
    watchId: string;
    hotelId: string | null;
    hotelStayId: string | null;
    groupId: string;
    templateId: string;
    pathwayType: PilgrimJourneyRow['pathway_type'];
    ritualPackageId: string;
    assignedRouteId: string | null;
    assignedAssemblyPointId: string | null;
    prefLocale: 'ar' | 'en';
    prefVolumePct: number;
    prefDefaultVisualMode: 'simple_primary' | 'high_contrast';
    status: PilgrimJourneyRow['status'];
    currentStageSummary: string | null;
    hotelViewActive: number;
    startedAtSimMs: number;
  }): PilgrimJourneyRow {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO pilgrim_journeys (
          id, pilgrim_id, watch_id, hotel_id, hotel_stay_id, group_id,
          template_id, pathway_type, ritual_package_id,
          assigned_route_id, assigned_assembly_point_id,
          pref_locale, pref_volume_pct, pref_default_visual_mode,
          status, current_stage_summary, hotel_view_active,
          started_at_sim_ms, ended_at_sim_ms, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `)
      .run(
        input.id,
        input.pilgrimId,
        input.watchId,
        input.hotelId,
        input.hotelStayId,
        input.groupId,
        input.templateId,
        input.pathwayType,
        input.ritualPackageId,
        input.assignedRouteId,
        input.assignedAssemblyPointId,
        input.prefLocale,
        input.prefVolumePct,
        input.prefDefaultVisualMode,
        input.status,
        input.currentStageSummary,
        input.hotelViewActive,
        input.startedAtSimMs,
        now,
        now
      );
    return this.findById(input.id)!;
  }

  /**
   * OPS sees all journeys using LEFT JOIN so detached `kept_detached` records remain visible.
   */
  listAllForOps(): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT pj.id, pj.pilgrim_id, pj.watch_id, pj.hotel_id, pj.group_id,
               pj.template_id, pj.pathway_type, pj.ritual_package_id,
               pj.assigned_route_id, pj.assigned_assembly_point_id,
               pj.pref_locale, pj.pref_volume_pct, pj.pref_default_visual_mode,
               pj.status, pj.current_stage_summary, pj.hotel_view_active,
               pj.started_at_sim_ms, pj.ended_at_sim_ms, pj.updated_at,
               w.pool_status AS watch_pool_status
        FROM pilgrim_journeys pj
        LEFT JOIN hotel_stays hs ON hs.id = pj.hotel_stay_id
        LEFT JOIN watches w ON w.id = pj.watch_id
        ORDER BY pj.started_at_sim_ms DESC
      `)
      .all() as Array<Record<string, unknown>>;
  }

  /**
   * GS sees minimized journey summaries for assigned groups using LEFT JOIN (keeps detached Keep-the-Watch visible).
   */
  listForGroups(groupIds: string[]): Array<Record<string, unknown>> {
    if (groupIds.length === 0) return [];
    const placeholders = groupIds.map(() => '?').join(', ');
    return this.db
      .prepare(`
        SELECT pj.id, pj.pilgrim_id, pj.watch_id, pj.group_id,
               pj.pathway_type, pj.assigned_route_id, pj.assigned_assembly_point_id,
               pj.pref_locale, pj.status, pj.current_stage_summary,
               pj.started_at_sim_ms, pj.ended_at_sim_ms, pj.updated_at,
               w.pool_status AS watch_pool_status
        FROM pilgrim_journeys pj
        LEFT JOIN hotel_stays hs ON hs.id = pj.hotel_stay_id
        LEFT JOIN watches w ON w.id = pj.watch_id
        WHERE pj.group_id IN (${placeholders})
        ORDER BY pj.started_at_sim_ms DESC
      `)
      .all(...groupIds) as Array<Record<string, unknown>>;
  }

  /**
   * HOS sees strictly own-hotel active stays ONLY (hotel_stays.hotel_view_active = 1 AND pj.hotel_view_active = 1).
   */
  listActiveForHotel(hotelId: string): Array<Record<string, unknown>> {
    return this.db
      .prepare(`
        SELECT pj.id, pj.pilgrim_id, pj.watch_id, pj.hotel_id, pj.group_id,
               pj.pathway_type, pj.assigned_route_id, pj.assigned_assembly_point_id,
               pj.pref_locale, pj.pref_volume_pct, pj.pref_default_visual_mode,
               pj.status, pj.current_stage_summary, pj.hotel_view_active,
               pj.started_at_sim_ms, pj.updated_at
        FROM pilgrim_journeys pj
        INNER JOIN hotel_stays hs ON hs.id = pj.hotel_stay_id
        WHERE pj.hotel_id = ?
          AND pj.hotel_view_active = 1
          AND hs.hotel_view_active = 1
          AND hs.status = 'active'
          AND pj.status IN ('provisioned', 'active')
        ORDER BY pj.started_at_sim_ms DESC
      `)
      .all(hotelId) as Array<Record<string, unknown>>;
  }

  updateOperationalFields(
    id: string,
    patch: {
      assignedRouteId?: string | null;
      assignedAssemblyPointId?: string | null;
      prefLocale?: 'ar' | 'en';
      prefVolumePct?: number;
      prefDefaultVisualMode?: 'simple_primary' | 'high_contrast';
    }
  ): PilgrimJourneyRow | undefined {
    const current = this.findById(id);
    if (!current) return undefined;
    this.db
      .prepare(`
        UPDATE pilgrim_journeys
        SET assigned_route_id = ?,
            assigned_assembly_point_id = ?,
            pref_locale = ?,
            pref_volume_pct = ?,
            pref_default_visual_mode = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.assignedRouteId !== undefined ? patch.assignedRouteId : current.assigned_route_id,
        patch.assignedAssemblyPointId !== undefined
          ? patch.assignedAssemblyPointId
          : current.assigned_assembly_point_id,
        patch.prefLocale ?? current.pref_locale,
        patch.prefVolumePct ?? current.pref_volume_pct,
        patch.prefDefaultVisualMode ?? current.pref_default_visual_mode,
        new Date().toISOString(),
        id
      );
    return this.findById(id);
  }
}
