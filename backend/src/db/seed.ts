import { pathToFileURL } from 'node:url';
import type { WatchState, WaypointRoute } from '@spw/watch-core';
import { loadConfig } from '../config.ts';
import { openDatabase, applySchema, withImmediateTransaction, type SqliteDb } from './client.ts';
import { encryptField } from '../crypto/field-crypto.ts';
import { hashPassword } from '../crypto/password.ts';
import { seedDatabaseV2 } from './seed-v2.ts';

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'ismail1*';

export const BASE_SIM_MS = Date.UTC(2026, 5, 1, 6, 0, 0);

// Synthetic demo route coordinates (illustrative placeholders for simulation;
// offline map coverage & bounds are NEVER claimed verified here — see data/PRE-DEMO-GATES.md).
const SYNTHETIC_ROUTES: Array<{
  id: string;
  groupId: string;
  nameEn: string;
  nameAr: string;
  version: number;
  waypoints: WaypointRoute['waypoints'];
}> = [
  {
    id: 'R-HARAM-01',
    groupId: 'G-1',
    nameEn: 'Haram Corridor (Synthetic)',
    nameAr: 'مسار الحرم (وهمي)',
    version: 1,
    waypoints: [
      { lat: 21.4225, lon: 39.8262, labelEn: 'Start Gate A', labelAr: 'بوابة البداية أ' },
      { lat: 21.4234, lon: 39.8270, labelEn: 'Turn 1', labelAr: 'منعطف 1' },
      { lat: 21.4243, lon: 39.8278, labelEn: 'Assembly Point 1', labelAr: 'نقطة التجمع 1' }
    ]
  },
  {
    id: 'R-MINA-01',
    groupId: 'G-2',
    nameEn: 'Mina Camp Walk (Synthetic)',
    nameAr: 'مسار مخيم منى (وهمي)',
    version: 1,
    waypoints: [
      { lat: 21.4133, lon: 39.8933, labelEn: 'Camp Gate', labelAr: 'بوابة المخيم' },
      { lat: 21.4142, lon: 39.8942, labelEn: 'Midpoint', labelAr: 'منتصف المسار' },
      { lat: 21.4151, lon: 39.8951, labelEn: 'Assembly Point 2', labelAr: 'نقطة التجمع 2' }
    ]
  },
  {
    id: 'R-ARAFAT-01',
    groupId: 'G-3',
    nameEn: 'Arafat Route (Synthetic)',
    nameAr: 'مسار عرفات (وهمي)',
    version: 1,
    waypoints: [
      { lat: 21.3549, lon: 39.9841, labelEn: 'Arafat Start', labelAr: 'بداية عرفات' },
      { lat: 21.3558, lon: 39.9850, labelEn: 'Arafat Mid', labelAr: 'منتصف عرفات' },
      { lat: 21.3567, lon: 39.9859, labelEn: 'Assembly Point 3', labelAr: 'نقطة التجمع 3' }
    ]
  },
  {
    id: 'R-MUZD-01',
    groupId: 'G-4',
    nameEn: 'Muzdalifah Route (Synthetic)',
    nameAr: 'مسار مزدلفة (وهمي)',
    version: 1,
    waypoints: [
      { lat: 21.3925, lon: 39.9367, labelEn: 'Muzdalifah Start', labelAr: 'بداية مزدلفة' },
      { lat: 21.3934, lon: 39.9375, labelEn: 'Muzdalifah End', labelAr: 'نهاية مزدلفة' }
    ]
  }
];

