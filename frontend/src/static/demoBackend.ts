/**
 * Static Demo Backend — browser-only synthetic implementation of the Fastify API.
 *
 * Loaded ONLY when the frontend is built with VITE_STATIC_DEMO=1 (GitHub Pages).
 * It mirrors the real API contracts (roles, RBAC, synthetic data, alerts, journeys,
 * telemetry uplinks, deterministic assistant) using bundled fixtures + localStorage.
 * No network request ever leaves the browser.
 */
import {
  createInitialRitualState,
  DRAFT_HAJJ_UMRAH_PACKAGE,
  queryBoundedAssistant,
  type PathwayType
} from '@spw/watch-core';
import fixturesJson from './fixtures.json';
import { apiError } from '../api/apiError.ts';
import type { AuthUser, HotelCapabilities, UserRole } from '../api/client.ts';

type JsonObject = Record<string, unknown>;

interface PilgrimRow extends JsonObject {
  id: string;
  name: string | null;
  group_id: string;
  hotel_id?: string | null;
  stay_status?: string | null;
  is_anonymized?: boolean;
  anonymized_token?: string | null;
  accommodation_room?: string | null;
}
interface WatchRow extends JsonObject {
  id: string;
  pool_status: string;
  current_hotel_id: string | null;
  kept_by_pilgrim_id: string | null;
  inventory_ownership_type?: string;
  battery_pct: number;
  connection_status: string;
  duty_cycle_mode: string;
  active_route_id: string | null;
  synced_route_version: number | null;
  synced_at_sim_ms: number | null;
  state_epoch: number;
  device_has_pilgrim_data: number | boolean;
  simulated_device_state_json?: string | null;
  last_seen_sim_ms: number | null;
  last_lat: number | null;
  last_lon: number | null;
  hotel_name_en?: string;
  active_pilgrim_id?: string | null;
  active_group_id?: string | null;
}
interface AlertRow extends JsonObject {
  id: string;
  type: string;
  status: string;
  watch_id: string;
  pilgrim_id: string;
  hotel_id: string | null;
  group_id: string;
  tier1_routing_mode: string;
  owner_user_id: string | null;
  owner_role: string | null;
  opened_sim_ms: number;
  fallback_to_tier2_reason: string | null;
}
interface NotificationRow extends JsonObject {
  id: number;
  alert_id: string;
  alert_type: string;
  group_id: string;
  hotel_id: string | null;
  channel: string;
  recipient_role: string;
  message_en: string;
  message_ar: string;
  wall_timestamp: string;
}
interface JourneyAlertRow extends JsonObject {
  id: string;
  type: string;
  status: string;
  watch_id: string;
  journey_id: string | null;
  pilgrim_id: string;
  hotel_id: string | null;
  hotel_view_active: number;
  group_id: string;
  compact_summary_en: string;
  compact_summary_ar: string;
  owner_user_id: string | null;
  owner_role: string | null;
  opened_sim_ms: number;
  acknowledged_sim_ms: number | null;
  escalated_sim_ms: number | null;
  closed_sim_ms: number | null;
}
interface JourneyRow extends JsonObject {
  id: string;
  pilgrim_id: string;
  watch_id: string;
  hotel_id: string | null;
  hotel_stay_id: string | null;
  group_id: string;
  template_id: string;
  pathway_type: string;
  ritual_package_id: string;
  assigned_route_id: string | null;
  assigned_assembly_point_id: string | null;
  pref_locale: 'ar' | 'en';
  pref_volume_pct: number;
  pref_default_visual_mode: 'simple_primary' | 'high_contrast';
  status: string;
  current_stage_summary: string | null;
  hotel_view_active: number;
  started_at_sim_ms: number;
  ended_at_sim_ms: number | null;
  updated_at: string;
  watch_pool_status?: string;
}
interface JobRow extends JsonObject {
  id: string;
  watch_id: string;
  journey_id: string | null;
  template_id: string | null;
  channel_mode: string;
  status: string;
  created_sim_ms: number;
}
interface SettingRow extends JsonObject {
  key: string;
  value: string;
}
interface Fixtures {
  schemaVersion: number;
  demoPassword: string;
  baseSimNowMs: number;
  users: AuthUser[];
  hotels: JsonObject[];
  watches: WatchRow[];
  pilgrims: PilgrimRow[];
  settings: SettingRow[];
  ritualPackages: JsonObject[];
  journeyTemplates: JsonObject[];
  report: JsonObject;
  auditLogs: JsonObject[];
  pdpl: { retentionDays: number };
  mapStatus: JsonObject;
  scenarioResult: JsonObject;
  assistantEvaluation: JsonObject;
  alerts: AlertRow[];
  notifications: NotificationRow[];
  journeyAlerts: JourneyAlertRow[];
  journeys: JourneyRow[];
}

const fixtures = fixturesJson as unknown as Fixtures;

const STATE_KEY = 'spw_static_demo_state_v1';
const SESSION_KEY = 'spw_static_demo_session_v1';
const STATE_VERSION = 1;

interface DemoState {
  v: number;
  watches: WatchRow[];
  pilgrims: PilgrimRow[];
  alerts: AlertRow[];
  notifications: NotificationRow[];
  journeyAlerts: JourneyAlertRow[];
  journeys: JourneyRow[];
  jobs: JobRow[];
  settings: SettingRow[];
  auditLogs: JsonObject[];
  seenEventIds: string[];
  clock: { baseSimMs: number; speedMultiplier: 1 | 10 | 60; isPaused: boolean; updatedWallMs: number };
  nextAuditId: number;
  nextSeq: number;
}

interface Session {
  username: string;
  locale?: 'en' | 'ar';
}

const ROUTES: Record<string, { groupId: string; waypoints: JsonObject[]; version: number; publishedAtSimMs: number }> = (() => {
  const map: Record<string, { groupId: string; waypoints: JsonObject[]; version: number; publishedAtSimMs: number }> = {};
  for (const w of fixtures.watches) {
    if (!w.simulated_device_state_json || !w.active_route_id) continue;
    try {
      const state = JSON.parse(w.simulated_device_state_json) as { storedRoutes?: Array<{ id: string; version: number; publishedAtSimMs: number; waypoints: JsonObject[] }> };
      for (const r of state.storedRoutes ?? []) {
        if (r.id === w.active_route_id && !map[r.id]) {
          map[r.id] = { groupId: String(w.active_group_id ?? 'G-1'), waypoints: r.waypoints, version: r.version, publishedAtSimMs: r.publishedAtSimMs };
        }
      }
    } catch {
      // ignore malformed fixture state
    }
  }
  // Fallback for routes whose seeded watches were not in an assigned state
  const fallbacks: Record<string, string> = { 'R-HARAM-01': 'G-1', 'R-MINA-01': 'G-2', 'R-ARAFAT-01': 'G-3', 'R-MUZD-01': 'G-4' };
  for (const [routeId, groupId] of Object.entries(fallbacks)) {
    if (!map[routeId]) {
      const apWp = fixtures.watches.find((w) => w.active_group_id === groupId && typeof w.simulated_device_state_json === 'string');
      let waypoints: JsonObject[] = [];
      if (apWp) {
        try {
          const parsed = JSON.parse(apWp.simulated_device_state_json as string) as { storedRoutes?: Array<{ waypoints: JsonObject[] }> };
          waypoints = parsed.storedRoutes?.[0]?.waypoints ?? [];
        } catch {
          waypoints = [];
        }
      }
      map[routeId] = { groupId, waypoints, version: 1, publishedAtSimMs: fixtures.baseSimNowMs };
    }
  }
  return map;
})();

