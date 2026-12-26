import type { SqliteDb } from '../db/client.ts';
import type { Tier1RoutingMode } from '../repositories/alert.repository.ts';

export type Tier1RoutingKind = 'sos' | 'off_route' | 'preset_help';

interface HotelRoutingInfo {
  id: string;
  tier1_routing_mode: 'supervisor_only' | 'hotel_only' | 'co_tier1';
  cap_device_health: number;
  cap_route_compliance_off_route: number;
  cap_sos_awareness_readonly: number;
  cap_sos_response: number;
  cap_journey_operations: number;
}

export interface Tier1RoutingResult {
  mode: Tier1RoutingMode;
  fallbackReason: string | null;
  eligibleRoles: string[];
}

/**
 * Shared per-alert-type Tier 1 eligibility resolver (D-031, D-035, D-055).
 * - An ineligible recipient MUST NOT receive an alert merely because they participate
 *   in Co-Tier 1 for another alert type.
 * - Zero eligible Tier 1 recipients -> immediate tier2_fallback.
 */
export function resolveTier1Routing(
  db: SqliteDb,
  kind: Tier1RoutingKind,
  hotelId: string | null,
  groupId: string,
  hotelViewActive = 1
): Tier1RoutingResult {
  const groupRow = db
    .prepare('SELECT tier1_routing_mode FROM pilgrim_groups WHERE id = ?')
    .get(groupId) as { tier1_routing_mode: 'supervisor_only' | 'hotel_only' | 'co_tier1' | null } | undefined;

  const hotelRow = hotelId
    ? (db
        .prepare(`
          SELECT id, tier1_routing_mode, cap_device_health, cap_route_compliance_off_route,
                 cap_sos_awareness_readonly, cap_sos_response, cap_journey_operations
          FROM hotels WHERE id = ?
        `)
        .get(hotelId) as HotelRoutingInfo | undefined)
    : undefined;

  const configuredMode =
    groupRow?.tier1_routing_mode ??
    hotelRow?.tier1_routing_mode ??
    'supervisor_only';

  const hasActiveSupervisor = Boolean(
    db
      .prepare(`
        SELECT u.id FROM users u
        JOIN user_group_assignments uga ON uga.user_id = u.id
        WHERE u.role = 'group_supervisor' AND u.is_active = 1 AND uga.group_id = ?
        LIMIT 1
      `)
      .get(groupId)
  );

  const hotelEligible = Boolean(
    hotelRow &&
      (kind === 'sos'
        ? hotelRow.cap_sos_response === 1
        : kind === 'off_route'
          ? hotelRow.cap_route_compliance_off_route === 1
          : hotelViewActive === 1 && hotelRow.cap_journey_operations === 1)
  );

  const eligibleRoles: string[] = [];
  if (configuredMode === 'supervisor_only') {
    if (hasActiveSupervisor) eligibleRoles.push('group_supervisor');
  } else if (configuredMode === 'hotel_only') {
    if (hotelEligible) eligibleRoles.push('hotel_operations_staff');
  } else if (configuredMode === 'co_tier1') {
    if (hasActiveSupervisor) eligibleRoles.push('group_supervisor');
    if (hotelEligible) eligibleRoles.push('hotel_operations_staff');
  }

  if (eligibleRoles.length === 0) {
    const fallbackReason =
      kind === 'off_route'
        ? 'no_eligible_tier1_for_off_route'
        : kind === 'preset_help'
          ? 'no_eligible_tier1_for_preset_help'
          : 'no_eligible_tier1_for_sos';
    return {
      mode: 'tier2_fallback',
      fallbackReason,
      eligibleRoles: ['operations_room_operator']
    };
  }

  if (configuredMode === 'co_tier1' && eligibleRoles.length === 1) {
    return {
      mode: eligibleRoles[0] === 'group_supervisor' ? 'supervisor_only' : 'hotel_only',
      fallbackReason: 'partial_co_tier1_per_alert_eligibility_d035',
      eligibleRoles
    };
  }

  return { mode: configuredMode, fallbackReason: null, eligibleRoles };
}
