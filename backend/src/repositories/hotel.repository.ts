import type { SqliteDb } from '../db/client.ts';

export class HotelRepository {
  private readonly db: SqliteDb;

  constructor(db: SqliteDb) {
    this.db = db;
  }

  listAll(): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM hotels ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  }

  findById(id: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM hotels WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  }

  create(input: {
    id: string;
    nameEn: string;
    nameAr: string;
    code: string;
    lat: number | null;
    lon: number | null;
    tier1RoutingMode: string;
    caps: [number, number, number, number, number];
  }): Record<string, unknown> {
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO hotels (
          id, name_en, name_ar, code, lat, lon, tier1_routing_mode,
          cap_device_health, cap_live_location, cap_route_compliance_off_route,
          cap_sos_awareness_readonly, cap_sos_response, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        input.id, input.nameEn, input.nameAr, input.code, input.lat, input.lon,
        input.tier1RoutingMode, ...input.caps, now, now
      );
    return this.findById(input.id)!;
  }

  updateCapabilities(
    id: string,
    patch: {
      tier1_routing_mode?: string;
      cap_device_health?: number;
      cap_live_location?: number;
      cap_route_compliance_off_route?: number;
      cap_sos_awareness_readonly?: number;
      cap_sos_response?: number;
      cap_journey_operations?: number;
    }
  ): Record<string, unknown> | undefined {
    const current = this.findById(id);
    if (!current) return undefined;
    this.db
      .prepare(`
        UPDATE hotels SET
          tier1_routing_mode = ?,
          cap_device_health = ?,
          cap_live_location = ?,
          cap_route_compliance_off_route = ?,
          cap_sos_awareness_readonly = ?,
          cap_sos_response = ?,
          cap_journey_operations = ?,
          updated_at = ?
        WHERE id = ?
      `)
      .run(
        patch.tier1_routing_mode ?? String(current.tier1_routing_mode),
        patch.cap_device_health ?? Number(current.cap_device_health),
        patch.cap_live_location ?? Number(current.cap_live_location),
        patch.cap_route_compliance_off_route ?? Number(current.cap_route_compliance_off_route),
        patch.cap_sos_awareness_readonly ?? Number(current.cap_sos_awareness_readonly),
        patch.cap_sos_response ?? Number(current.cap_sos_response),
        patch.cap_journey_operations ?? Number(current.cap_journey_operations ?? 0),
        new Date().toISOString(),
        id
      );
    return this.findById(id);
  }
}
