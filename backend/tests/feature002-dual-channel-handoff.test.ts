import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

describe('Feature 002 US5 — Dual-Channel Field IoT, Q2 Escalation, Mandatory Handoff & Wipe (T036–T042, SC-008, SC-010)', () => {
  it('enforces pseudonymous-on-wire dedupe, PII/raw-audio rejection, Q2 single 10m guide_referral escalation, soft-gate handoff, hard-block SOS, and Keep-the-Watch hide', async () => {
    const inst = await createTestApp();
    try {
      const cookies = {
        ops: await loginAs(inst.app, 'ops'),
        adm: await loginAs(inst.app, 'admin'),
        gs: await loginAs(inst.app, 'supervisor1'),
        hisSos: await loginAs(inst.app, 'his_sos'),
        hosSos: await loginAs(inst.app, 'hos_sos'),
        mv: await loginAs(inst.app, 'viewer')
      };

      // Enable cap_journey_operations on H-SOS for HOS tests
      await inst.app.inject({
        method: 'PATCH',
        url: '/api/v1/hotels/H-SOS/capabilities',
        headers: { cookie: cookies.adm },
        payload: { cap_journey_operations: true }
      });

      // Provision a journey on an available H-SOS watch with an active H-SOS guest
      const watchRow = inst.db
        .prepare("SELECT id, state_epoch FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
        .get() as { id: string; state_epoch: number };
      const stayRow = inst.db
        .prepare(`
          SELECT hs.pilgrim_id
          FROM hotel_stays hs
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string };
      const tplRow = inst.db
        .prepare('SELECT id FROM journey_templates WHERE is_active = 1 LIMIT 1')
        .get() as { id: string };

      // Assign watch to pilgrim & provision journey
      const assignRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/assign-pilgrim`,
        headers: { cookie: cookies.hisSos },
        payload: { pilgrimId: stayRow.pilgrim_id }
      });
      expect(assignRes.statusCode).toBe(200);
      const provRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/provision-journey`,
        headers: { cookie: cookies.hisSos },
        payload: { pilgrimId: stayRow.pilgrim_id, templateId: tplRow.id }
      });
      expect(provRes.statusCode).toBe(200);
      const epoch = provRes.json().stateEpoch as number;
      const journeyId = provRes.json().journey.id as string;

      const simNow = inst.ctx.clockService.nowMs();

      // 1. Field IoT Auth & RBAC
      const unauth = await inst.app.inject({ method: 'POST', url: '/api/v1/field-iot/uplink', payload: {} });
      expect(unauth.statusCode).toBe(401);
      for (const badCookie of [cookies.hisSos, cookies.hosSos, cookies.gs, cookies.mv]) {
        const res = await inst.app.inject({
          method: 'POST',
          url: '/api/v1/field-iot/uplink',
          headers: { cookie: badCookie },
          payload: {}
        });
        expect(res.statusCode).toBe(403);
      }

      // 2. Reject direct PII or raw audio payloads (400 VALIDATION_ERROR)
      const forbiddenFields: Array<Record<string, unknown>> = [
        { name: 'Real Name' },
        { passport: 'A12345' },
        { rawAudio: 'base64...' },
        { voice: 'clip' },
        { audioBase64: 'AAAA' },
        { medical: 'diabetes' },
        { transcript: 'full text' },
        { conversation: 'raw chat' }
      ];
      for (const extra of forbiddenFields) {
        const badRes = await inst.app.inject({
          method: 'POST',
          url: '/api/v1/field-iot/uplink',
          headers: { cookie: cookies.ops },
          payload: {
            watchId: watchRow.id,
            clientEventId: `BAD-${Math.random()}`,
            stateEpoch: epoch,
            simTimestampMs: simNow,
            eventType: 'guide_referral',
            compactPayload: { journeyId, ...extra }
          }
        });
        expect(badRes.statusCode).toBe(400);
        expect(badRes.json().error.code).toBe('VALIDATION_ERROR');
      }

      // 3. Stale epoch rejected (409 CONFLICT_STALE_EPOCH)
      const staleRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: cookies.ops },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'STALE-1',
          stateEpoch: epoch - 1,
          simTimestampMs: simNow,
          eventType: 'guide_referral',
          compactPayload: { journeyId, stageCode: 'umrah_tawaf' }
        }
      });
      expect(staleRes.statusCode).toBe(409);
      expect(staleRes.json().error.code).toBe('CONFLICT_STALE_EPOCH');

      // 4. Valid guide_referral packet + retry dedupe + pseudonymous-on-wire labeling
      const pkt = {
        watchId: watchRow.id,
        clientEventId: 'FIOT-GR-1',
        stateEpoch: epoch,
        simTimestampMs: simNow,
        eventType: 'guide_referral',
        compactPayload: { journeyId, pathwayType: 'umrah', stageCode: 'umrah_tawaf', noteCode: 'pilgrim_unsure' }
      };
      const up1 = await inst.app.inject({ method: 'POST', url: '/api/v1/field-iot/uplink', headers: { cookie: cookies.ops }, payload: pkt });
      expect(up1.statusCode).toBe(200);
      expect(up1.json().accepted).toBe(true);
      expect(up1.json().deduplicated).toBe(false);
      expect(up1.json().wirePrivacyClass).toBe('pseudonymous_on_wire_server_identifiable');
      const guideAlertId = up1.json().journeyAlertId as string;
      expect(guideAlertId).toBeTruthy();

      const up2 = await inst.app.inject({ method: 'POST', url: '/api/v1/field-iot/uplink', headers: { cookie: cookies.ops }, payload: pkt });
      expect(up2.statusCode).toBe(200);
      expect(up2.json().deduplicated).toBe(true);

      const fiotCount = (inst.db.prepare('SELECT COUNT(*) AS cnt FROM field_iot_events WHERE watch_id = ?').get(watchRow.id) as { cnt: number }).cnt;
      expect(fiotCount).toBe(1);

      // Feature 001 alerts table untouched by guide_referral
      const f1AlertsCount = (inst.db.prepare('SELECT COUNT(*) AS cnt FROM alerts WHERE watch_id = ?').get(watchRow.id) as { cnt: number }).cnt;
      expect(f1AlertsCount).toBe(0);

      // 5. ritual_sequence_conflict packet
      const conflictRes = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: cookies.ops },
        payload: {
          watchId: watchRow.id,
          clientEventId: 'FIOT-CONF-1',
          stateEpoch: epoch,
          simTimestampMs: simNow,
          eventType: 'ritual_sequence_conflict',
          compactPayload: { journeyId, pathwayType: 'umrah', stageCode: 'umrah_sai' }
        }
      });
      expect(conflictRes.statusCode).toBe(200);
      const conflictAlertId = conflictRes.json().journeyAlertId as string;

      // 6. Q2 Option C: advance 10 min -> guide_referral escalates ONCE; ritual_sequence_conflict NEVER auto-escalates
      inst.ctx.clockService.update({ advanceMs: 10 * 60_000 });
      const grRow1 = inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(guideAlertId) as { status: string };
      expect(grRow1.status).toBe('escalated');
      const confRow1 = inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(conflictAlertId) as { status: string };
      expect(confRow1.status).toBe('active');

      // Advance another 10 min -> NO repeat re-flagging events for guide_referral; conflict still active
      inst.ctx.clockService.update({ advanceMs: 10 * 60_000 });
      const grEventsCount = (
        inst.db
          .prepare("SELECT COUNT(*) AS cnt FROM journey_alert_events WHERE alert_id = ? AND event_type = 'auto_escalated_tier2'")
          .get(guideAlertId) as { cnt: number }
      ).cnt;
      expect(grEventsCount).toBe(1);
      const confRow2 = inst.db.prepare('SELECT status FROM journey_alerts WHERE id = ?').get(conflictAlertId) as { status: string };
      expect(confRow2.status).toBe('active');

      // Manual escalation of ritual_sequence_conflict works
      const manEsc = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/journey-alerts/${conflictAlertId}/escalate`,
        headers: { cookie: cookies.hosSos },
        payload: { note: 'Escalating sequence conflict manually' }
      });
      expect(manEsc.statusCode).toBe(200);
      expect(manEsc.json().alert.status).toBe('escalated');

      // 7. Mandatory Handoff / Soft-Gate blocks Watch Return without disposition (409 CONFLICT_HANDOFF_REQUIRED)
      const blockedReturn = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/return`,
        headers: { cookie: cookies.hisSos }
      });
      expect(blockedReturn.statusCode).toBe(409);
      expect(blockedReturn.json().error.code).toBe('CONFLICT_HANDOFF_REQUIRED');

      // Record explicit dispositions for BOTH open journey alerts
      for (const aId of [guideAlertId, conflictAlertId]) {
        const disp = await inst.app.inject({
          method: 'POST',
          url: `/api/v1/journey-alerts/${aId}/disposition`,
          headers: { cookie: cookies.hosSos },
          payload: {
            disposition: 'handed_over',
            transferredToRole: 'operations_room_operator',
            note: 'Formally handed over to OPS at checkout'
          }
        });
        expect(disp.statusCode).toBe(200);
        expect(disp.json().alert.status).toBe('disposed');
      }

      // Now Watch Return succeeds & immediately hides hotel access
      const okReturn = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/return`,
        headers: { cookie: cookies.hisSos }
      });
      expect(okReturn.statusCode).toBe(200);
      expect(okReturn.json().watch.pool_status).toBe('returned_pending_reset');

      const jrAfterReturn = inst.db.prepare('SELECT hotel_view_active, status FROM pilgrim_journeys WHERE id = ?').get(journeyId) as { hotel_view_active: number; status: string };
      expect(jrAfterReturn.hotel_view_active).toBe(0);
      expect(jrAfterReturn.status).toBe('ended_return');

      // Step 2: complete-reset runs wipeWatchDataV2 clearing journeyPlan, ritualState, assistantHistory, fieldIoTQueue
      const resetRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watchRow.id}/complete-reset`,
        headers: { cookie: cookies.hisSos }
      });
      expect(resetRes.statusCode).toBe(200);
      const wipedWatch = inst.db.prepare('SELECT simulated_device_state_json FROM watches WHERE id = ?').get(watchRow.id) as { simulated_device_state_json: string | null };
      if (wipedWatch.simulated_device_state_json) {
        const parsed = JSON.parse(wipedWatch.simulated_device_state_json);
        expect(parsed.journeyPlan).toBeNull();
        expect(parsed.ritualState).toBeNull();
        expect(parsed.assistantHistory).toEqual([]);
        expect(parsed.fieldIoTQueue).toEqual([]);
      }

      // 8. Keep-the-Watch with open guide_referral: hotel loses visibility immediately, GS/OPS keep intact access!
      const stayRow2 = inst.db
        .prepare(`
          SELECT hs.pilgrim_id, p.group_id
          FROM hotel_stays hs
          JOIN pilgrims p ON p.id = hs.pilgrim_id
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string; group_id: string };
      const watch2 = inst.db
        .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' AND id != ? LIMIT 1")
        .get(watchRow.id) as { id: string };

      const a2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch2.id}/assign-pilgrim`,
        headers: { cookie: cookies.hisSos },
        payload: { pilgrimId: stayRow2.pilgrim_id }
      });
      const p2 = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch2.id}/provision-journey`,
        headers: { cookie: cookies.hisSos },
        payload: { pilgrimId: stayRow2.pilgrim_id, templateId: tplRow.id }
      });
      const ep2 = p2.json().stateEpoch as number;
      const j2Id = p2.json().journey.id as string;
      const gr2Res = await inst.app.inject({
        method: 'POST',
        url: '/api/v1/field-iot/uplink',
        headers: { cookie: cookies.ops },
        payload: {
          watchId: watch2.id,
          clientEventId: 'FIOT-KEEP-GR-1',
          stateEpoch: ep2,
          simTimestampMs: inst.ctx.clockService.nowMs(),
          eventType: 'guide_referral',
          compactPayload: { journeyId: j2Id, stageCode: 'umrah_tawaf' }
        }
      });
      const gr2Id = gr2Res.json().journeyAlertId as string;

      // Feature 001 Keep-the-Watch succeeds (no open SOS/off-route)
      const keepRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch2.id}/keep-transfer`,
        headers: { cookie: cookies.hisSos }
      });
      expect(keepRes.statusCode).toBe(200);

      // Hotel HOS IMMEDIATELY sees 0 alerts for kept watch
      const hosAlertsAfterKeep = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journey-alerts',
        headers: { cookie: cookies.hosSos }
      });
      expect(hosAlertsAfterKeep.statusCode).toBe(200);
      expect((hosAlertsAfterKeep.json().alerts as Array<{ id: string }>).some((a) => a.id === gr2Id)).toBe(false);

      // OPS STILL sees the unresolved alert intact!
      const opsAlertsAfterKeep = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journey-alerts',
        headers: { cookie: cookies.ops }
      });
      expect((opsAlertsAfterKeep.json().alerts as Array<{ id: string }>).some((a) => a.id === gr2Id)).toBe(true);

      // Assigned GS ALSO retains access to the unresolved alert after Keep-the-Watch!
      const gsUser = stayRow2.group_id === 'G-1' || stayRow2.group_id === 'G-2' ? 'supervisor1' : 'supervisor2';
      const gsCookieForKeep = gsUser === 'supervisor1' ? cookies.gs : await loginAs(inst.app, 'supervisor2');
      const gsAlertsAfterKeep = await inst.app.inject({
        method: 'GET',
        url: '/api/v1/journey-alerts',
        headers: { cookie: gsCookieForKeep }
      });
      expect(gsAlertsAfterKeep.statusCode).toBe(200);
      expect((gsAlertsAfterKeep.json().alerts as Array<{ id: string }>).some((a) => a.id === gr2Id)).toBe(true);

      // Subsequent transfer wipe clears kept_by_pilgrim_id and wipes v2 device state
      const subWipe = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/watches/${watch2.id}/simulate-subsequent-transfer-wipe`,
        headers: { cookie: cookies.adm }
      });
      expect(subWipe.statusCode).toBe(200);
      expect(subWipe.json().watch.kept_by_pilgrim_id).toBeNull();

      // PDPL anonymization marks pilgrim_journeys anonymized & clears current_stage_summary / hotel_view_active
      // (test uses a seeded active guest who may have a separate prior assignment; close it before testing anonymization)
      inst.db.prepare("UPDATE watch_pilgrim_assignments SET ended_at_sim_ms = ?, end_reason = 'returned', active_in_hotel_view = 0 WHERE pilgrim_id = ? AND ended_at_sim_ms IS NULL").run(inst.ctx.clockService.nowMs(), stayRow2.pilgrim_id);
      inst.db.prepare("UPDATE alerts SET status = 'resolved' WHERE pilgrim_id = ?").run(stayRow2.pilgrim_id);
      const anonRes = await inst.app.inject({
        method: 'POST',
        url: `/api/v1/pdpl/pilgrims/${stayRow2.pilgrim_id}/anonymize`,
        headers: { cookie: cookies.adm }
      });
      expect(anonRes.statusCode).toBe(200);
      const j2AfterAnon = inst.db
        .prepare('SELECT status, current_stage_summary, hotel_view_active FROM pilgrim_journeys WHERE id = ?')
        .get(j2Id) as { status: string; current_stage_summary: string | null; hotel_view_active: number };
      expect(j2AfterAnon.status).toBe('anonymized');
      expect(j2AfterAnon.current_stage_summary).toBeNull();
      expect(j2AfterAnon.hotel_view_active).toBe(0);

      // Feature 001 open SOS hard-block (409 CONFLICT_OPEN_ALERT) remains completely unchanged!
      const stayRow3 = inst.db
        .prepare(`
          SELECT hs.pilgrim_id, p.group_id
          FROM hotel_stays hs
          JOIN pilgrims p ON p.id = hs.pilgrim_id
          WHERE hs.hotel_id = 'H-SOS' AND hs.status = 'active'
          LIMIT 1
        `)
        .get() as { pilgrim_id: string; group_id: string } | undefined;
      if (stayRow3) {
        const w3 = inst.db
          .prepare("SELECT id FROM watches WHERE current_hotel_id = 'H-SOS' AND pool_status = 'available' LIMIT 1")
          .get() as { id: string } | undefined;
        if (w3) {
          await inst.app.inject({
            method: 'POST',
            url: `/api/v1/watches/${w3.id}/assign-pilgrim`,
            headers: { cookie: cookies.hisSos },
            payload: { pilgrimId: stayRow3.pilgrim_id }
          });
          inst.db
            .prepare(`
              INSERT INTO alerts (id, type, status, watch_id, pilgrim_id, hotel_id, group_id, tier1_routing_mode, opened_sim_ms)
              VALUES ('AL-SOS-HARD-1', 'sos', 'active', ?, ?, 'H-SOS', ?, 'co_tier1', ?)
            `)
            .run(w3.id, stayRow3.pilgrim_id, stayRow3.group_id, inst.ctx.clockService.nowMs());
          const hardBlocked = await inst.app.inject({
            method: 'POST',
            url: `/api/v1/watches/${w3.id}/return`,
            headers: { cookie: cookies.hisSos }
          });
          expect(hardBlocked.statusCode).toBe(409);
          expect(hardBlocked.json().error.code).toBe('CONFLICT_OPEN_ALERT');
        }
      }
    } finally {
      await inst.close();
    }
  });
});