function makeInitialWatchState(watchId: string, route: WaypointRoute, hasPilgrimData: boolean): WatchState {
  const start = route.waypoints[0];
  return {
    watchId,
    stateEpoch: 1,
    navigationState: hasPilgrimData ? 'navigating' : 'idle',
    sosActive: false,
    activeSosAlertId: null,
    lowBatteryActive: false,
    outdatedRouteWarning: false,
    latestKnownServerRouteVersion: route.version,
    position: { lat: start.lat, lon: start.lon },
    headingDegrees: 0,
    batteryPct: 95,
    isConnected: true,
    dutyCycleMode: 'normal',
    storedRoutes: hasPilgrimData ? [route] : [],
    activeRouteId: hasPilgrimData ? route.id : null,
    syncedAtSimMs: hasPilgrimData ? BASE_SIM_MS : null,
    offRouteSinceSimMs: null,
    sosPressStartedSimMs: null,
    sosTriggeredSimMs: null,
    nextUplinkDueSimMs: BASE_SIM_MS + 5 * 60_000,
    seq: 0,
    offlineQueue: [],
    hasPilgrimData
  };
}

export function seedDatabase(db: SqliteDb, fieldEncKey: Buffer): void {
  const nowIso = new Date().toISOString();
  const demoPassHash = hashPassword(DEMO_PASSWORD);

  withImmediateTransaction(db, () => {
    // 1. Simulation clock state (id = 1)
    db.prepare(`
      INSERT OR IGNORE INTO simulation_clock_state (id, sim_now_ms, speed_multiplier, is_paused, updated_at)
      VALUES (1, ?, 1, 0, ?)
    `).run(BASE_SIM_MS, nowIso);

    // 2. D-028 admin-configurable default system settings
    const settings: Array<[string, string]> = [
      ['sos_long_press_seconds', '3'],
      ['sos_escalation_minutes', '3'],
      ['sos_reflag_minutes', '2'],
      ['off_route_distance_meters', '30'],
      ['off_route_confirm_seconds', '60'],
      ['off_route_escalation_minutes', '5'],
      ['low_battery_pct', '20'],
      ['lost_connection_minutes', '15'],
      ['outdated_route_days', '30'],
      ['duty_cycle_normal_minutes', '5'],
      ['duty_cycle_sos_seconds', '30'],
      ['duty_cycle_standby_minutes', '60'],
      ['pdpl_retention_days', '90']
    ];
    const insertSetting = db.prepare(`
      INSERT OR IGNORE INTO system_settings (key, value, updated_by_user_id, updated_at)
      VALUES (?, ?, NULL, ?)
    `);
    for (const [k, v] of settings) {
      insertSetting.run(k, v, nowIso);
    }

    // 3. Three synthetic hotels with distinct capability profiles (D-023, D-027)
    const hotels = [
      {
        id: 'H-INV',
        code: 'INV-01',
        nameEn: 'Al-Noor Hotel (Inventory Only)',
        nameAr: 'فندق النور (مخزون فقط)',
        lat: 21.4215,
        lon: 39.8250,
        tier1: 'supervisor_only',
        caps: [0, 0, 0, 0, 0, 0]
      },
      {
        id: 'H-MON',
        code: 'MON-02',
        nameEn: 'Al-Safwa Hotel (Monitoring Enabled)',
        nameAr: 'فندق الصفوة (مراقبة مفعّلة)',
        lat: 21.4230,
        lon: 39.8285,
        tier1: 'supervisor_only',
        caps: [1, 1, 1, 1, 0, 1]
      },
      {
        id: 'H-SOS',
        code: 'SOS-03',
        nameEn: 'Al-Haramain Hotel (SOS Enabled)',
        nameAr: 'فندق الحرمين (طوارئ مفعّلة)',
        lat: 21.4250,
        lon: 39.8260,
        tier1: 'co_tier1',
        caps: [1, 1, 1, 1, 1, 0]
      }
    ];
    // Review Step 8 / section 10 defect 5: cap_journey_operations = 1 for exactly one seeded
    // hotel (H-MON, Al-Safwa) so a hotel operations account can demonstrate Feature 002.
    // H-INV and H-SOS stay 0, and HOS-only capability gating remains enforced in context.ts.
    const insertHotel = db.prepare(`
      INSERT OR IGNORE INTO hotels (
        id, name_en, name_ar, code, lat, lon, tier1_routing_mode,
        cap_device_health, cap_live_location, cap_route_compliance_off_route,
        cap_sos_awareness_readonly, cap_sos_response, cap_journey_operations,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const h of hotels) {
      insertHotel.run(h.id, h.nameEn, h.nameAr, h.code, h.lat, h.lon, h.tier1, ...h.caps, nowIso, nowIso);
    }

    // 4. Groups, routes & assembly points
    const insertGroup = db.prepare(`
      INSERT OR IGNORE INTO pilgrim_groups (id, name_en, name_ar, default_route_id, tier1_routing_mode, created_at)
      VALUES (?, ?, ?, NULL, NULL, ?)
    `);
    insertGroup.run('G-1', 'Group 1 — Haram', 'المجموعة 1 — الحرم', nowIso);
    insertGroup.run('G-2', 'Group 2 — Mina', 'المجموعة 2 — منى', nowIso);
    insertGroup.run('G-3', 'Group 3 — Arafat', 'المجموعة 3 — عرفات', nowIso);
    insertGroup.run('G-4', 'Group 4 — Muzdalifah', 'المجموعة 4 — مزدلفة', nowIso);

    const insertRoute = db.prepare(`
      INSERT OR IGNORE INTO waypoint_routes (
        id, group_id, name_en, name_ar, version, waypoints_json, published_at_sim_ms, is_approved, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    const insertAp = db.prepare(`
      INSERT OR IGNORE INTO assembly_points (id, group_id, name_en, name_ar, lat, lon, radius_m)
      VALUES (?, ?, ?, ?, ?, ?, 20)
    `);
    for (const r of SYNTHETIC_ROUTES) {
      insertRoute.run(r.id, r.groupId, r.nameEn, r.nameAr, r.version, JSON.stringify(r.waypoints), BASE_SIM_MS, nowIso);
      db.prepare('UPDATE pilgrim_groups SET default_route_id = ? WHERE id = ?').run(r.id, r.groupId);
      const ap = r.waypoints[r.waypoints.length - 1];
      insertAp.run(`AP-${r.groupId}`, r.groupId, ap.labelEn ?? 'Assembly Point', ap.labelAr ?? 'نقطة التجمع', ap.lat, ap.lon);
    }

    // 5. Six RBAC roles demo logins (strictly 6 roles — D-040)
    const users: Array<[string, string, string, string, string | null, string]> = [
      ['U-OPS', 'ops', 'Operations Room Operator', 'operations_room_operator', null, 'en'],
      ['U-ADM', 'admin', 'System Administrator', 'system_admin', null, 'en'],
      ['U-MV', 'viewer', 'Ministry Viewer', 'ministry_viewer', null, 'en'],
      ['U-GS1', 'supervisor1', 'Group Supervisor 1', 'group_supervisor', null, 'ar'],
      ['U-GS2', 'supervisor2', 'Group Supervisor 2', 'group_supervisor', null, 'en'],
      ['U-HIS-INV', 'his_inv', 'Inventory Staff (Al-Noor)', 'hotel_inventory_staff', 'H-INV', 'en'],
      ['U-HOS-INV', 'hos_inv', 'Ops Staff (Al-Noor)', 'hotel_operations_staff', 'H-INV', 'en'],
      ['U-HIS-MON', 'his_mon', 'Inventory Staff (Al-Safwa)', 'hotel_inventory_staff', 'H-MON', 'en'],
      ['U-HOS-MON', 'hos_mon', 'Ops Staff (Al-Safwa)', 'hotel_operations_staff', 'H-MON', 'en'],
      ['U-HIS-SOS', 'his_sos', 'Inventory Staff (Al-Haramain)', 'hotel_inventory_staff', 'H-SOS', 'en'],
      ['U-HOS-SOS', 'hos_sos', 'Ops Staff (Al-Haramain)', 'hotel_operations_staff', 'H-SOS', 'en']
    ];
    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (id, username, display_name, password_hash, role, hotel_id, locale, is_active, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);
    for (const [id, username, displayName, role, hotelId, locale] of users) {
      insertUser.run(id, username, displayName, demoPassHash, role, hotelId, locale, nowIso);
    }
    db.prepare('INSERT OR IGNORE INTO user_group_assignments (user_id, group_id) VALUES (?, ?)').run('U-GS1', 'G-1');
    db.prepare('INSERT OR IGNORE INTO user_group_assignments (user_id, group_id) VALUES (?, ?)').run('U-GS1', 'G-2');
    db.prepare('INSERT OR IGNORE INTO user_group_assignments (user_id, group_id) VALUES (?, ?)').run('U-GS2', 'G-3');
    db.prepare('INSERT OR IGNORE INTO user_group_assignments (user_id, group_id) VALUES (?, ?)').run('U-GS2', 'G-4');

    // 6. 50 synthetic pilgrims, hotel stays, optional consented medical profiles, watch pool
    const bloodTypes = ['A+', 'O+', 'B+', 'AB+', 'O-'];
    const hotelIds = ['H-SOS', 'H-MON', 'H-INV'];
    const groupIds = ['G-1', 'G-2', 'G-3', 'G-4'];

    const insertPilgrim = db.prepare(`
      INSERT OR IGNORE INTO pilgrims (
        id, name_enc, passport_id_enc, external_ref_id_enc, group_id,
        accommodation_room, accommodation_camp, accommodation_tent,
        anonymized_token, is_anonymized, anonymized_at, created_at_sim_ms, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?, ?)
    `);
    const insertStay = db.prepare(`
      INSERT OR IGNORE INTO hotel_stays (
        id, pilgrim_id, hotel_id, room, status, hotel_view_active, started_at_sim_ms, ended_at_sim_ms
      ) VALUES (?, ?, ?, ?, 'active', 1, ?, NULL)
    `);
    const insertMedical = db.prepare(`
      INSERT OR IGNORE INTO pilgrim_medical_profiles (
        pilgrim_id, blood_type_enc, chronic_illnesses_enc, consent_granted,
        consent_granted_at, consent_revoked_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?)
    `);
    const insertWatch = db.prepare(`
      INSERT OR IGNORE INTO watches (
        id, pool_status, current_hotel_id, kept_by_pilgrim_id, inventory_ownership_type,
        battery_pct, connection_status, duty_cycle_mode, active_route_id, synced_route_version,
        synced_at_sim_ms, state_epoch, device_has_pilgrim_data, simulated_device_state_json,
        last_seen_sim_ms, last_lat, last_lon
      ) VALUES (?, ?, ?, NULL, 'unspecified', 95, 'connected', 'normal', ?, ?, ?, 1, ?, ?, ?, ?, ?)
    `);
    const insertWatchHotel = db.prepare(`
      INSERT OR IGNORE INTO watch_hotel_assignments (id, watch_id, hotel_id, assigned_at_sim_ms, released_at_sim_ms, release_reason)
      VALUES (?, ?, ?, ?, NULL, NULL)
    `);
    const insertWatchPilgrim = db.prepare(`
      INSERT OR IGNORE INTO watch_pilgrim_assignments (
        id, watch_id, hotel_id, pilgrim_id, started_at_sim_ms, ended_at_sim_ms, end_reason, active_in_hotel_view
      ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 1)
    `);
    const insertLifecycle = db.prepare(`
      INSERT OR IGNORE INTO watch_lifecycle_events (
        id, watch_id, hotel_id, event_type, actor_user_id, device_status_note, sim_timestamp_ms, wall_timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 1; i <= 50; i++) {
      const pId = `P-${String(i).padStart(4, '0')}`;
      const wId = `W-${String(i).padStart(4, '0')}`;
      const hotelId = hotelIds[(i - 1) % hotelIds.length];
      const groupId = groupIds[(i - 1) % groupIds.length];
      const routeMeta = SYNTHETIC_ROUTES[(i - 1) % SYNTHETIC_ROUTES.length];
      const route: WaypointRoute = {
        id: routeMeta.id,
        version: routeMeta.version,
        publishedAtSimMs: BASE_SIM_MS,
        waypoints: routeMeta.waypoints
      };
      const room = `R${100 + i}`;

      insertPilgrim.run(
        pId,
        encryptField(`Synthetic Pilgrim ${i}`, fieldEncKey),
        encryptField(`SYN-PASS-${String(i).padStart(5, '0')}`, fieldEncKey),
        encryptField(`EXT-NUSUK-${String(i).padStart(4, '0')}`, fieldEncKey),
        groupId,
        room,
        `CAMP-${((i - 1) % 4) + 1}`,
        `TENT-${i}`,
        BASE_SIM_MS,
        nowIso,
        nowIso
      );
      insertStay.run(`STAY-${pId}`, pId, hotelId, room, BASE_SIM_MS);

      const consented = i <= 20;
      insertMedical.run(
        pId,
        consented ? encryptField(bloodTypes[i % bloodTypes.length], fieldEncKey) : null,
        consented ? encryptField(i % 2 === 0 ? 'Hypertension (synthetic)' : 'Diabetes Type 2 (synthetic)', fieldEncKey) : null,
        consented ? 1 : 0,
        consented ? nowIso : null,
        nowIso
      );

      // Leave pilgrims 46-50 checked in without watches so HIS can test pre-assignment visibility
      const hasWatch = i <= 45;
      const startWp = route.waypoints[0];
      insertWatch.run(
        wId,
        hasWatch ? 'assigned' : 'available',
        hotelId,
        hasWatch ? route.id : null,
        hasWatch ? route.version : null,
        hasWatch ? BASE_SIM_MS : null,
        hasWatch ? 1 : 0,
        JSON.stringify(makeInitialWatchState(wId, route, hasWatch)),
        hasWatch ? BASE_SIM_MS : null,
        hasWatch ? startWp.lat : null,
        hasWatch ? startWp.lon : null
      );
      insertWatchHotel.run(`WHA-${wId}`, wId, hotelId, BASE_SIM_MS);
      insertLifecycle.run(`WLE-POOL-${wId}`, wId, hotelId, 'pool_assigned', 'U-ADM', 'Initial demo pool', BASE_SIM_MS, nowIso);
      if (hasWatch) {
        insertWatchPilgrim.run(`WPA-${wId}`, wId, hotelId, pId, BASE_SIM_MS);
        insertLifecycle.run(`WLE-ISS-${wId}`, wId, hotelId, 'issued_to_pilgrim', 'U-ADM', 'Initial demo issue', BASE_SIM_MS, nowIso);
      }
    }

    // Extra spare watches for return / reset / maintenance / Keep-the-Watch demos
    for (let i = 51; i <= 56; i++) {
      const wId = `W-${String(i).padStart(4, '0')}`;
      const hotelId = hotelIds[(i - 1) % hotelIds.length];
      const routeMeta = SYNTHETIC_ROUTES[0];
      const route: WaypointRoute = {
        id: routeMeta.id,
        version: routeMeta.version,
        publishedAtSimMs: BASE_SIM_MS,
        waypoints: routeMeta.waypoints
      };
      insertWatch.run(
        wId,
        'available',
        hotelId,
        null,
        null,
        null,
        0,
        JSON.stringify(makeInitialWatchState(wId, route, false)),
        null,
        null,
        null
      );
      insertWatchHotel.run(`WHA-${wId}`, wId, hotelId, BASE_SIM_MS);
      insertLifecycle.run(`WLE-POOL-${wId}`, wId, hotelId, 'pool_assigned', 'U-ADM', 'Spare pool watch', BASE_SIM_MS, nowIso);
    }

    // 7. Additive Feature 002 seed (draft package, templates, settings)
    seedDatabaseV2(db);
  });
}

// Allow direct CLI execution: npm run db:seed
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);
  applySchema(db);
  seedDatabase(db, config.fieldEncKey);
  db.close();
  console.log(`Seeded synthetic Smart Pilgrim Watch demo database at ${config.dbPath}`);
}
