import type { FastifyRequest } from 'fastify';
import type { AppConfig } from './config.ts';
import type { SqliteDb } from './db/client.ts';
import type { AuthUser, HotelCapabilities, UserRole } from './auth/policy.ts';
import type { AuditService } from './services/audit.service.ts';
import type { SseBroadcaster } from './services/sse.ts';
import type { ClockService } from './services/clock.service.ts';
import type { WatchSessionActor } from './services/watch-access.service.ts';

export interface AppContext {
  config: AppConfig;
  db: SqliteDb;
  auditService: AuditService;
  sse: SseBroadcaster;
  clockService: ClockService;
  loadAuthUser: (userId: string) => AuthUser | null;
  tryAuth: (request: FastifyRequest) => AuthUser | null;
  requireAuth: (request: FastifyRequest) => AuthUser;
  /** Watch-scoped pilgrim session (D-052); never an AuthUser and never grants operator routes. */
  tryWatchSession: (request: FastifyRequest) => WatchSessionActor | null;
  requireWatchSession: (request: FastifyRequest) => WatchSessionActor;
}

export function createUserLoader(db: SqliteDb): (userId: string) => AuthUser | null {
  return (userId: string): AuthUser | null => {
    const row = db
      .prepare('SELECT id, username, display_name, role, hotel_id, locale, is_active FROM users WHERE id = ?')
      .get(userId) as {
      id: string;
      username: string;
      display_name: string;
      role: UserRole;
      hotel_id: string | null;
      locale: 'en' | 'ar';
      is_active: number;
    } | undefined;
    if (!row || row.is_active !== 1) return null;

    const groups = db
      .prepare('SELECT group_id FROM user_group_assignments WHERE user_id = ?')
      .all(userId) as Array<{ group_id: string }>;

    let hotelCapabilities: HotelCapabilities | null = null;
    if (row.hotel_id) {
      const h = db
        .prepare(`
          SELECT cap_device_health, cap_live_location, cap_route_compliance_off_route,
                 cap_sos_awareness_readonly, cap_sos_response, cap_journey_operations
          FROM hotels WHERE id = ?
        `)
        .get(row.hotel_id) as {
        cap_device_health: number;
        cap_live_location: number;
        cap_route_compliance_off_route: number;
        cap_sos_awareness_readonly: number;
        cap_sos_response: number;
        cap_journey_operations: number;
      } | undefined;
      if (h) {
        hotelCapabilities = {
          cap_device_health: h.cap_device_health === 1,
          cap_live_location: h.cap_live_location === 1,
          cap_route_compliance_off_route: h.cap_route_compliance_off_route === 1,
          cap_sos_awareness_readonly: h.cap_sos_awareness_readonly === 1,
          cap_sos_response: h.cap_sos_response === 1,
          // D-043: cap_journey_operations is NEVER granted to HIS
          cap_journey_operations:
            row.role === 'hotel_operations_staff' && h.cap_journey_operations === 1
        };
      }
    }

    return {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      role: row.role,
      hotelId: row.hotel_id,
      groupIds: groups.map((g) => g.group_id),
      locale: row.locale,
      hotelCapabilities
    };
  };
}