const GROUP_ROUTE: Record<string, string> = { 'G-1': 'R-HARAM-01', 'G-2': 'R-MINA-01', 'G-3': 'R-ARAFAT-01', 'G-4': 'R-MUZD-01' };
const PATHWAYS: PathwayType[] = ['umrah', 'hajj_tamattu', 'hajj_qiran', 'hajj_ifrad'];
const JOURNEY_OPS_ALLOWLIST = new Set([
  'assigned_route_id',
  'assigned_assembly_point_id',
  'pref_locale',
  'pref_volume_pct',
  'pref_default_visual_mode',
  'triggerOperationalSync'
]);

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode) — keep in-memory state for this tab
  }
}
function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function freshState(): DemoState {
  return {
    v: STATE_VERSION,
    watches: clone(fixtures.watches),
    pilgrims: clone(fixtures.pilgrims),
    alerts: clone(fixtures.alerts),
    notifications: clone(fixtures.notifications),
    journeyAlerts: clone(fixtures.journeyAlerts),
    journeys: clone(fixtures.journeys),
    jobs: [],
    settings: clone(fixtures.settings),
    auditLogs: clone(fixtures.auditLogs),
    seenEventIds: [],
    clock: {
      baseSimMs: fixtures.baseSimNowMs,
      speedMultiplier: 1,
      isPaused: false,
      updatedWallMs: Date.now()
    },
    nextAuditId: 1000,
    nextSeq: 1
  };
}

let cache: DemoState | null = null;

function getState(): DemoState {
  if (cache) return cache;
  const stored = storageGet(STATE_KEY);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as DemoState;
      if (parsed && parsed.v === STATE_VERSION && Array.isArray(parsed.watches)) {
        cache = parsed;
        return cache;
      }
    } catch {
      // fall through to fresh seed
    }
  }
  cache = freshState();
  saveState();
  return cache;
}

function saveState(): void {
  if (cache) storageSet(STATE_KEY, JSON.stringify(cache));
}

function readSession(): Session | null {
  const raw = storageGet(SESSION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Session;
    if (parsed && typeof parsed.username === 'string') return parsed;
  } catch {
    // ignore
  }
  return null;
}

function writeSession(session: Session | null): void {
  if (session) storageSet(SESSION_KEY, JSON.stringify(session));
  else storageRemove(SESSION_KEY);
}

function sessionUser(): AuthUser | null {
  const session = readSession();
  if (!session) return null;
  const base = fixtures.users.find((u) => u.username === session.username);
  if (!base) return null;
  return { ...base, locale: session.locale ?? base.locale };
}

function requireUser(): AuthUser {
  const user = sessionUser();
  if (!user) throw apiError(401, 'UNAUTHORIZED', 'Authentication is required', 'يلزم تسجيل الدخول');
  return user;
}

function requireRole(user: AuthUser, roles: UserRole[], action: string): void {
  if (!roles.includes(user.role)) {
    throw apiError(
      403,
      'FORBIDDEN',
      `Role '${user.role}' is not permitted for action '${action}'`,
      `الدور '${user.role}' غير مسموح له بهذا الإجراء`
    );
  }
}

function isOpsAdmin(user: AuthUser): boolean {
  return user.role === 'operations_room_operator' || user.role === 'system_admin';
}

function hasJourneyOperationsCapability(user: AuthUser): boolean {
  return user.role === 'hotel_operations_staff' && Boolean(user.hotelCapabilities?.cap_journey_operations);
}

function clockNowMs(state: DemoState): number {
  const elapsed = Math.max(0, Date.now() - state.clock.updatedWallMs);
  return state.clock.baseSimMs + (state.clock.isPaused ? 0 : elapsed * state.clock.speedMultiplier);
}

function clockSnapshot(state: DemoState = getState()): { simNowMs: number; speedMultiplier: 1 | 10 | 60; isPaused: boolean } {
  return {
    simNowMs: clockNowMs(state),
    speedMultiplier: state.clock.speedMultiplier,
    isPaused: state.clock.isPaused
  };
}

function materializeClock(state: DemoState): void {
  state.clock.baseSimMs = clockNowMs(state);
  state.clock.updatedWallMs = Date.now();
}

export function staticDemoClockSnapshot(): { simNowMs: number; speedMultiplier: 1 | 10 | 60; isPaused: boolean } {
  return clockSnapshot(getState());
}

function newId(prefix: string, state: DemoState): string {
  const seq = state.nextSeq++;
  return `${prefix}-${String(seq).padStart(4, '0')}`;
}

function appendAudit(state: DemoState, user: AuthUser | null, action: string, targetType: string, targetId: string | null, outcome = 'allowed'): void {
  state.auditLogs.unshift({
    id: state.nextAuditId++,
    actor_user_id: user?.id ?? null,
    actor_role: user?.role ?? 'system',
    actor_hotel_id: user?.hotelId ?? null,
    action,
    target_type: targetType,
    target_id: targetId,
    outcome,
    sensitive_data_accessed: 0,
    metadata_json: '{}',
    sim_timestamp_ms: clockNowMs(state),
    wall_timestamp: new Date().toISOString()
  });
  if (state.auditLogs.length > 200) state.auditLogs.length = 200;
}

// ---------------------------------------------------------------------------
// Role-scoped projections (mirror backend RBAC field minimization)
// ---------------------------------------------------------------------------

function projectForHotel(w: WatchRow): JsonObject {
  return {
    id: w.id,
    pool_status: w.pool_status,
    current_hotel_id: w.current_hotel_id,
    active_pilgrim_id: w.active_pilgrim_id ?? null,
    battery_pct: w.battery_pct,
    connection_status: w.connection_status,
    synced_route_version: w.synced_route_version,
    synced_at_sim_ms: w.synced_at_sim_ms,
    last_lat: w.last_lat,
    last_lon: w.last_lon,
    last_seen_sim_ms: w.last_seen_sim_ms,
    active_route_id: w.active_route_id
  };
}

function projectForInventory(w: WatchRow): JsonObject {
  return {
    id: w.id,
    pool_status: w.pool_status,
    current_hotel_id: w.current_hotel_id,
    kept_by_pilgrim_id: w.kept_by_pilgrim_id,
    inventory_ownership_type: w.inventory_ownership_type ?? 'unspecified',
    device_has_pilgrim_data: Boolean(w.device_has_pilgrim_data),
    battery_pct: w.battery_pct,
    connection_status: w.connection_status,
    synced_route_version: w.synced_route_version,
    synced_at_sim_ms: w.synced_at_sim_ms,
    active_pilgrim_id: w.active_pilgrim_id ?? null
  };
}

function listWatchesForUser(user: AuthUser, state: DemoState): JsonObject[] {
  if (isOpsAdmin(user)) return state.watches.map((w) => clone(w));
  if (user.role === 'group_supervisor') {
    return state.watches
      .filter((w) => w.active_group_id && user.groupIds.includes(String(w.active_group_id)))
      .map((w) => clone(w));
  }
  if (user.role === 'hotel_inventory_staff') {
    return state.watches.filter((w) => w.current_hotel_id === user.hotelId).map(projectForInventory);
  }
  if (user.role === 'hotel_operations_staff') {
    return state.watches.filter((w) => w.current_hotel_id === user.hotelId).map(projectForHotel);
  }
  return [];
}

function listPilgrimsForUser(user: AuthUser, state: DemoState): JsonObject[] {
  if (user.role === 'operations_room_operator' || user.role === 'system_admin') {
    return state.pilgrims.map((p) => ({
      id: p.id,
      name: p.name,
      passport_id: p.passport_id ?? null,
      external_ref_id: p.external_ref_id ?? null,
      group_id: p.group_id,
      accommodation_room: p.accommodation_room ?? null,
      accommodation_camp: p.accommodation_camp ?? null,
      accommodation_tent: p.accommodation_tent ?? null,
      anonymized_token: p.anonymized_token ?? null,
      is_anonymized: Boolean(p.is_anonymized),
      hotel_id: p.hotel_id ?? null,
      stay_status: p.stay_status ?? null,
      created_at_sim_ms: p.created_at_sim_ms ?? null
    }));
  }
  if (user.role === 'group_supervisor') {
    return state.pilgrims.filter((p) => user.groupIds.includes(p.group_id)).map((p) => clone(p));
  }
  if (user.role === 'hotel_inventory_staff' || user.role === 'hotel_operations_staff') {
    return state.pilgrims
      .filter((p) => p.hotel_id === user.hotelId && !p.is_anonymized)
      .map((p) => ({
        id: p.id,
        name: p.name,
        group_id: p.group_id,
        room: p.accommodation_room ?? null,
        hotel_id: p.hotel_id ?? null,
        stay_status: p.stay_status ?? 'active'
      }));
  }
  return [];
}

