import { Errors } from '../http/errors.ts';
import type { AuditService } from '../services/audit.service.ts';

/**
 * Strictly 6 RBAC roles (D-006, D-020, D-040). Do NOT introduce a 7th Hotel Admin role.
 */
export type UserRole =
  | 'group_supervisor'
  | 'operations_room_operator'
  | 'system_admin'
  | 'ministry_viewer'
  | 'hotel_inventory_staff'
  | 'hotel_operations_staff';

export interface HotelCapabilities {
  cap_device_health: boolean;
  cap_live_location: boolean;
  cap_route_compliance_off_route: boolean;
  cap_sos_awareness_readonly: boolean;
  cap_sos_response: boolean;
  cap_journey_operations: boolean;
}

/**
 * Sixth independent per-hotel capability flag (D-043).
 * Strictly NEVER granted to hotel_inventory_staff (HIS) or any non-HOS role.
 */
export function hasJourneyOperationsCapability(user: AuthUser): boolean {
  return (
    user.role === 'hotel_operations_staff' &&
    user.hotelCapabilities?.cap_journey_operations === true
  );
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hotelId: string | null;
  groupIds: string[];
  locale: 'en' | 'ar';
  hotelCapabilities: HotelCapabilities | null;
}

export function isHotelRole(role: UserRole): boolean {
  return role === 'hotel_inventory_staff' || role === 'hotel_operations_staff';
}

export function requireRole(
  user: AuthUser,
  allowed: UserRole[],
  audit: AuditService,
  simTimestampMs: number,
  action: string,
  targetType?: string,
  targetId?: string
): void {
  if (!allowed.includes(user.role)) {
    audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action,
      targetType: targetType ?? null,
      targetId: targetId ?? null,
      outcome: 'denied',
      simTimestampMs,
      metadata: { reason: 'role_not_allowed' }
    });
    throw Errors.forbidden(
      `Role '${user.role}' is not permitted for action '${action}'`,
      `الدور '${user.role}' غير مصرح له بهذا الإجراء`
    );
  }
}

export function requireSameHotel(
  user: AuthUser,
  targetHotelId: string | null,
  audit: AuditService,
  simTimestampMs: number,
  action: string,
  targetType?: string,
  targetId?: string
): void {
  if (!isHotelRole(user.role)) return;
  if (!targetHotelId || user.hotelId !== targetHotelId) {
    audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action,
      targetType: targetType ?? null,
      targetId: targetId ?? null,
      outcome: 'denied',
      simTimestampMs,
      metadata: { reason: 'cross_hotel_isolation' }
    });
    throw Errors.forbidden(
      'Cross-hotel access is strictly prohibited',
      'الوصول إلى بيانات فندق آخر محظور تماماً'
    );
  }
}

export function canHosViewAlertType(
  caps: HotelCapabilities | null,
  alertType: 'sos' | 'off_route' | 'low_battery' | 'lost_connection'
): boolean {
  if (!caps) return false;
  switch (alertType) {
    case 'low_battery':
    case 'lost_connection':
      return caps.cap_device_health;
    case 'off_route':
      return caps.cap_route_compliance_off_route;
    case 'sos':
      return caps.cap_sos_awareness_readonly || caps.cap_sos_response;
  }
}

export function requireGroupAccess(
  user: AuthUser,
  targetGroupId: string,
  audit: AuditService,
  simTimestampMs: number,
  action: string,
  targetType?: string,
  targetId?: string
): void {
  if (user.role !== 'group_supervisor') return;
  if (!user.groupIds.includes(targetGroupId)) {
    audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      actorHotelId: user.hotelId,
      action,
      targetType: targetType ?? null,
      targetId: targetId ?? null,
      outcome: 'denied',
      simTimestampMs,
      metadata: { reason: 'cross_group_isolation' }
    });
    throw Errors.forbidden(
      'Group Supervisor may only access assigned groups',
      'مشرف المجموعة مصرح له بالوصول إلى مجموعاته المسندة فقط'
    );
  }
}
