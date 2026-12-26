import type {
  AssistantInteractionEntry,
  DualModeMapState,
  FieldIoTPacket,
  LocalRitualState,
  ProvisionedJourneyPlan
} from './ritual-types.ts';

export type DutyCycleMode = 'normal' | 'sos' | 'standby';

export type NavigationState =
  | 'idle'
  | 'navigating'
  | 'deviated_pending'
  | 'deviated'
  | 'sleep';

export type PrimaryDisplayStatus =
  | 'sos_active'
  | 'deviated'
  | 'low_battery'
  | 'navigating'
  | 'idle'
  | 'sleep';

export type GuidanceDirection =
  | 'forward'
  | 'left'
  | 'right'
  | 'turn_around'
  | 'arrived'
  | 'no_route';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface WaypointRoute {
  id: string;
  version: number;
  publishedAtSimMs: number;
  waypoints: Array<LatLon & { labelEn?: string; labelAr?: string }>;
}

export interface TurnPoint {
  index: number;
  lat: number;
  lon: number;
  bearingChangeDeg: number;
  direction: 'left' | 'right' | 'turn_around';
  distanceFromStartMeters: number;
}

export interface ActivityTimeWindow {
  stageId?: string;
  labelAr: string;
  labelEn: string;
  startsAtMs: number;
  endsAtMs?: number;
}

export interface GuidanceCue {
  direction: GuidanceDirection;
  distanceToNextMeters: number;
  bearingDegrees: number;
  distanceFromRouteMeters: number;
  vibrate: boolean;
  soundCue: 'none' | 'turn' | 'arrived' | 'off_route' | 'sos_confirmed' | 'outdated_route';
  outdatedRouteWarning: boolean;
  symbolCode: string;
}

/**
 * Strictly PII-FREE simulated LoRaWAN uplink payload (D-004, D-008, FR-008).
 * MUST NEVER contain name, passport/ID, externalRefId, or medical data.
 */
export interface LoRaPayload {
  watchId: string;
  clientEventId: string;
  seq: number;
  stateEpoch: number;
  simTimestampMs: number;
  /** Device wall-clock capture time (ms since epoch), preserved without server overwrite (D-056). */
  recordedAtMs?: number;
  /** Optional GPS fix timestamp (pos.timestamp), preserved alongside recordedAtMs when available. */
  gpsTimestampMs?: number | null;
  /** True when the event was buffered offline before transmission (used for late-SOS flagging). */
  queuedOffline?: boolean;
  lat: number | null;
  lon: number | null;
  /** null means the browser did not expose a battery reading (never a fabricated percentage). */
  batteryPct: number | null;
  connectionStatus: 'connected' | 'offline' | 'standby';
  routeStatus: 'on_route' | 'off_route' | 'outdated' | 'no_route';
  eventType: 'location' | 'sos' | 'off_route' | 'battery_low' | 'route_outdated' | 'command_ack';
  commandId?: string;
  commandResult?: 'applied' | 'rejected';
}

/**
 * Downlink command envelope returned in UplinkResponse.pendingCommands.
 * 'sos_closed' is an INTERNAL server-generated lifecycle notification emitted
 * strictly after authorized human closure (resolved / false_alarm) of an SOS alert.
 */
export interface WatchCommand {
  id: string;
  type: 'route_switch' | 'duty_cycle' | 'ping_status' | 'route_sync' | 'sos_closed';
  route?: WaypointRoute;
  targetRouteId?: string;
  dutyCycleMode?: DutyCycleMode;
  alertId?: string;
  restoreDutyCycleMode?: DutyCycleMode;
  issuedSimMs: number;
}

export interface UplinkResponse {
  accepted: boolean;
  deduplicated: boolean;
  stateEpoch: number;
  /** Server wall-clock receipt timestamp (ms since epoch) returned on acknowledgement (D-056). */
  receivedAtMs?: number;
  /** Server acknowledgement identifier confirming receipt before marking delivered. */
  ackId?: string;
  pendingCommands: WatchCommand[];
  serverSyncHints?: {
    latestRouteVersion?: number | null;
  };
}

export interface WatchThresholds {
  sosLongPressMs: number;
  offRouteDistanceMeters: number;
  offRouteConfirmMs: number;
  lowBatteryPct: number;
  outdatedRouteMaxAgeMs: number;
  dutyCycleNormalMs: number;
  dutyCycleSosMs: number;
  dutyCycleStandbyMs: number;
}

export const DEFAULT_WATCH_THRESHOLDS: WatchThresholds = {
  sosLongPressMs: 3000,
  offRouteDistanceMeters: 30,
  offRouteConfirmMs: 60_000,
  lowBatteryPct: 20,
  outdatedRouteMaxAgeMs: 30 * 86_400_000,
  dutyCycleNormalMs: 5 * 60_000,
  dutyCycleSosMs: 30_000,
  dutyCycleStandbyMs: 60 * 60_000
};

export interface WatchState {
  watchId: string;
  stateEpoch: number;
  navigationState: NavigationState;
  sosActive: boolean;
  activeSosAlertId: string | null;
  lowBatteryActive: boolean;
  outdatedRouteWarning: boolean;
  latestKnownServerRouteVersion: number | null;
  position: LatLon;
  headingDegrees: number;
  batteryPct: number;
  isConnected: boolean;
  dutyCycleMode: DutyCycleMode;
  storedRoutes: WaypointRoute[];
  activeRouteId: string | null;
  syncedAtSimMs: number | null;
  offRouteSinceSimMs: number | null;
  sosPressStartedSimMs: number | null;
  sosTriggeredSimMs: number | null;
  nextUplinkDueSimMs: number;
  seq: number;
  offlineQueue: LoRaPayload[];
  hasPilgrimData: boolean;
  // Feature 002 additive optional state (backwards-compatible with Feature 001)
  journeyPlan?: ProvisionedJourneyPlan | null;
  ritualState?: LocalRitualState | null;
  assistantHistory?: AssistantInteractionEntry[];
  fieldIoTQueue?: FieldIoTPacket[];
  dualModeMapActive?: DualModeMapState;
}