function hosCanViewAlertType(caps: HotelCapabilities | null, type: string): boolean {
  if (!caps) return false;
  if (type === 'sos') return caps.cap_sos_awareness_readonly || caps.cap_sos_response;
  if (type === 'off_route') return caps.cap_route_compliance_off_route;
  return caps.cap_device_health;
}

function listAlertsForUser(user: AuthUser, state: DemoState): AlertRow[] {
  if (user.role === 'operations_room_operator') return state.alerts;
  if (user.role === 'group_supervisor') return state.alerts.filter((a) => user.groupIds.includes(a.group_id));
  if (user.role === 'hotel_operations_staff') {
    return state.alerts.filter((a) => a.hotel_id === user.hotelId && hosCanViewAlertType(user.hotelCapabilities, a.type));
  }
  return [];
}

function listNotificationsForUser(user: AuthUser, state: DemoState): NotificationRow[] {
  if (user.role === 'operations_room_operator') return state.notifications;
  if (user.role === 'group_supervisor') return state.notifications.filter((n) => user.groupIds.includes(n.group_id));
  if (user.role === 'hotel_operations_staff') {
    return state.notifications.filter((n) => n.hotel_id === user.hotelId && hosCanViewAlertType(user.hotelCapabilities, n.alert_type));
  }
  return [];
}

