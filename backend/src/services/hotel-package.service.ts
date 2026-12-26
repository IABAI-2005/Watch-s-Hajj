import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { precomputeRouteTurnPoints, type ActivityTimeWindow, type TurnPoint, type WaypointRoute } from '@spw/watch-core';
import { hasJourneyOperationsCapability, requireRole, requireSameHotel, type AuthUser } from '../auth/policy.ts';
import { withImmediateTransaction, type SqliteDb } from '../db/client.ts';
import { Errors } from '../http/errors.ts';
import { RouteRepository } from '../repositories/route.repository.ts';
import type { AuditService } from './audit.service.ts';

export interface HotelPackageRecord {
  id: string;
  hotel_id: string;
  version: number;
  checksum_sha256: string;
  manifest_json: string;
  map_version: string | null;
  audio_pack_version: string | null;
  created_by_user_id: string;
  created_at: string;
  is_active: number;
}

function parseArray<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export class HotelPackageService {
  private readonly db: SqliteDb;
  private readonly audit: AuditService;
  private readonly mapDataDir: string;
  private readonly routeRepo: RouteRepository;

  constructor(db: SqliteDb, audit: AuditService, mapDataDir: string) {
    this.db = db;
    this.audit = audit;
    this.mapDataDir = mapDataDir;
    this.routeRepo = new RouteRepository(db);
  }

  private readMapVersion(): string {
    const manifestPath = path.join(this.mapDataDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return 'unverified_not_installed';
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { version?: string; buildDate?: string };
      return String(m.version ?? m.buildDate ?? 'local-unverified');
    } catch {
      return 'unverified_invalid_manifest';
    }
  }

  buildPackage(hotelId: string, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['system_admin', 'hotel_operations_staff'],
      this.audit,
      simNowMs,
      'hotel_package_build',
      'hotel',
      hotelId
    );

    if (user.role === 'hotel_operations_staff') {
      requireSameHotel(user, hotelId, this.audit, simNowMs, 'hotel_package_build', 'hotel', hotelId);
      if (!hasJourneyOperationsCapability(user)) {
        this.audit.log({
          actorUserId: user.id,
          actorRole: user.role,
          actorHotelId: user.hotelId,
          action: 'hotel_package_build',
          targetType: 'hotel',
          targetId: hotelId,
          outcome: 'denied',
          simTimestampMs: simNowMs,
          metadata: { reason: 'cap_journey_operations_disabled' }
        });
        throw Errors.forbidden(
          'cap_journey_operations capability is required to build hotel packages',
          'صلاحية عمليات الرحلات مطلوبة لبناء حزمة الفندق'
        );
      }
    }

    const hotel = this.db.prepare('SELECT id FROM hotels WHERE id = ?').get(hotelId) as { id: string } | undefined;
    if (!hotel) throw Errors.notFound('Hotel not found', 'الفندق غير موجود');

    const approvedRoutes = this.routeRepo.listApprovedForHotelPackaging(hotelId).map((r) => {
      const waypoints = parseArray<{ lat: number; lon: number; labelEn?: string; labelAr?: string }>(r.waypoints_json);
      const activityTimes = parseArray<ActivityTimeWindow>(r.activity_times_json);
      let turnPoints = parseArray<TurnPoint>(r.turn_points_json);
      if (turnPoints.length === 0 && waypoints.length >= 3) {
        const routeObj: WaypointRoute = {
          id: String(r.id),
          version: Number(r.version) || 1,
          publishedAtSimMs: Number(r.published_at_sim_ms) || simNowMs,
          waypoints
        };
        turnPoints = precomputeRouteTurnPoints(routeObj);
      }
      return {
        id: String(r.id),
        hotelId: (r.hotel_id as string | null) ?? null,
        nameEn: String(r.name_en),
        nameAr: String(r.name_ar),
        version: Number(r.version) || 1,
        waypoints,
        activityTimes,
        turnPoints
      };
    });

    const mapVersion = this.readMapVersion();
    const audioPackVersion = 'draft_synthetic-v1';
    const createdAt = new Date().toISOString();

    const manifestObj = {
      hotelId,
      mapVersion,
      audioPackVersion,
      audioApprovalStatus: 'draft_synthetic',
      routes: approvedRoutes,
      builtAt: createdAt
    };
    const manifestJson = JSON.stringify(manifestObj);
    const checksumSha256 = crypto.createHash('sha256').update(manifestJson).digest('hex');

    const pkg = withImmediateTransaction(this.db, () => {
      const maxRow = this.db
        .prepare('SELECT COALESCE(MAX(version), 0) AS max_v FROM hotel_packages WHERE hotel_id = ?')
        .get(hotelId) as { max_v: number };
      const version = Number(maxRow.max_v) + 1;
      const id = `PKG-${hotelId}-V${version}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

      this.db.prepare('UPDATE hotel_packages SET is_active = 0 WHERE hotel_id = ?').run(hotelId);
      this.db
        .prepare(`
          INSERT INTO hotel_packages (
            id, hotel_id, version, checksum_sha256, manifest_json,
            map_version, audio_pack_version, created_by_user_id, created_at, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        `)
        .run(id, hotelId, version, checksumSha256, manifestJson, mapVersion, audioPackVersion, user.id, createdAt);

      this.audit.log({
        actorUserId: user.id,
        actorRole: user.role,
        actorHotelId: user.hotelId,
        action: 'hotel_package_created',
        targetType: 'hotel_package',
        targetId: id,
        outcome: 'allowed',
        simTimestampMs: simNowMs,
        metadata: { hotelId, version, checksumSha256, routeCount: approvedRoutes.length }
      });

      return this.db.prepare('SELECT * FROM hotel_packages WHERE id = ?').get(id) as unknown as HotelPackageRecord;
    });

    return this.format(pkg);
  }

  getLatestForHotel(hotelId: string, user: AuthUser, simNowMs: number) {
    requireRole(
      user,
      ['operations_room_operator', 'system_admin', 'hotel_operations_staff', 'hotel_inventory_staff'],
      this.audit,
      simNowMs,
      'hotel_package_read',
      'hotel',
      hotelId
    );
    if (user.role === 'hotel_operations_staff' || user.role === 'hotel_inventory_staff') {
      requireSameHotel(user, hotelId, this.audit, simNowMs, 'hotel_package_read', 'hotel', hotelId);
    }
    const row = this.db
      .prepare('SELECT * FROM hotel_packages WHERE hotel_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1')
      .get(hotelId) as unknown as HotelPackageRecord | undefined;
    return row ? this.format(row) : null;
  }

  getLatestForWatch(watchId: string) {
    const watch = this.db
      .prepare('SELECT current_hotel_id, pool_status FROM watches WHERE id = ?')
      .get(watchId) as { current_hotel_id: string | null; pool_status: string } | undefined;
    if (!watch || !watch.current_hotel_id || watch.pool_status === 'ownership_transferred_kept') {
      return null;
    }
    const row = this.db
      .prepare('SELECT * FROM hotel_packages WHERE hotel_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1')
      .get(watch.current_hotel_id) as unknown as HotelPackageRecord | undefined;
    return row ? this.format(row) : null;
  }

  private format(row: HotelPackageRecord) {
    let manifest: Record<string, unknown> = {};
    try {
      manifest = JSON.parse(row.manifest_json) as Record<string, unknown>;
    } catch {
      manifest = {};
    }
    return {
      id: row.id,
      hotelId: row.hotel_id,
      version: Number(row.version),
      checksumSha256: row.checksum_sha256,
      mapVersion: row.map_version,
      audioPackVersion: row.audio_pack_version,
      createdByUserId: row.created_by_user_id,
      createdAt: row.created_at,
      isActive: row.is_active === 1,
      manifestJson: row.manifest_json,
      manifest
    };
  }
}
