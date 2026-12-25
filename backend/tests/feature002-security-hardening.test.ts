import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

interface ParsedSseEvent {
  event: string;
  data: string;
}

class SseReader {
  private readonly controller = new AbortController();
  private readonly decoder = new TextDecoder();
  private buffer = '';
  private readonly events: ParsedSseEvent[] = [];
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private loopPromise: Promise<void> | null = null;

  async connect(url: string, cookie: string): Promise<void> {
    const res = await fetch(url, {
      headers: { cookie },
      signal: this.controller.signal
    });
    if (!res.ok || !res.body) {
      throw new Error(`SSE connect failed: HTTP ${res.status}`);
    }
    this.reader = res.body.getReader();
    this.loopPromise = this.pump();
  }

  private async pump(): Promise<void> {
    try {
      while (this.reader) {
        const { done, value } = await this.reader.read();
        if (done) break;
        this.buffer += this.decoder.decode(value, { stream: true });
        let sepIdx = this.buffer.indexOf('\n\n');
        while (sepIdx !== -1) {
          const chunk = this.buffer.slice(0, sepIdx);
          this.buffer = this.buffer.slice(sepIdx + 2);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of chunk.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length > 0) {
            this.events.push({ event: eventName, data: dataLines.join('\n') });
          }
          sepIdx = this.buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Aborted during cleanup
    }
  }

  async waitFor(predicate: (e: ParsedSseEvent) => boolean, timeoutMs = 2000): Promise<ParsedSseEvent> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = this.events.find(predicate);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for SSE event after ${timeoutMs}ms (received ${this.events.length} events)`);
  }

  listByEvent(eventName: string): ParsedSseEvent[] {
    return this.events.filter((e) => e.event === eventName);
  }

  async close(): Promise<void> {
    this.controller.abort();
    if (this.reader) {
      try {
        await this.reader.cancel();
      } catch {
        // ignore abort error
      }
    }
    if (this.loopPromise) {
      await this.loopPromise;
    }
  }
}

describe('Feature 002 Security Hardening (TDD Option 1)', () => {
  it('Finding 1 (HIGH): blocks SSE journey_alert_updated for HOS when cap_journey_operations = 0 and enforces mid-stream toggle', async () => {
    const inst = await createTestApp();
    const opsStream = new SseReader();
    const hosSosStream = new SseReader();
    const hosMonStream = new SseReader();
    try {
      const baseUrl = await inst.app.listen({ host: '127.0.0.1', port: 0 });
      const opsCookie = await loginAs(inst.app, 'ops');
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');
      const hosSosCookie = await loginAs(inst.app, 'hos_sos');
      const hosMonCookie = await loginAs(inst.app, 'hos_mon');

      // Ensure H-SOS and H-MON have cap_journey_operations: H-MON = 1 (Step 8), H-SOS = 0
      const capCheck = inst.db
        .prepare("SELECT id, cap_journey_operations FROM hotels WHERE id IN ('H-SOS', 'H-MON')")
        .all() as Array<{ id: string; cap_journey_operations: number }>;
      for (const h of capCheck) {
        if (h.id === 'H-MON') expect(h.cap_journey_operations).toBe(1);
        else expect(h.cap_journey_operations).toBe(0);
      }

      // Connect all 3 streams and wait for initial clock_tick
      await opsStream.connect(`${baseUrl}/api/v1/stream`, opsCookie);
      await hosSosStream.connect(`${baseUrl}/api/v1/stream`, hosSosCookie);
      await hosMonStream.connect(`${baseUrl}/api/v1/stream`, hosMonCookie);
      await Promise.all([
        opsStream.waitFor((e) => e.event === 'clock_tick'),
        hosSosStream.waitFor((e) => e.event === 'clock_tick'),
        hosMonStream.waitFor((e) => e.event === 'clock_tick')
      ]);

      // Assign + provision an H-SOS watch
      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayRow = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1")
        .get() as { pilgrim_id: string };
      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };

      const assignRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/assign-pilgrim`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id }
      });
      expect(assignRes.statusCode).toBe(200);
      const epoch = assignRes.json().watch.state_epoch as number;

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      expect(provRes.statusCode).toBe(200);
      const journeyId = provRes.json().journey.id as string;
      const provEpoch = (provRes.json().stateEpoch as number) ?? epoch;

      // 1. Trigger alert #1 while H-SOS cap_journey_operations = 0
      const up1 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'SSE-CAP-1',
          stateEpoch: provEpoch,
          simTimestampMs: inst.ctx.clockService.nowMs(),
          eventType: 'guide_referral',
          compactPayload: { journeyId, stageCode: 'umrah_tawaf' }
        }
      });
      expect(up1.statusCode).toBe(200);
      const alert1Id = up1.json().journeyAlertId as string;

      await opsStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alert1Id));
      await new Promise((r) => setTimeout(r, 150));

      expect(hosSosStream.listByEvent('journey_alert_updated')).toHaveLength(0);
      expect(hosMonStream.listByEvent('journey_alert_updated')).toHaveLength(0);

      // 2. Enable cap_journey_operations = 1 for H-SOS and trigger alert #2
      const enableRes = await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: admCookie },
        payload: { cap_journey_operations: true }
      });
      expect(enableRes.statusCode).toBe(200);

      const up2 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'SSE-CAP-2',
          stateEpoch: provEpoch,
          simTimestampMs: inst.ctx.clockService.nowMs(),
          eventType: 'guide_referral',
          compactPayload: { journeyId, stageCode: 'umrah_sai' }
        }
      });
      expect(up2.statusCode).toBe(200);
      const alert2Id = up2.json().journeyAlertId as string;

      await hosSosStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alert2Id));
      expect(hosMonStream.listByEvent('journey_alert_updated')).toHaveLength(0);

      // 3. Disable cap_journey_operations = 0 mid-stream and trigger alert #3
      const disableRes = await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: admCookie },
        payload: { cap_journey_operations: false }
      });
      expect(disableRes.statusCode).toBe(200);

      const up3 = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'SSE-CAP-3',
          stateEpoch: provEpoch,
          simTimestampMs: inst.ctx.clockService.nowMs(),
          eventType: 'ritual_sequence_conflict',
          compactPayload: { journeyId, stageCode: 'umrah_halq' }
        }
      });
      expect(up3.statusCode).toBe(200);
      const alert3Id = up3.json().journeyAlertId as string;

      await opsStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alert3Id));
      await new Promise((r) => setTimeout(r, 150));

      expect(hosSosStream.listByEvent('journey_alert_updated').some((e) => e.data.includes(alert3Id))).toBe(false);
    } finally {
      await Promise.all([opsStream.close(), hosSosStream.close(), hosMonStream.close()]);
      await inst.close();
    }
  });

  it('Finding 2 (HIGH): validates wire-supplied compactPayload.journeyId ownership, status, and anonymization', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');
      const hisMonCookie = await loginAs(inst.app, 'his_mon');

      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };

      // Watch A (H-SOS): assigned + active journeyA
      const watchA = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayA = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1")
        .get() as { pilgrim_id: string };
      const assignA = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchA.id}/assign-pilgrim`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayA.pilgrim_id }
      });
      expect(assignA.statusCode).toBe(200);
      const provA = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchA.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayA.pilgrim_id, templateId: tplRow.id }
      });
      expect(provA.statusCode).toBe(200);
      const epochA = provA.json().stateEpoch as number;
      const journeyA = provA.json().journey.id as string;
      const initialStageA = provA.json().journey.current_stage_summary as string;

      // Watch B (H-MON): available watch with NO active journey
      const watchB = inst.db
        .prepare("SELECT id, state_epoch FROM watches WHERE current_hotel_id = 'H-MON' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string; state_epoch: number };

      const simNow = inst.ctx.clockService.nowMs();

      // 1. Missing journeyId -> controlled 404 NOT_FOUND (not 500 SQLite FK error)
      const missingRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchB.id,
          clientEventId: 'FIOT-VAL-MISSING',
          stateEpoch: watchB.state_epoch,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: 'JRN-NONEXISTENT', stageCode: 'umrah_tawaf' }
        }
      });
      expect(missingRes.statusCode).toBe(404);
      expect(missingRes.json().error.code).toBe('NOT_FOUND');

      // 2. Blank / invalid journeyId -> 400 VALIDATION_ERROR
      const blankRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchB.id,
          clientEventId: 'FIOT-VAL-BLANK',
          stateEpoch: watchB.state_epoch,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: '   ', stageCode: 'umrah_tawaf' }
        }
      });
      expect(blankRes.statusCode).toBe(400);
      expect(blankRes.json().error.code).toBe('VALIDATION_ERROR');

      // 3. Cross-watch / cross-pilgrim / cross-hotel journeyId -> 403 FORBIDDEN + journeyA unchanged
      const crossRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchB.id,
          clientEventId: 'FIOT-VAL-CROSS',
          stateEpoch: watchB.state_epoch,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: journeyA, stageCode: 'umrah_halq' }
        }
      });
      expect(crossRes.statusCode).toBe(403);
      expect(crossRes.json().error.code).toBe('FORBIDDEN');
      const journeyAAfterCross = inst.db
        .prepare('SELECT current_stage_summary FROM pilgrim_journeys WHERE id = ?')
        .get(journeyA) as { current_stage_summary: string };
      expect(journeyAAfterCross.current_stage_summary).toBe(initialStageA);

      // 4. Inactive (ended_return) journeyId -> 400 VALIDATION_ERROR + stage unchanged
      const stayB = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-MON' AND status = 'active' LIMIT 1")
        .get() as { pilgrim_id: string };
      const assignB = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchB.id}/assign-pilgrim`,
        headers: { cookie: hisMonCookie },
        payload: { pilgrimId: stayB.pilgrim_id }
      });
      expect(assignB.statusCode).toBe(200);
      const provB = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchB.id}/provision-journey`,
        headers: { cookie: hisMonCookie },
        payload: { pilgrimId: stayB.pilgrim_id, templateId: tplRow.id }
      });
      expect(provB.statusCode).toBe(200);
      const epochB = provB.json().stateEpoch as number;
      const journeyB = provB.json().journey.id as string;
      const initialStageB = provB.json().journey.current_stage_summary as string;

      const retB = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchB.id}/return`,
        headers: { cookie: hisMonCookie }
      });
      expect(retB.statusCode).toBe(200);
      const inactiveRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchB.id,
          clientEventId: 'FIOT-VAL-INACTIVE',
          stateEpoch: epochB,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: journeyB, stageCode: 'umrah_sai' }
        }
      });
      expect(inactiveRes.statusCode).toBe(400);
      expect(inactiveRes.json().error.code).toBe('VALIDATION_ERROR');
      const journeyBAfterInactive = inst.db
        .prepare('SELECT current_stage_summary FROM pilgrim_journeys WHERE id = ?')
        .get(journeyB) as { current_stage_summary: string };
      expect(journeyBAfterInactive.current_stage_summary).toBe(initialStageB);

      // 5. Anonymized journeyId -> 403 FORBIDDEN + current_stage_summary remains NULL
      inst.db
        .prepare("UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ?, end_reason = 'returned', active_in_hotel_view = 0 WHERE pilgrim_id = ? AND ended_at_sim_ms IS NULL")
        .run(simNow, stayB.pilgrim_id);
      inst.db.prepare("UPDATE alerts SET status = 'resolved' WHERE pilgrim_id = ?").run(stayB.pilgrim_id);
      const anonRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/pdpl/pilgrims/${stayB.pilgrim_id}/anonymize`,
        headers: { cookie: admCookie }
      });
      expect(anonRes.statusCode).toBe(200);
      const anonUplink = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchB.id,
          clientEventId: 'FIOT-VAL-ANON',
          stateEpoch: epochB,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: journeyB, stageCode: 'umrah_sai' }
        }
      });
      expect(anonUplink.statusCode).toBe(403);
      expect(anonUplink.json().error.code).toBe('FORBIDDEN');
      const journeyBAfterAnon = inst.db
        .prepare('SELECT status, current_stage_summary FROM pilgrim_journeys WHERE id = ?')
        .get(journeyB) as { status: string; current_stage_summary: string | null };
      expect(journeyBAfterAnon.status).toBe('anonymized');
      expect(journeyBAfterAnon.current_stage_summary).toBeNull();

      // 6. Legitimate active journey with explicit journeyId AND omitted journeyId both succeed
      const legitExplicit = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchA.id,
          clientEventId: 'FIOT-VAL-OK-1',
          stateEpoch: epochA,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId: journeyA, stageCode: 'umrah_tawaf' }
        }
      });
      expect(legitExplicit.statusCode).toBe(200);
      expect(legitExplicit.json().accepted).toBe(true);
      expect(
        (inst.db.prepare('SELECT current_stage_summary FROM pilgrim_journeys WHERE id = ?').get(journeyA) as { current_stage_summary: string }).current_stage_summary
      ).toBe('umrah_tawaf');

      const legitOmitted = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchA.id,
          clientEventId: 'FIOT-VAL-OK-2',
          stateEpoch: epochA,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { stageCode: 'umrah_sai' }
        }
      });
      expect(legitOmitted.statusCode).toBe(200);
      expect(legitOmitted.json().accepted).toBe(true);
      expect(
        (inst.db.prepare('SELECT current_stage_summary FROM pilgrim_journeys WHERE id = ?').get(journeyA) as { current_stage_summary: string }).current_stage_summary
      ).toBe('umrah_sai');
    } finally {
      await inst.close();
    }
  });

  it('Finding 3 (MEDIUM): HOS triggerOperationalSync never enqueues OPS/ADM-only ping_status command and syncs allowlisted preferences/route via operational provisioning job', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');
      const hosSosCookie = await loginAs(inst.app, 'hos_sos');

      // Enable cap_journey_operations on H-SOS
      const capRes = await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: admCookie },
        payload: { cap_journey_operations: true }
      });
      expect(capRes.statusCode).toBe(200);

      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayRow = inst.db
        .prepare(`
          SELECT hs.pilgrim_id, p.group_id
          FROM hotel_stays hs
          JOIN pilgrims p ON p.id = hs.pilgrim_id
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string; group_id: string };
      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };
      const groupRoute = inst.db
        .prepare('SELECT id FROM waypoint_routes WHERE group_id = ? AND is_approved = 1 LIMIT 1')
        .get(stayRow.group_id) as { id: string };

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      expect(provRes.statusCode).toBe(200);
      const journeyId = provRes.json().journey.id as string;

      // Direct D-029 ping_status command remains strictly forbidden for HOS
      const directPing = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/commands`,
        headers: { cookie: hosSosCookie },
        payload: { commandType: 'ping_status' }
      });
      expect(directPing.statusCode).toBe(403);

      // Invalid triggerOperationalSync type -> 400 VALIDATION_ERROR
      const badSyncType = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: hosSosCookie },
        payload: { triggerOperationalSync: 'yes' }
      });
      expect(badSyncType.statusCode).toBe(400);
      expect(badSyncType.json().error.code).toBe('VALIDATION_ERROR');

      // Valid HOS allowlist patch + triggerOperationalSync: true
      const syncRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: hosSosCookie },
        payload: {
          assigned_route_id: groupRoute.id,
          pref_locale: 'en',
          pref_volume_pct: 65,
          pref_default_visual_mode: 'high_contrast',
          triggerOperationalSync: true
        }
      });
      expect(syncRes.statusCode).toBe(200);
      expect(syncRes.json().operationalSyncQueued).toBe(true);
      expect(syncRes.json().journey.pref_locale).toBe('en');
      expect(syncRes.json().journey.pref_volume_pct).toBe(65);
      expect(syncRes.json().journey.pref_default_visual_mode).toBe('high_contrast');
      expect(syncRes.json().journey.assigned_route_id).toBe(groupRoute.id);

      // Zero ping_status commands and zero HOS-issued watch_commands (D-029)
      const cmdsRes = await inst.app.inject({
        method: 'GET',
        url: `/api/v1/watches/${watchRow.id}/commands`,
        headers: { cookie: opsCookie }
      });
      expect(cmdsRes.statusCode).toBe(200);
      const commands = cmdsRes.json().commands as Array<{ command_type: string; issued_by_role: string }>;
      expect(commands.filter((c) => c.command_type === 'ping_status')).toHaveLength(0);
      expect(commands.filter((c) => c.issued_by_role === 'hotel_operations_staff')).toHaveLength(0);

      // Operational sync recorded in provisioning_jobs as applied hotel_provisioning_local
      const jobsRes = await inst.app.inject({
        method: 'GET',
        url: `/api/v1/watches/${watchRow.id}/provisioning-jobs`,
        headers: { cookie: opsCookie }
      });
      expect(jobsRes.statusCode).toBe(200);
      const jobs = jobsRes.json().jobs as Array<{
        status: string;
        channel_mode: string;
        initiated_by_role: string;
        bundle_manifest_json: string;
      }>;
      const syncJob = jobs.find((j) => {
        const m = JSON.parse(j.bundle_manifest_json) as Record<string, unknown>;
        return m.syncKind === 'operational_sync';
      });
      expect(syncJob).toBeDefined();
      expect(syncJob!.status).toBe('applied');
      expect(syncJob!.channel_mode).toBe('hotel_provisioning_local');
      expect(syncJob!.initiated_by_role).toBe('hotel_operations_staff');
      const manifest = JSON.parse(syncJob!.bundle_manifest_json) as Record<string, unknown>;
      expect(manifest.assignedRouteId).toBe(groupRoute.id);
      expect(manifest.prefLocale).toBe('en');
      expect(manifest.prefVolumePct).toBe(65);
      expect(manifest.prefDefaultVisualMode).toBe('high_contrast');

      // Watch simulated_device_state_json reflects synced preferences & approved route
      const watchStateRow = inst.db
        .prepare('SELECT active_route_id, simulated_device_state_json FROM watches WHERE id = ?')
        .get(watchRow.id) as { active_route_id: string | null; simulated_device_state_json: string };
      expect(watchStateRow.active_route_id).toBe(groupRoute.id);
      const parsedState = JSON.parse(watchStateRow.simulated_device_state_json);
      expect(parsedState.journeyPlan.prefLocale).toBe('en');
      expect(parsedState.journeyPlan.prefVolumePct).toBe(65);
      expect(parsedState.journeyPlan.prefDefaultVisualMode).toBe('high_contrast');
      expect(parsedState.activeRouteId).toBe(groupRoute.id);
    } finally {
      await inst.close();
    }
  });

  it('T030: provisioning parses referenced ritual_package rules_json and increments watches.state_epoch', async () => {
    const inst = await createTestApp();
    try {
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');

      // Create a custom draft_synthetic package with a distinct first stage id
      const customPkgRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/ritual-packages',
        headers: { cookie: admCookie },
        payload: {
          package_key: 'custom-umrah-test',
          content_version: '2.0.0-draft',
          provenance: { synthetic_only: true, source: 'unit-test' },
          rules: {
            umrah: {
              initialStageId: 'custom_stage_start',
              stages: [
                {
                  stageId: 'custom_stage_start',
                  pathwayType: 'umrah',
                  order: 1,
                  titleAr: 'بداية مخصصة',
                  titleEn: 'Custom Start',
                  instructionsAr: 'تعليمات تجريبية',
                  instructionsEn: 'Test instructions',
                  allowedNextStageIds: ['custom_stage_end']
                },
                {
                  stageId: 'custom_stage_end',
                  pathwayType: 'umrah',
                  order: 2,
                  titleAr: 'نهاية مخصصة',
                  titleEn: 'Custom End',
                  instructionsAr: 'نهاية تجريبية',
                  instructionsEn: 'Test end',
                  allowedNextStageIds: []
                }
              ],
              exceptions: []
            }
          }
        }
      });
      expect(customPkgRes.statusCode).toBe(201);
      const customPkgId = customPkgRes.json().package.id as string;

      const tplRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/journey-templates',
        headers: { cookie: admCookie },
        payload: {
          name_en: 'Custom Umrah Test Template',
          name_ar: 'قالب عمرة تجريبي مخصص',
          pathway_type: 'umrah',
          ritual_package_id: customPkgId
        }
      });
      expect(tplRes.statusCode).toBe(201);
      const customTplId = tplRes.json().template.id as string;

      const watchRow = inst.db
        .prepare("SELECT id, state_epoch FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string; state_epoch: number };
      const stayRow = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1")
        .get() as { pilgrim_id: string };

      const prevEpoch = Number(watchRow.state_epoch);
      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: customTplId }
      });
      expect(provRes.statusCode).toBe(200);
      expect(provRes.json().stateEpoch).toBe(prevEpoch + 1);
      expect(provRes.json().journey.current_stage_summary).toBe('custom_stage_start');

      const afterWatch = inst.db
        .prepare('SELECT state_epoch, simulated_device_state_json FROM watches WHERE id = ?')
        .get(watchRow.id) as { state_epoch: number; simulated_device_state_json: string };
      expect(Number(afterWatch.state_epoch)).toBe(prevEpoch + 1);
      const parsed = JSON.parse(afterWatch.simulated_device_state_json);
      expect(parsed.stateEpoch).toBe(prevEpoch + 1);
      expect(parsed.ritualState.currentStageId).toBe('custom_stage_start');
      expect(parsed.journeyPlan.packageId).toBe(customPkgId);
    } finally {
      await inst.close();
    }
  });

  it('T031: blocks OPS operational sync on ended_return/anonymized journeys, updates synced_route_version, and clears route on null', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');

      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };
      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayRow = inst.db
        .prepare(`
          SELECT hs.pilgrim_id, p.group_id
          FROM hotel_stays hs
          JOIN pilgrims p ON p.id = hs.pilgrim_id
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string; group_id: string };
      const groupRoute = inst.db
        .prepare('SELECT id, version FROM waypoint_routes WHERE group_id = ? AND is_approved = 1 LIMIT 1')
        .get(stayRow.group_id) as { id: string; version: number };

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      expect(provRes.statusCode).toBe(200);
      const journeyId = provRes.json().journey.id as string;

      // 1. triggerOperationalSync: false creates zero new provisioning_jobs
      const jobsBefore = (inst.db.prepare('SELECT COUNT(*) AS c FROM provisioning_jobs WHERE watch_id = ?').get(watchRow.id) as { c: number }).c;
      const noSyncRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: opsCookie },
        payload: { pref_volume_pct: 70, triggerOperationalSync: false }
      });
      expect(noSyncRes.statusCode).toBe(200);
      expect(noSyncRes.json().operationalSyncQueued).toBe(false);
      const jobsAfterFalse = (inst.db.prepare('SELECT COUNT(*) AS c FROM provisioning_jobs WHERE watch_id = ?').get(watchRow.id) as { c: number }).c;
      expect(jobsAfterFalse).toBe(jobsBefore);

      // 2. Sync valid route updates synced_route_version + active_route_id
      const syncRouteRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: opsCookie },
        payload: { assigned_route_id: groupRoute.id, triggerOperationalSync: true }
      });
      expect(syncRouteRes.statusCode).toBe(200);
      const watchWithRoute = inst.db
        .prepare('SELECT active_route_id, synced_route_version FROM watches WHERE id = ?')
        .get(watchRow.id) as { active_route_id: string | null; synced_route_version: number | null };
      expect(watchWithRoute.active_route_id).toBe(groupRoute.id);
      expect(watchWithRoute.synced_route_version).toBe(groupRoute.version);

      // 3. Clearing assigned_route_id: null with triggerOperationalSync: true clears watch active route
      const clearRouteRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: opsCookie },
        payload: { assigned_route_id: null, triggerOperationalSync: true }
      });
      expect(clearRouteRes.statusCode).toBe(200);
      const watchCleared = inst.db
        .prepare('SELECT active_route_id, synced_route_version, simulated_device_state_json FROM watches WHERE id = ?')
        .get(watchRow.id) as { active_route_id: string | null; synced_route_version: number | null; simulated_device_state_json: string };
      expect(watchCleared.active_route_id).toBeNull();
      expect(watchCleared.synced_route_version).toBeNull();
      expect(JSON.parse(watchCleared.simulated_device_state_json).activeRouteId).toBeNull();

      // 4. ended_return journey: OPS MUST be blocked (403) with zero new provisioning_jobs or watch mutations
      const retRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/return`,
        headers: { cookie: hisSosCookie }
      });
      expect(retRes.statusCode).toBe(200);
      const jobsBeforeEnded = (inst.db.prepare('SELECT COUNT(*) AS c FROM provisioning_jobs WHERE watch_id = ?').get(watchRow.id) as { c: number }).c;
      const opsEndedRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: opsCookie },
        payload: { assigned_route_id: groupRoute.id, triggerOperationalSync: true }
      });
      expect(opsEndedRes.statusCode).toBe(403);
      expect((inst.db.prepare('SELECT COUNT(*) AS c FROM provisioning_jobs WHERE watch_id = ?').get(watchRow.id) as { c: number }).c).toBe(jobsBeforeEnded);
      expect((inst.db.prepare('SELECT active_route_id FROM watches WHERE id = ?').get(watchRow.id) as { active_route_id: string | null }).active_route_id).toBeNull();

      // 5. anonymized journey: OPS MUST be blocked (403)
      inst.db
        .prepare("UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ?, end_reason = 'returned', active_in_hotel_view = 0 WHERE pilgrim_id = ? AND ended_at_sim_ms IS NULL")
        .run(inst.ctx.clockService.nowMs(), stayRow.pilgrim_id);
      inst.db.prepare("UPDATE alerts SET status = 'resolved' WHERE pilgrim_id = ?").run(stayRow.pilgrim_id);
      const anonRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/pdpl/pilgrims/${stayRow.pilgrim_id}/anonymize`,
        headers: { cookie: admCookie }
      });
      expect(anonRes.statusCode).toBe(200);
      const opsAnonRes = await inst.app.inject({
        method: 'PATCH',
        url: `/api/v1/journeys/${journeyId}/operational`,
        headers: { cookie: opsCookie },
        payload: { pref_volume_pct: 20, triggerOperationalSync: true }
      });
      expect(opsAnonRes.statusCode).toBe(403);
    } finally {
      await inst.close();
    }
  });

  it('T037: audits confirmation_reversal_notice, uses validatedActiveJourney on anonymization, and rejects null-vs-hotel mismatch', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');

      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };
      const watchRow = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string };
      const stayRow = inst.db
        .prepare("SELECT pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1")
        .get() as { pilgrim_id: string };

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      expect(provRes.statusCode).toBe(200);
      const epoch = provRes.json().stateEpoch as number;
      const journeyId = provRes.json().journey.id as string;
      const simNow = inst.ctx.clockService.nowMs();

      // 1. confirmation_reversal_notice writes an immutable audit_logs entry (zero PII)
      const revRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'FIOT-REV-AUDIT-1',
          stateEpoch: epoch,
          simTimestampMs: simNow,
          eventType: 'confirmation_reversal_notice',
          compactPayload: { journeyId, stageCode: 'umrah_ihram' }
        }
      });
      expect(revRes.statusCode).toBe(200);
      const revAudit = inst.db
        .prepare("SELECT outcome, target_id, metadata_json FROM audit_logs WHERE action = 'ritual_confirmation_reversed' AND target_id = ? LIMIT 1")
        .get(journeyId) as { outcome: string; target_id: string; metadata_json: string } | undefined;
      expect(revAudit).toBeDefined();
      expect(revAudit!.outcome).toBe('allowed');
      expect(revAudit!.metadata_json).not.toContain('Synthetic Pilgrim');

      // 2. Null-hotel asymmetry: watch.current_hotel_id = NULL while journey.hotel_id = 'H-SOS' -> 403 FORBIDDEN
      inst.db.prepare('UPDATE watches SET current_hotel_id = NULL WHERE id = ?').run(watchRow.id);
      const nullHotelRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'FIOT-NULL-HOTEL-1',
          stateEpoch: epoch,
          simTimestampMs: simNow,
          eventType: 'stage_summary',
          compactPayload: { journeyId, stageCode: 'umrah_tawaf' }
        }
      });
      expect(nullHotelRes.statusCode).toBe(403);
      inst.db.prepare("UPDATE watches SET current_hotel_id = 'H-SOS' WHERE id = ?").run(watchRow.id);

      // 3. Defensive anonymization guard: if pilgrim.is_anonymized = 1 on an active journey or kept_by_pilgrim_id, no alert is opened
      inst.db.prepare('UPDATE pilgrims SET is_anonymized = 1 WHERE id = ?').run(stayRow.pilgrim_id);
      const defAnonRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'FIOT-DEF-ANON-1',
          stateEpoch: epoch,
          simTimestampMs: simNow,
          eventType: 'guide_referral',
          compactPayload: { stageCode: 'umrah_tawaf' }
        }
      });
      expect(defAnonRes.statusCode).toBe(200);
      expect(defAnonRes.json().journeyAlertId).toBeNull();
    } finally {
      await inst.close();
    }
  });

  it('T038: enforces GS/HOS-only manual escalate, duplicate-action guards, valid transferredToRole, active-stay check, and SSE broadcast on manual transitions', async () => {
    const inst = await createTestApp();
    const opsStream = new SseReader();
    const hosSosStream = new SseReader();
    try {
      const baseUrl = await inst.app.listen({ host: '127.0.0.1', port: 0 });
      const opsCookie = await loginAs(inst.app, 'ops');
      const admCookie = await loginAs(inst.app, 'admin');
      const hisSosCookie = await loginAs(inst.app, 'his_sos');
      const hosSosCookie = await loginAs(inst.app, 'hos_sos');

      await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: admCookie },
        payload: { cap_journey_operations: true }
      });

      await opsStream.connect(`${baseUrl}/api/v1/stream`, opsCookie);
      await hosSosStream.connect(`${baseUrl}/api/v1/stream`, hosSosCookie);
      await Promise.all([
        opsStream.waitFor((e) => e.event === 'clock_tick'),
        hosSosStream.waitFor((e) => e.event === 'clock_tick')
      ]);

      const tplRow = inst.db.prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1').get() as { id: string };
      const watchRow = inst.db.prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1").get() as { id: string };
      const stayRow = inst.db.prepare("SELECT id, pilgrim_id FROM hotel_stays WHERE hotel_id = 'H-SOS' AND status = 'active' LIMIT 1").get() as { id: string; pilgrim_id: string };

      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: hisSosCookie },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      const epoch = provRes.json().stateEpoch as number;
      const journeyId = provRes.json().journey.id as string;

      const upRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: opsCookie },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'FIOT-T038-1',
          stateEpoch: epoch,
          simTimestampMs: inst.ctx.clockService.nowMs(),
          eventType: 'guide_referral',
          compactPayload: { journeyId, stageCode: 'umrah_tawaf' }
        }
      });
      const alertId = upRes.json().journeyAlertId as string;

      // 1. OPS cannot call POST /journey-alerts/:id/escalate (contract §6: GS, HOS only)
      const opsEsc = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/escalate`,
        headers: { cookie: opsCookie },
        payload: { note: 'ops attempt' }
      });
      expect(opsEsc.statusCode).toBe(403);

      // 2. Inactive hotel_stays blocks HOS even if journey_alerts.hotel_view_active = 1
      inst.db.prepare('UPDATE hotel_stays SET hotel_view_active = 0 WHERE id = ?').run(stayRow.id);
      const hosInactiveStay = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/acknowledge`,
        headers: { cookie: hosSosCookie }
      });
      expect(hosInactiveStay.statusCode).toBe(403);
      inst.db.prepare('UPDATE hotel_stays SET hotel_view_active = 1 WHERE id = ?').run(stayRow.id);

      // 3. Acknowledge succeeds, emits SSE, and duplicate acknowledge returns 400
      const ack1 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/acknowledge`,
        headers: { cookie: hosSosCookie }
      });
      expect(ack1.statusCode).toBe(200);
      await hosSosStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alertId) && e.data.includes('"acknowledged"'));
      const ack2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/acknowledge`,
        headers: { cookie: hosSosCookie }
      });
      expect(ack2.statusCode).toBe(400);

      // 4. Escalate succeeds (HOS), emits SSE, and duplicate escalate returns 400
      const esc1 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/escalate`,
        headers: { cookie: hosSosCookie },
        payload: { note: 'Need OPS' }
      });
      expect(esc1.statusCode).toBe(200);
      await opsStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alertId) && e.data.includes('"escalated"'));
      const esc2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/escalate`,
        headers: { cookie: hosSosCookie },
        payload: { note: 'Duplicate escalation' }
      });
      expect(esc2.statusCode).toBe(400);

      // 5. Invalid transferredToRole -> 400 VALIDATION_ERROR
      const badRole = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/disposition`,
        headers: { cookie: hosSosCookie },
        payload: {
          disposition: 'handed_over',
          transferredToRole: 'hotel_admin',
          note: 'Invalid role target'
        }
      });
      expect(badRole.statusCode).toBe(400);

      // 6. Valid disposition emits SSE, and duplicate disposition returns 400
      const disp1 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/disposition`,
        headers: { cookie: hosSosCookie },
        payload: {
          disposition: 'handed_over',
          transferredToRole: 'operations_room_operator',
          note: 'Handed over cleanly'
        }
      });
      expect(disp1.statusCode).toBe(200);
      await opsStream.waitFor((e) => e.event === 'journey_alert_updated' && e.data.includes(alertId) && e.data.includes('"disposed"'));
      const disp2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${alertId}/disposition`,
        headers: { cookie: hosSosCookie },
        payload: {
          disposition: 'resolved_with_assistance',
          note: 'Duplicate disposition'
        }
      });
      expect(disp2.statusCode).toBe(400);
    } finally {
      await Promise.all([opsStream.close(), hosSosStream.close()]);
      await inst.close();
    }
  });
});