function listJourneyAlertsForUser(user: AuthUser, state: DemoState): JourneyAlertRow[] {
  requireRole(user, ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'], 'journey_alerts_list');
  if (user.role === 'operations_room_operator') return state.journeyAlerts;
  if (user.role === 'group_supervisor') return state.journeyAlerts.filter((a) => user.groupIds.includes(a.group_id));
  if (!hasJourneyOperationsCapability(user) || !user.hotelId) {
    throw apiError(403, 'FORBIDDEN', 'cap_journey_operations capability is required to view journey alerts', 'صلاحية عمليات الرحلات مطلوبة لعرض بلاغات المناسك');
  }
  return state.journeyAlerts.filter((a) => a.hotel_id === user.hotelId && a.hotel_view_active === 1);
}

function buildReport(state: DemoState): JsonObject {
  const activePilgrims = state.pilgrims.filter((p) => !p.is_anonymized).length;
  const sosCount = state.alerts.filter((a) => a.type === 'sos').length;
  const offRouteCount = state.alerts.filter((a) => a.type === 'off_route').length;
  const falseAlarmCount = state.alerts.filter((a) => a.status === 'false_alarm').length;
  return {
    ...fixtures.report,
    generatedAt: new Date().toISOString(),
    activePilgrims,
    totalWatches: state.watches.length,
    offlineWatches: state.watches.filter((w) => w.connection_status === 'offline').length,
    lowBatteryWatches: state.watches.filter((w) => w.battery_pct <= 20).length,
    sosCount,
    offRouteCount,
    falseAlarmCount,
    escalatedCount: state.alerts.filter((a) => a.status === 'escalated').length
  };
}

function ensurePilgrimAccess(user: AuthUser, pilgrim: PilgrimRow): void {
  if (user.role === 'operations_room_operator' || user.role === 'system_admin') return;
  if (user.role === 'group_supervisor' && user.groupIds.includes(pilgrim.group_id)) return;
  if ((user.role === 'hotel_inventory_staff' || user.role === 'hotel_operations_staff') && user.hotelId && pilgrim.hotel_id === user.hotelId) return;
  throw apiError(403, 'FORBIDDEN', 'Access to this pilgrim is not permitted for your role', 'الوصول إلى بيانات هذا الحاج غير مسموح لدورك');
}

function medicalFor(pilgrim: PilgrimRow): JsonObject {
  const idx = Number(pilgrim.id.replace(/\D/g, '')) || 0;
  const consented = idx > 0 && idx <= 20;
  return {
    pilgrimId: pilgrim.id,
    consentGranted: consented,
    bloodType: consented ? ['A+', 'O+', 'B+', 'AB+', 'O-'][idx % 5] : null,
    chronicIllnesses: consented ? (idx % 2 === 0 ? 'Hypertension (synthetic)' : 'Diabetes Type 2 (synthetic)') : null,
    updatedAt: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------------
// Route dispatch
// ---------------------------------------------------------------------------

function parseBody<T extends JsonObject>(body: BodyInit | null | undefined): T {
  if (typeof body !== 'string') return {} as T;
  try {
    return JSON.parse(body) as T;
  } catch {
    return {} as T;
  }
}

export async function staticDemoFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const pathname = url.split('?')[0];
  const body = parseBody<JsonObject>(init.body);
  // Simulated network latency (keeps loading states meaningful without feeling slow)
  await new Promise((resolve) => window.setTimeout(resolve, 40));
  return handle(pathname, method, body) as T;
}

function handle(pathname: string, method: string, body: JsonObject): unknown {
  // ---- Authentication (no session required) ----
  if (pathname === '/api/v1/auth/login' && method === 'POST') {
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    if (!username || !password) {
      throw apiError(400, 'VALIDATION_ERROR', 'Username and password are required', 'اسم المستخدم وكلمة المرور مطلوبان');
    }
    const base = fixtures.users.find((u) => u.username === username);
    if (!base || password !== fixtures.demoPassword) {
      throw apiError(401, 'UNAUTHORIZED', 'Invalid username or password', 'اسم المستخدم أو كلمة المرور غير صحيحة');
    }
    writeSession({ username: base.username, locale: base.locale });
    const state = getState();
    appendAudit(state, base, 'auth_login', 'user', base.id);
    saveState();
    return { user: base };
  }

  if (pathname === '/api/v1/auth/logout' && method === 'POST') {
    const user = sessionUser();
    if (user) {
      const state = getState();
      appendAudit(state, user, 'auth_logout', 'user', user.id);
      saveState();
    }
    writeSession(null);
    return { ok: true };
  }

  const user = requireUser();
  const state = getState();

  // ---- Auth / profile ----
  if (pathname === '/api/v1/auth/me' && method === 'GET') {
    return { user };
  }
  if (pathname === '/api/v1/auth/locale' && method === 'PATCH') {
    const locale = body.locale === 'ar' ? 'ar' : body.locale === 'en' ? 'en' : null;
    if (!locale) throw apiError(400, 'VALIDATION_ERROR', 'locale must be en or ar', 'اللغة يجب أن تكون en أو ar');
    const session = readSession();
    if (session) writeSession({ ...session, locale });
    return { locale };
  }

  // ---- Simulation clock & demo status ----
  if (pathname === '/api/v1/simulation/clock' && method === 'GET') {
    return clockSnapshot(state);
  }
  if (pathname === '/api/v1/simulation/clock' && method === 'POST') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'simulation_clock_update');
    materializeClock(state);
    const speed = body.speedMultiplier;
    if (speed === 1 || speed === 10 || speed === 60) state.clock.speedMultiplier = speed;
    if (typeof body.isPaused === 'boolean') state.clock.isPaused = body.isPaused;
    if (typeof body.advanceMs === 'number' && Number.isFinite(body.advanceMs) && body.advanceMs > 0) {
      state.clock.baseSimMs += Math.min(body.advanceMs, 7 * 86_400_000);
    }
    state.clock.updatedWallMs = Date.now();
    saveState();
    return clockSnapshot(state);
  }
  if (pathname === '/api/v1/simulation/demo/status' && method === 'GET') {
    return { resetAvailable: true };
  }
  if (pathname === '/api/v1/simulation/demo/reset' && method === 'POST') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'simulation_demo_reset');
    storageRemove(STATE_KEY);
    cache = null;
    const fresh = getState();
    appendAudit(fresh, user, 'simulation_demo_reset', 'demo_database', 'static', 'allowed');
    saveState();
    return { ok: true, reset: true };
  }

  // ---- Watches / device state / telemetry ----
  if (pathname === '/api/v1/watches' && method === 'GET') {
    return { watches: listWatchesForUser(user, state) };
  }
  {
    const m = /^\/api\/v1\/watches\/([^/]+)\/device-state$/.exec(pathname);
    if (m && method === 'GET') {
      requireRole(user, ['operations_room_operator', 'system_admin'], 'watch_device_state_read');
      const watch = state.watches.find((w) => w.id === decodeURIComponent(m[1]));
      if (!watch) throw apiError(404, 'NOT_FOUND', 'Watch not found', 'الساعة غير موجودة');
      let deviceState: JsonObject | null = null;
      if (typeof watch.simulated_device_state_json === 'string') {
        try {
          deviceState = JSON.parse(watch.simulated_device_state_json) as JsonObject;
        } catch {
          deviceState = null;
        }
      }
      return {
        watchId: watch.id,
        poolStatus: watch.pool_status,
        stateEpoch: watch.state_epoch,
        hasPilgrimData: Boolean(watch.device_has_pilgrim_data),
        deviceState
      };
    }
  }
  if (pathname === '/api/v1/telemetry/uplink' && method === 'POST') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'telemetry_uplink');
    const watchId = String(body.watchId ?? '');
    const clientEventId = String(body.clientEventId ?? '');
    if (!watchId || !clientEventId) {
      throw apiError(400, 'VALIDATION_ERROR', 'watchId and clientEventId are required', 'معرف الساعة والحدث مطلوبان');
    }
    const watch = state.watches.find((w) => w.id === watchId);
    if (!watch) throw apiError(404, 'NOT_FOUND', 'Watch not found', 'الساعة غير موجودة');
    const epoch = Number(body.stateEpoch ?? 0);
    if (epoch < watch.state_epoch) {
      throw apiError(409, 'CONFLICT_STALE_EPOCH', 'Stale state epoch; resync from server', 'إصدار حالة قديم؛ يلزم إعادة المزامنة');
    }
    const deduplicated = state.seenEventIds.includes(clientEventId);
    let accepted = true;
    if (!deduplicated) {
      state.seenEventIds.push(clientEventId);
      if (state.seenEventIds.length > 400) state.seenEventIds.splice(0, state.seenEventIds.length - 400);
      const eventType = String(body.eventType ?? 'location');
      if (typeof body.batteryPct === 'number') watch.battery_pct = body.batteryPct;
      if (typeof body.connectionStatus === 'string') watch.connection_status = body.connectionStatus;
      if (typeof body.lat === 'number') watch.last_lat = body.lat;
      if (typeof body.lon === 'number') watch.last_lon = body.lon;
      if (typeof body.simTimestampMs === 'number') watch.last_seen_sim_ms = body.simTimestampMs;
      if (eventType === 'sos') watch.duty_cycle_mode = 'sos';
      if (eventType === 'sos' && typeof body.simTimestampMs === 'number') {
        const openSos = state.alerts.find((a) => a.watch_id === watch.id && a.type === 'sos' && (a.status === 'active' || a.status === 'acknowledged'));
        if (!openSos) {
          const pilgrimId = String(watch.active_pilgrim_id ?? '');
          const groupId = String(watch.active_group_id ?? 'G-1');
          const alert: AlertRow = {
            id: newId('ALT-STATIC', state),
            type: 'sos',
            status: 'active',
            watch_id: watch.id,
            pilgrim_id: pilgrimId,
            hotel_id: watch.current_hotel_id,
            group_id: groupId,
            tier1_routing_mode: watch.current_hotel_id === 'H-SOS' ? 'co_tier1' : 'supervisor_only',
            owner_user_id: null,
            owner_role: null,
            opened_sim_ms: Number(body.simTimestampMs),
            acknowledged_sim_ms: null,
            escalated_sim_ms: null,
            closed_sim_ms: null,
            fallback_to_tier2_reason: null
          };
          state.alerts.unshift(alert);
          state.notifications.unshift({
            id: state.notifications.reduce((max, n) => Math.max(max, n.id), 0) + 1,
            alert_id: alert.id,
            alert_type: 'sos',
            group_id: groupId,
            hotel_id: watch.current_hotel_id,
            channel: 'push',
            recipient_role: 'operations_room_operator',
            message_en: `SOS alert for synthetic watch ${watch.id}`,
            message_ar: `تنبيه استغلال للساعة الوهمية ${watch.id}`,
            wall_timestamp: new Date().toISOString()
          });
        }
      }
      saveState();
    }
    return {
      accepted,
      deduplicated,
      stateEpoch: watch.state_epoch,
      pendingCommands: [],
      serverSyncHints: { latestRouteVersion: watch.synced_route_version }
    };
  }
  if (pathname === '/api/v1/field-iot/uplink' && method === 'POST') {
    const allowed = ['stage_summary', 'guide_referral', 'ritual_sequence_conflict', 'confirmation_reversal_notice', 'operational_sync_ack'];
    const eventType = String(body.eventType ?? '');
    if (!allowed.includes(eventType)) {
      throw apiError(400, 'VALIDATION_ERROR', 'Unsupported Field IoT event type', 'نوع حدث ميداني غير مدعوم');
    }
    const forbidden = ['name', 'passport', 'passportid', 'externalrefid', 'rawaudio', 'voice', 'audiobase64', 'audio', 'medical', 'bloodtype', 'chronicillnesses', 'transcript', 'conversation'];
    const payload = (body.compactPayload ?? {}) as JsonObject;
    if (Object.keys(payload).some((k) => forbidden.includes(k.toLowerCase()))) {
      throw apiError(400, 'VALIDATION_ERROR', 'Forbidden PII key in Field IoT payload', 'حقل بيانات شخصية غير مسموح في الحزمة الميدانية');
    }
    if (eventType === 'guide_referral' || eventType === 'ritual_sequence_conflict') {
      const watchId = String(body.watchId ?? '');
      const watch = state.watches.find((w) => w.id === watchId);
      const journey = state.journeys.find((j) => j.watch_id === watchId && (j.status === 'provisioned' || j.status === 'active'));
      if (watch && watch.active_pilgrim_id && watch.active_group_id) {
        const alert: JourneyAlertRow = {
          id: newId('JA-STATIC', state),
          type: eventType,
          status: 'active',
          watch_id: watchId,
          journey_id: journey?.id ?? null,
          pilgrim_id: String(watch.active_pilgrim_id),
          hotel_id: watch.current_hotel_id,
          hotel_view_active: watch.current_hotel_id ? 1 : 0,
          group_id: String(watch.active_group_id),
          compact_summary_en: eventType === 'guide_referral'
            ? 'Pilgrim requested an authorized guide for a ritual step'
            : 'Sequence conflict signal reported by the virtual watch (needs guidance)',
          compact_summary_ar: eventType === 'guide_referral'
            ? 'طلب الحاج مرشداً معتمداً لخطوة من خطوات المناسك'
            : 'إشارة تعارض في ترتيب الخطوات من الساعة الافتراضية (تحتاج إرشاداً)',
          owner_user_id: null,
          owner_role: null,
          opened_sim_ms: Number(body.simTimestampMs ?? clockNowMs(state)),
          acknowledged_sim_ms: null,
          escalated_sim_ms: null,
          closed_sim_ms: null
        };
        state.journeyAlerts.unshift(alert);
        saveState();
      }
    }
    return { accepted: true, deduplicated: false, eventType };
  }

  // ---- Hotel watch lifecycle (HIS) ----
  {
    const lifecycle = /^\/api\/v1\/watches\/([^/]+)\/(assign-pilgrim|return|keep-transfer|complete-reset|maintenance|return-to-pool)$/.exec(pathname);
    if (lifecycle && method === 'POST') {
      requireRole(user, ['hotel_inventory_staff', 'system_admin', 'operations_room_operator'], 'watch_lifecycle');
      const watch = state.watches.find((w) => w.id === decodeURIComponent(lifecycle[1]));
      if (!watch) throw apiError(404, 'NOT_FOUND', 'Watch not found', 'الساعة غير موجودة');
      if (user.role === 'hotel_inventory_staff' && watch.current_hotel_id !== user.hotelId) {
        throw apiError(403, 'FORBIDDEN', 'Cross-hotel access is strictly prohibited', 'الوصول إلى بيانات فندق آخر محظور تماماً');
      }
      const action = lifecycle[2];
      const now = clockNowMs(state);
      if (action === 'assign-pilgrim') {
        if (watch.pool_status !== 'available') throw apiError(409, 'CONFLICT', 'Watch is not available in the pool', 'الساعة غير متاحة في المخزون');
        const pilgrim = state.pilgrims.find((p) => p.id === String(body.pilgrimId ?? '') && !p.is_anonymized);
        if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Active checked-in pilgrim not found', 'الحاج غير موجود');
        if (user.role === 'hotel_inventory_staff' && pilgrim.hotel_id !== user.hotelId) {
          throw apiError(403, 'FORBIDDEN', 'Cross-hotel access is strictly prohibited', 'الوصول إلى بيانات فندق آخر محظور تماماً');
        }
        const routeId = GROUP_ROUTE[pilgrim.group_id] ?? 'R-HARAM-01';
        const route = ROUTES[routeId];
        watch.pool_status = 'assigned';
        watch.active_pilgrim_id = pilgrim.id;
        watch.active_group_id = pilgrim.group_id;
        watch.device_has_pilgrim_data = 1;
        watch.active_route_id = routeId;
        watch.synced_route_version = route?.version ?? 1;
        watch.synced_at_sim_ms = now;
        watch.state_epoch += 1;
        watch.battery_pct = 95;
        watch.connection_status = 'connected';
        const start = route?.waypoints?.[0] ?? { lat: 21.4225, lon: 39.8262 };
        watch.last_lat = typeof start.lat === 'number' ? start.lat : 21.4225;
        watch.last_lon = typeof start.lon === 'number' ? start.lon : 39.8262;
        watch.last_seen_sim_ms = now;
        const device = {
          watchId: watch.id,
          stateEpoch: watch.state_epoch,
          navigationState: 'navigating',
          sosActive: false,
          activeSosAlertId: null,
          lowBatteryActive: false,
          outdatedRouteWarning: false,
          latestKnownServerRouteVersion: watch.synced_route_version,
          position: { lat: watch.last_lat, lon: watch.last_lon },
          headingDegrees: 0,
          batteryPct: 95,
          isConnected: true,
          dutyCycleMode: 'normal',
          storedRoutes: route ? [{ id: routeId, version: route.version, publishedAtSimMs: route.publishedAtSimMs, waypoints: route.waypoints }] : [],
          activeRouteId: routeId,
          syncedAtSimMs: now,
          offRouteSinceSimMs: null,
          sosPressStartedSimMs: null,
          sosTriggeredSimMs: null,
          nextUplinkDueSimMs: now + 5 * 60_000,
          seq: 0,
          offlineQueue: [],
          hasPilgrimData: true
        };
        watch.simulated_device_state_json = JSON.stringify(device);
      } else if (action === 'return') {
        if (watch.pool_status !== 'assigned') throw apiError(409, 'CONFLICT', 'Only assigned watches can be returned', 'يمكن إرجاع الساعات المخصصة فقط');
        watch.pool_status = 'returned_pending_reset';
        watch.active_pilgrim_id = null;
        watch.active_group_id = null;
      } else if (action === 'keep-transfer') {
        if (watch.pool_status !== 'assigned' || !watch.active_pilgrim_id) {
          throw apiError(409, 'CONFLICT', 'Only assigned watches can be kept by the pilgrim', 'يمكن تسليم الساعة للحاج فقط وهي مخصصة');
        }
        watch.pool_status = 'ownership_transferred_kept';
        watch.kept_by_pilgrim_id = watch.active_pilgrim_id;
        watch.active_pilgrim_id = null;
        watch.active_group_id = null;
        watch.current_hotel_id = null;
      } else if (action === 'complete-reset') {
        if (watch.pool_status !== 'returned_pending_reset') {
          throw apiError(409, 'CONFLICT', 'Watch is not awaiting a reset', 'الساعة ليست بانتظار إعادة الضبط');
        }
        watch.pool_status = 'available';
        watch.device_has_pilgrim_data = 0;
        watch.state_epoch += 1;
        watch.battery_pct = 95;
        watch.connection_status = 'connected';
        watch.active_route_id = null;
        watch.synced_route_version = null;
        watch.synced_at_sim_ms = null;
        watch.last_lat = null;
        watch.last_lon = null;
        watch.last_seen_sim_ms = null;
        watch.active_pilgrim_id = null;
        watch.active_group_id = null;
        watch.simulated_device_state_json = JSON.stringify({
          watchId: watch.id,
          stateEpoch: watch.state_epoch,
          navigationState: 'idle',
          sosActive: false,
          activeSosAlertId: null,
          lowBatteryActive: false,
          outdatedRouteWarning: false,
          latestKnownServerRouteVersion: 1,
          position: { lat: 21.4225, lon: 39.8262 },
          headingDegrees: 0,
          batteryPct: 95,
          isConnected: true,
          dutyCycleMode: 'normal',
          storedRoutes: [],
          activeRouteId: null,
          syncedAtSimMs: null,
          offRouteSinceSimMs: null,
          sosPressStartedSimMs: null,
          sosTriggeredSimMs: null,
          nextUplinkDueSimMs: now + 5 * 60_000,
          seq: 0,
          offlineQueue: [],
          hasPilgrimData: false
        });
      } else if (action === 'maintenance') {
        if (watch.pool_status !== 'available') throw apiError(409, 'CONFLICT', 'Only available watches can enter maintenance', 'الساعات المتاحة فقط تدخل الصيانة');
        watch.pool_status = 'maintenance';
      } else if (action === 'return-to-pool') {
        if (watch.pool_status !== 'maintenance') throw apiError(409, 'CONFLICT', 'Watch is not in maintenance', 'الساعة ليست في الصيانة');
        watch.pool_status = 'available';
      }
      appendAudit(state, user, `watch_${action.replace(/-/g, '_')}`, 'watch', watch.id);
      saveState();
      return { watch: user.role === 'hotel_inventory_staff' ? projectForInventory(watch) : clone(watch) };
    }
  }

  // ---- Provisioning (HIS checkout → journey) ----
  {
    const m = /^\/api\/v1\/watches\/([^/]+)\/provisioning-jobs$/.exec(pathname);
    if (m && method === 'GET') {
      requireRole(user, ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'], 'provisioning_jobs_list');
      const watch = state.watches.find((w) => w.id === decodeURIComponent(m[1]));
      if (!watch) throw apiError(404, 'NOT_FOUND', 'Watch not found', 'الساعة غير موجودة');
      if (user.role === 'hotel_inventory_staff' && watch.current_hotel_id !== user.hotelId) {
        throw apiError(403, 'FORBIDDEN', 'Cross-hotel access is strictly prohibited', 'الوصول إلى بيانات فندق آخر محظور تماماً');
      }
      return { jobs: state.jobs.filter((j) => j.watch_id === watch.id) };
    }
  }
  {
    const m = /^\/api\/v1\/watches\/([^/]+)\/provision-journey$/.exec(pathname);
    if (m && method === 'POST') {
      requireRole(user, ['operations_room_operator', 'system_admin', 'hotel_inventory_staff'], 'provision_journey');
      const watch = state.watches.find((w) => w.id === decodeURIComponent(m[1]));
      if (!watch) throw apiError(404, 'NOT_FOUND', 'Watch not found', 'الساعة غير موجودة');
      if (user.role === 'hotel_inventory_staff' && watch.current_hotel_id !== user.hotelId) {
        throw apiError(403, 'FORBIDDEN', 'Cross-hotel access is strictly prohibited', 'الوصول إلى بيانات فندق آخر محظور تماماً');
      }
      if (watch.pool_status !== 'available' && watch.pool_status !== 'assigned') {
        throw apiError(409, 'CONFLICT', 'Watch is not eligible for journey provisioning', 'الساعة غير مؤهلة لتهيئة الرحلة');
      }
      const pilgrim = state.pilgrims.find((p) => p.id === String(body.pilgrimId ?? '') && !p.is_anonymized && p.stay_status === 'active');
      if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Active checked-in pilgrim not found', 'الحاج غير موجود');
      const template = fixtures.journeyTemplates.find((tpl) => tpl.id === String(body.templateId ?? ''));
      if (!template) throw apiError(404, 'NOT_FOUND', 'Journey template not found', 'قالب الرحلة غير موجود');
      if (state.journeys.some((j) => j.watch_id === watch.id && (j.status === 'provisioned' || j.status === 'active'))) {
        throw apiError(409, 'CONFLICT', 'Watch already has an active journey', 'الساعة لديها رحلة نشطة بالفعل');
      }
      const pathway = PATHWAYS.find((p) => p === template.pathway_type) ?? 'umrah';
      const journeyId = newId('J-STATIC', state);
      const jobId = newId('PRV-STATIC', state);
      const now = clockNowMs(state);
      const routeId = String(template.default_route_id ?? GROUP_ROUTE[pilgrim.group_id] ?? 'R-HARAM-01');
      const route = ROUTES[routeId];
      const prefLocale: 'ar' | 'en' = body.pref_locale === 'en' ? 'en' : 'ar';
      const prefVolumePct = Math.max(0, Math.min(100, Number(body.pref_volume_pct ?? 80) || 80));
      const prefDefaultVisualMode: 'simple_primary' | 'high_contrast' = body.pref_default_visual_mode === 'high_contrast' ? 'high_contrast' : 'simple_primary';
      const journey: JourneyRow = {
        id: journeyId,
        pilgrim_id: pilgrim.id,
        watch_id: watch.id,
        hotel_id: watch.current_hotel_id,
        hotel_stay_id: `STAY-${pilgrim.id}`,
        group_id: pilgrim.group_id,
        template_id: String(template.id),
        pathway_type: pathway,
        ritual_package_id: String(template.ritual_package_id ?? 'PKG-HAJJ-UMRAH-V1-DRAFT'),
        assigned_route_id: routeId,
        assigned_assembly_point_id: template.default_assembly_point_id ? String(template.default_assembly_point_id) : null,
        pref_locale: prefLocale,
        pref_volume_pct: prefVolumePct,
        pref_default_visual_mode: prefDefaultVisualMode,
        status: 'provisioned',
        current_stage_summary: 'Provisioned at checkout · awaiting first ritual confirmation',
        hotel_view_active: 1,
        started_at_sim_ms: now,
        ended_at_sim_ms: null,
        updated_at: new Date().toISOString(),
        watch_pool_status: watch.pool_status
      };
      state.journeys.unshift(journey);
      const job: JobRow = {
        id: jobId,
        watch_id: watch.id,
        journey_id: journeyId,
        template_id: String(template.id),
        channel_mode: 'hotel_provisioning_local',
        status: 'applied',
        created_sim_ms: now
      };
      state.jobs.unshift(job);
      // Bridge the guest/watch binding and seed the device with the journey plan
      watch.pool_status = 'assigned';
      watch.active_pilgrim_id = pilgrim.id;
      watch.active_group_id = pilgrim.group_id;
      watch.device_has_pilgrim_data = 1;
      watch.state_epoch += 1;
      watch.active_route_id = routeId;
      watch.synced_route_version = route?.version ?? 1;
      watch.synced_at_sim_ms = now;
      let device: JsonObject = {};
      try {
        device = watch.simulated_device_state_json ? (JSON.parse(watch.simulated_device_state_json) as JsonObject) : {};
      } catch {
        device = {};
      }
      const ritual = createInitialRitualState(journeyId, pathway, DRAFT_HAJJ_UMRAH_PACKAGE);
      device.stateEpoch = watch.state_epoch;
      device.navigationState = 'navigating';
      device.hasPilgrimData = true;
      device.activeRouteId = routeId;
      device.syncedAtSimMs = now;
      if (route) {
        device.storedRoutes = [{ id: routeId, version: route.version, publishedAtSimMs: route.publishedAtSimMs, waypoints: route.waypoints }];
      }
      device.journeyPlan = {
        journeyId,
        templateId: String(template.id),
        pathwayType: pathway,
        packageId: String(template.ritual_package_id ?? 'PKG-HAJJ-UMRAH-V1-DRAFT'),
        contentVersion: String(template.content_version ?? '1.0.0-draft'),
        approvalStatus: 'draft_synthetic',
        prefLocale,
        prefVolumePct,
        prefDefaultVisualMode
      };
      device.ritualState = ritual;
      watch.simulated_device_state_json = JSON.stringify(device);
      appendAudit(state, user, 'provision_journey', 'watch', watch.id);
      saveState();
      return { job, journey, operationalSyncQueued: false };
    }
  }

  // ---- Alerts / notifications ----
  if (pathname === '/api/v1/alerts' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'], 'alerts_list');
    return { alerts: listAlertsForUser(user, state) };
  }
  {
    const m = /^\/api\/v1\/alerts\/([^/]+)\/(acknowledge|escalate|takeover|close)$/.exec(pathname);
    if (m && method === 'POST') {
      requireRole(user, ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'], `alert_${m[2]}`);
      const alert = state.alerts.find((a) => a.id === decodeURIComponent(m[1]));
      if (!alert) throw apiError(404, 'NOT_FOUND', 'Alert not found', 'التنبيه غير موجود');
      const permitted = listAlertsForUser(user, state).some((a) => a.id === alert.id);
      if (!permitted) throw apiError(403, 'FORBIDDEN', 'Alert access is not permitted for your role', 'الوصول إلى هذا التنبيه غير مسموح لدورك');
      const now = clockNowMs(state);
      const action = m[2];
      if (action === 'acknowledge') {
        alert.status = 'acknowledged';
        alert.owner_user_id = user.id;
        alert.owner_role = user.role;
        alert.acknowledged_sim_ms = now;
      } else if (action === 'escalate') {
        alert.status = 'escalated';
        alert.escalated_sim_ms = now;
      } else if (action === 'takeover') {
        requireRole(user, ['operations_room_operator'], 'alert_tier2_takeover');
        alert.status = 'acknowledged';
        alert.owner_user_id = user.id;
        alert.owner_role = user.role;
        alert.acknowledged_sim_ms = now;
      } else if (action === 'close') {
        const status = body.status;
        if (status !== 'resolved' && status !== 'false_alarm') {
          throw apiError(400, 'VALIDATION_ERROR', 'status must be resolved or false_alarm', 'الحالة يجب أن تكون resolved أو false_alarm');
        }
        alert.status = status;
        alert.closed_sim_ms = now;
        if (!alert.owner_user_id) {
          alert.owner_user_id = user.id;
          alert.owner_role = user.role;
        }
      }
      appendAudit(state, user, `alert_${action}`, 'alert', alert.id);
      saveState();
      return { alert };
    }
  }
  if (pathname === '/api/v1/notifications' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'], 'notifications_list');
    return { notifications: listNotificationsForUser(user, state) };
  }

  // ---- Journey alerts ----
  if (pathname === '/api/v1/journey-alerts' && method === 'GET') {
    return { alerts: listJourneyAlertsForUser(user, state) };
  }
  {
    const m = /^\/api\/v1\/journey-alerts\/([^/]+)\/(acknowledge|escalate|disposition)$/.exec(pathname);
    if (m && method === 'POST') {
      const visible = listJourneyAlertsForUser(user, state);
      const alert = visible.find((a) => a.id === decodeURIComponent(m[1]));
      if (!alert) throw apiError(404, 'NOT_FOUND', 'Journey alert not found', 'بلاغ الرحلة غير موجود');
      if (alert.status === 'disposed') {
        throw apiError(400, 'VALIDATION_ERROR', 'Journey alert is already disposed', 'تم تحديد مصير البلاغ مسبقاً');
      }
      const now = clockNowMs(state);
      const action = m[2];
      if (action === 'acknowledge') {
        alert.status = 'acknowledged';
        alert.owner_user_id = user.id;
        alert.owner_role = user.role;
        alert.acknowledged_sim_ms = now;
      } else if (action === 'escalate') {
        requireRole(user, ['group_supervisor', 'hotel_operations_staff'], 'journey_alert_escalate');
        alert.status = 'escalated';
        alert.escalated_sim_ms = now;
      } else {
        const disposition = body.disposition;
        const note = typeof body.note === 'string' ? body.note.trim() : '';
        if (disposition !== 'resolved_with_assistance' && disposition !== 'handed_over' && disposition !== 'unresolved_escalated') {
          throw apiError(400, 'VALIDATION_ERROR', 'disposition is invalid', 'قيمة قرار التسليم غير صالحة');
        }
        if (!note) throw apiError(400, 'VALIDATION_ERROR', 'Mandatory disposition note is required', 'ملاحظة قرار التسليم إلزامية');
        alert.status = 'disposed';
        alert.closed_sim_ms = now;
      }
      appendAudit(state, user, `journey_alert_${action}`, 'journey_alerts', alert.id);
      saveState();
      return { alert };
    }
  }

  // ---- Journeys ----
  if (pathname === '/api/v1/journeys' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'group_supervisor', 'hotel_operations_staff'], 'journeys_list');
    if (user.role === 'operations_room_operator') return { journeys: state.journeys };
    if (user.role === 'group_supervisor') {
      return { journeys: state.journeys.filter((j) => user.groupIds.includes(j.group_id)) };
    }
    if (!hasJourneyOperationsCapability(user) || !user.hotelId) {
      throw apiError(403, 'FORBIDDEN', 'cap_journey_operations capability is required to view active hotel journeys', 'صلاحية عمليات الرحلات مطلوبة لعرض رحلات الفندق النشطة');
    }
    return { journeys: state.journeys.filter((j) => j.hotel_id === user.hotelId && j.hotel_view_active === 1 && j.status !== 'ended_return' && j.status !== 'anonymized') };
  }
  {
    const m = /^\/api\/v1\/journeys\/([^/]+)\/operational$/.exec(pathname);
    if (m && method === 'PATCH') {
      requireRole(user, ['hotel_operations_staff', 'operations_room_operator'], 'journey_operational_patch');
      if (user.role === 'hotel_operations_staff' && !hasJourneyOperationsCapability(user)) {
        throw apiError(403, 'FORBIDDEN', 'cap_journey_operations capability is required to perform operational journey changes', 'صلاحية عمليات الرحلات مطلوبة لتعديل العمليات المسموح بها');
      }
      const deniedKeys = Object.keys(body).filter((k) => !JOURNEY_OPS_ALLOWLIST.has(k));
      if (deniedKeys.length > 0) {
        throw apiError(403, 'FORBIDDEN', 'Operation denied: field(s) are outside the exclusive operational allowlist', 'الإجراء مرفوض: الحقول المطلوبة خارج القائمة المسموح بها حصرياً', { deniedKeys });
      }
      const journey = state.journeys.find((j) => j.id === decodeURIComponent(m[1]));
      if (!journey) throw apiError(404, 'NOT_FOUND', 'Journey not found', 'الرحلة غير موجودة');
      if (user.role === 'hotel_operations_staff' && journey.hotel_id !== user.hotelId) {
        throw apiError(403, 'FORBIDDEN', 'Cross-hotel access is strictly prohibited', 'الوصول إلى بيانات فندق آخر محظور تماماً');
      }
      if (journey.status === 'ended_return' || journey.status === 'anonymized') {
        throw apiError(403, 'FORBIDDEN', 'Closed or anonymized journeys cannot be modified or synced', 'لا يمكن تعديل أو مزامنة رحلة منتهية أو مجهّلة الهوية');
      }
      const routeGroup: Record<string, string> = { 'R-HARAM-01': 'G-1', 'R-MINA-01': 'G-2', 'R-ARAFAT-01': 'G-3', 'R-MUZD-01': 'G-4' };
      const apGroup: Record<string, string> = { 'AP-G-1': 'G-1', 'AP-G-2': 'G-2', 'AP-G-3': 'G-3', 'AP-G-4': 'G-4' };
      if ('assigned_route_id' in body) {
        if (body.assigned_route_id === null) journey.assigned_route_id = null;
        else {
          const rid = String(body.assigned_route_id ?? '').trim();
          if (!routeGroup[rid]) throw apiError(404, 'NOT_FOUND', 'Approved route not found', 'المسار المعتمد غير موجود');
          if (routeGroup[rid] !== journey.group_id) throw apiError(403, 'FORBIDDEN', 'Assigned route must belong to the pilgrim group', 'يجب أن يكون المسار ضمن مجموعة الحاج');
          journey.assigned_route_id = rid;
        }
      }
      if ('assigned_assembly_point_id' in body) {
        if (body.assigned_assembly_point_id === null) journey.assigned_assembly_point_id = null;
        else {
          const apid = String(body.assigned_assembly_point_id ?? '').trim();
          if (!apGroup[apid]) throw apiError(404, 'NOT_FOUND', 'Assembly point not found', 'نقطة التجمع غير موجودة');
          if (apGroup[apid] !== journey.group_id) throw apiError(403, 'FORBIDDEN', 'Assembly point must belong to the pilgrim group', 'يجب أن تكون نقطة التجمع ضمن مجموعة الحاج');
          journey.assigned_assembly_point_id = apid;
        }
      }
      if ('pref_locale' in body) {
        if (body.pref_locale !== 'ar' && body.pref_locale !== 'en') throw apiError(400, 'VALIDATION_ERROR', 'pref_locale must be ar or en', 'لغة التفضيل غير صالحة');
        journey.pref_locale = body.pref_locale;
      }
      if ('pref_volume_pct' in body) {
        const v = body.pref_volume_pct;
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 100) throw apiError(400, 'VALIDATION_ERROR', 'pref_volume_pct must be integer 0–100', 'مستوى الصوت غير صالح');
        journey.pref_volume_pct = v;
      }
      if ('pref_default_visual_mode' in body) {
        if (body.pref_default_visual_mode !== 'simple_primary' && body.pref_default_visual_mode !== 'high_contrast') {
          throw apiError(400, 'VALIDATION_ERROR', 'pref_default_visual_mode is invalid', 'وضع التباين البصري غير صالح');
        }
        journey.pref_default_visual_mode = body.pref_default_visual_mode;
      }
      let operationalSyncQueued = false;
      if (body.triggerOperationalSync === true) {
        const now = clockNowMs(state);
        const job: JobRow = {
          id: newId('OPS-STATIC', state),
          watch_id: journey.watch_id,
          journey_id: journey.id,
          template_id: journey.template_id,
          channel_mode: 'hotel_provisioning_local',
          status: 'applied',
          created_sim_ms: now
        };
        state.jobs.unshift(job);
        const watch = state.watches.find((w) => w.id === journey.watch_id);
        if (watch && typeof watch.simulated_device_state_json === 'string') {
          try {
            const device = JSON.parse(watch.simulated_device_state_json) as JsonObject;
            const plan = (device.journeyPlan ?? null) as JsonObject | null;
            if (plan) {
              device.journeyPlan = { ...plan, prefLocale: journey.pref_locale, prefVolumePct: journey.pref_volume_pct, prefDefaultVisualMode: journey.pref_default_visual_mode };
            }
            device.syncedAtSimMs = now;
            watch.simulated_device_state_json = JSON.stringify(device);
          } catch {
            // ignore
          }
        }
        operationalSyncQueued = true;
      }
      journey.updated_at = new Date().toISOString();
      appendAudit(state, user, 'journey_operational_patch', 'pilgrim_journeys', journey.id);
      saveState();
      return { journey, operationalSyncQueued };
    }
  }

  // ---- Ritual packages & templates ----
  if (pathname === '/api/v1/ritual-packages' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'ritual_packages_list');
    return { packages: fixtures.ritualPackages };
  }
  if (pathname === '/api/v1/journey-templates' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'system_admin', 'hotel_inventory_staff', 'hotel_operations_staff'], 'journey_templates_list');
    return { templates: fixtures.journeyTemplates };
  }

  // ---- Pilgrims / medical / PDPL ----
  if (pathname === '/api/v1/pilgrims' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'system_admin', 'group_supervisor', 'hotel_inventory_staff', 'hotel_operations_staff'], 'pilgrims_list');
    return { pilgrims: listPilgrimsForUser(user, state) };
  }
  {
    const m = /^\/api\/v1\/pilgrims\/([^/]+)\/medical$/.exec(pathname);
    if (m && method === 'GET') {
      requireRole(user, ['operations_room_operator', 'system_admin'], 'pilgrim_medical_read');
      const pilgrim = state.pilgrims.find((p) => p.id === decodeURIComponent(m[1]));
      if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Pilgrim not found', 'الحاج غير موجود');
      appendAudit(state, user, 'pilgrim_medical_read', 'pilgrim', pilgrim.id);
      saveState();
      return { medical: medicalFor(pilgrim) };
    }
  }
  {
    const m = /^\/api\/v1\/pilgrims\/([^/]+)\/medical\/consent$/.exec(pathname);
    if (m && method === 'PUT') {
      requireRole(user, ['operations_room_operator', 'system_admin'], 'pilgrim_medical_consent');
      const pilgrim = state.pilgrims.find((p) => p.id === decodeURIComponent(m[1]));
      if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Pilgrim not found', 'الحاج غير موجود');
      if (typeof body.consentGranted !== 'boolean') {
        throw apiError(400, 'VALIDATION_ERROR', 'consentGranted must be boolean', 'قيمة الموافقة يجب أن تكون منطقية');
      }
      const updated = medicalFor(pilgrim);
      updated.consentGranted = body.consentGranted;
      if (!body.consentGranted) {
        updated.bloodType = null;
        updated.chronicIllnesses = null;
      }
      appendAudit(state, user, 'pilgrim_medical_consent', 'pilgrim', pilgrim.id);
      saveState();
      return { medical: updated };
    }
  }
  {
    const m = /^\/api\/v1\/pilgrims\/([^/]+)\/tracks$/.exec(pathname);
    if (m && method === 'GET') {
      requireRole(user, ['operations_room_operator', 'system_admin', 'group_supervisor'], 'pilgrim_tracks_read');
      const pilgrim = state.pilgrims.find((p) => p.id === decodeURIComponent(m[1]));
      if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Pilgrim not found', 'الحاج غير موجود');
      ensurePilgrimAccess(user, pilgrim);
      return { pilgrimId: pilgrim.id, isAnonymized: Boolean(pilgrim.is_anonymized), tracks: [] };
    }
  }
  if (pathname === '/api/v1/pdpl/retention-candidates' && method === 'GET') {
    requireRole(user, ['system_admin'], 'pdpl_retention_list');
    return { retentionDays: fixtures.pdpl.retentionDays ?? 90, simNowMs: clockNowMs(state), candidates: [] };
  }
  {
    const m = /^\/api\/v1\/pdpl\/pilgrims\/([^/]+)\/anonymize$/.exec(pathname);
    if (m && method === 'POST') {
      requireRole(user, ['system_admin'], 'pdpl_pilgrim_anonymize');
      const pilgrim = state.pilgrims.find((p) => p.id === decodeURIComponent(m[1]));
      if (!pilgrim) throw apiError(404, 'NOT_FOUND', 'Pilgrim not found', 'الحاج غير موجود');
      pilgrim.is_anonymized = true;
      pilgrim.name = null;
      pilgrim.passport_id = null;
      pilgrim.external_ref_id = null;
      pilgrim.anonymized_token = `ANON-${pilgrim.id}`;
      for (const watch of state.watches) {
        if (watch.active_pilgrim_id === pilgrim.id) {
          watch.pool_status = 'returned_pending_reset';
          watch.active_pilgrim_id = null;
          watch.active_group_id = null;
        }
      }
      appendAudit(state, user, 'pdpl_pilgrim_anonymize', 'pilgrim', pilgrim.id);
      saveState();
      return { anonymized: true, pilgrimId: pilgrim.id, anonymizedToken: pilgrim.anonymized_token };
    }
  }

  // ---- Reports / audit / simulation / assistant ----
  if (pathname === '/api/v1/reports/daily' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'system_admin', 'ministry_viewer'], 'reports_daily_read');
    return buildReport(state);
  }
  if (pathname === '/api/v1/audit-logs' && method === 'GET') {
    requireRole(user, ['system_admin'], 'audit_logs_read');
    return { logs: state.auditLogs };
  }
  if (pathname === '/api/v1/simulation/scenarios/run' && method === 'POST') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'simulation_scenario_run');
    return { ...fixtures.scenarioResult };
  }
  if (pathname === '/api/v1/simulation/assistant/evaluate' && method === 'POST') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'assistant_benchmark_run');
    return { ...fixtures.assistantEvaluation };
  }
  if (pathname === '/api/v1/assistant/chat' && method === 'POST') {
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) throw apiError(400, 'VALIDATION_ERROR', 'query is required', 'الاستعلام مطلوب');
    const context = (body.context && typeof body.context === 'object' ? body.context : {}) as JsonObject;
    const pathway: PathwayType = PATHWAYS.includes(context.pathwayType as PathwayType) ? (context.pathwayType as PathwayType) : 'umrah';
    const initial = createInitialRitualState('J-ASSISTANT', pathway, DRAFT_HAJJ_UMRAH_PACKAGE);
    const validStageIds = DRAFT_HAJJ_UMRAH_PACKAGE.pathways[pathway].stages.map((s) => s.stageId);
    const stageId = typeof context.currentStageId === 'string' && validStageIds.includes(context.currentStageId) ? context.currentStageId : null;
    const contextualState = stageId ? { ...initial, currentStageId: stageId } : initial;
    const deterministic = queryBoundedAssistant(query, contextualState, DRAFT_HAJJ_UMRAH_PACKAGE, true);
    return { ...deterministic, source: 'deterministic', aiConfigured: false };
  }

  // ---- Map / hotels / settings ----
  if (pathname === '/api/v1/map/status' && method === 'GET') {
    return {
      installed: false,
      staticDemo: true,
      verified: false,
      source: null,
      license: null,
      attribution: null,
      bounds: null,
      minZoom: null,
      maxZoom: null,
      message: sessionUser()?.locale === 'ar'
        ? 'بلاطات الخريطة غير المدمجة غير مرفقة مع هذا العرض التجريبي الثابت في المتصفح. تبقى مواقع الساعات الوهمية متاحة أدناه.'
        : 'Offline map tiles are not bundled with this static browser demo. Synthetic watch positions remain available below.'
    };
  }
  if (pathname === '/api/v1/hotels' && method === 'GET') {
    return { hotels: fixtures.hotels };
  }
  if (pathname === '/api/v1/settings' && method === 'GET') {
    requireRole(user, ['operations_room_operator', 'system_admin'], 'settings_list');
    return { settings: state.settings };
  }

  throw apiError(404, 'NOT_FOUND', `Static demo has no handler for ${method} ${pathname}`, 'هذا المسار غير متاح في العرض التجريبي الثابت');
}
