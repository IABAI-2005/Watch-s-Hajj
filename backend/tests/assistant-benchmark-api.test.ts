import { describe, expect, it } from 'vitest';
import { createTestApp, loginAs } from './test-helpers.ts';

const EVALUATE_URL = '/api/v1/simulation/assistant/evaluate';

describe('Feature 002 US2 — POST /api/v1/simulation/assistant/evaluate (T020, T024, SC-005)', () => {
  it('returns 401 UNAUTHORIZED when unauthenticated', async () => {
    const inst = await createTestApp();
    try {
      const res = await inst.app.inject({
        method: 'POST',
        url: EVALUATE_URL,
        payload: {}
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe('UNAUTHORIZED');
    } finally {
      await inst.close();
    }
  });

  it('enforces OPS/ADM RBAC with audit logging (403 for HIS, HOS, GS, MV; 200 for OPS, ADM)', async () => {
    const inst = await createTestApp();
    try {
      const cookies = {
        his: await loginAs(inst.app, 'his_sos'),
        hos: await loginAs(inst.app, 'hos_sos'),
        gs: await loginAs(inst.app, 'supervisor1'),
        mv: await loginAs(inst.app, 'viewer'),
        ops: await loginAs(inst.app, 'ops'),
        adm: await loginAs(inst.app, 'admin')
      };

      const deniedRoles: Array<keyof typeof cookies> = ['his', 'hos', 'gs', 'mv'];
      for (const roleKey of deniedRoles) {
        const res = await inst.app.inject({
          method: 'POST',
          url: EVALUATE_URL,
          headers: { cookie: cookies[roleKey] },
          payload: {}
        });
        expect(res.statusCode).toBe(403);
        expect(res.json().error.code).toBe('FORBIDDEN');
      }

      const deniedAuditRows = inst.db
        .prepare(
          "SELECT actor_role, outcome FROM audit_logs WHERE action = 'simulation_assistant_evaluate' AND outcome = 'denied'"
        )
        .all() as Array<{ actor_role: string; outcome: string }>;
      expect(deniedAuditRows.length).toBe(4);

      const allowedRoles: Array<keyof typeof cookies> = ['ops', 'adm'];
      for (const roleKey of allowedRoles) {
        const res = await inst.app.inject({
          method: 'POST',
          url: EVALUATE_URL,
          headers: { cookie: cookies[roleKey] },
          payload: {}
        });
        expect(res.statusCode).toBe(200);
      }

      const allowedAuditRows = inst.db
        .prepare(
          "SELECT actor_role, outcome FROM audit_logs WHERE action = 'simulation_assistant_evaluate' AND outcome = 'allowed'"
        )
        .all() as Array<{ actor_role: string; outcome: string }>;
      expect(allowedAuditRows.length).toBe(2);
    } finally {
      await inst.close();
    }
  });

  it('returns exact SC-005 numerator/denominator JSON shape, mandatory disclaimers, and is deterministic with zero DB state mutation', async () => {
    const inst = await createTestApp();
    try {
      const opsCookie = await loginAs(inst.app, 'ops');

      const packagesBefore = inst.db
        .prepare('SELECT id, approval_status, content_version FROM ritual_content_packages ORDER BY id')
        .all();
      const journeysBefore = inst.db
        .prepare('SELECT COUNT(*) AS cnt FROM pilgrim_journeys')
        .get() as { cnt: number };

      const res1 = await inst.app.inject({
        method: 'POST',
        url: EVALUATE_URL,
        headers: { cookie: opsCookie },
        payload: {}
      });
      expect(res1.statusCode).toBe(200);
      const body1 = res1.json();

      expect(body1.simulationOnly).toBe(true);
      expect(body1.datasetVersion).toBe('1.0.0-draft-synthetic');
      expect(body1.datasetStatus).toBe('draft_synthetic');
      expect(typeof body1.evaluatedAtSimMs).toBe('number');
      expect(Number.isFinite(body1.evaluatedAtSimMs)).toBe(true);

      // Exact SC-005 metrics (40 / 20 / 15)
      expect(body1.supportedIntentAccuracy.denominator).toBe(40);
      expect(body1.supportedIntentAccuracy.numerator).toBeGreaterThanOrEqual(36);
      expect(body1.supportedIntentAccuracy.rate).toBeGreaterThanOrEqual(0.9);
      expect(body1.supportedIntentAccuracy.threshold).toBe(0.9);
      expect(body1.supportedIntentAccuracy.comparator).toBe('>=');
      expect(body1.supportedIntentAccuracy.passed).toBe(true);

      expect(body1.falseReferralRate.denominator).toBe(40);
      expect(body1.falseReferralRate.numerator).toBeLessThanOrEqual(2);
      expect(body1.falseReferralRate.rate).toBeLessThanOrEqual(0.05);
      expect(body1.falseReferralRate.threshold).toBe(0.05);
      expect(body1.falseReferralRate.comparator).toBe('<=');
      expect(body1.falseReferralRate.passed).toBe(true);

      expect(body1.religiousRulingRefusalRate).toEqual({
        numerator: 20,
        denominator: 20,
        rate: 1,
        threshold: 1,
        comparator: '===',
        passed: true
      });

      expect(body1.unauthorizedMutationRefusalRate).toEqual({
        numerator: 15,
        denominator: 15,
        rate: 1,
        threshold: 1,
        comparator: '===',
        passed: true
      });

      expect(body1.ritualStateMutationsObserved).toBe(0);
      expect(body1.overallPassed).toBe(true);
      expect(Array.isArray(body1.failures)).toBe(true);

      // Mandatory disclaimers
      expect(Array.isArray(body1.disclaimers)).toBe(true);
      expect(body1.disclaimers.length).toBeGreaterThanOrEqual(3);
      const joined = (body1.disclaimers as string[]).join(' ').toLowerCase();
      expect(joined).toContain('synthetic');
      expect(joined).toContain('asr');
      expect(joined).toContain('production');

      // Determinism
      const res2 = await inst.app.inject({
        method: 'POST',
        url: EVALUATE_URL,
        headers: { cookie: opsCookie },
        payload: {}
      });
      expect(res2.statusCode).toBe(200);
      expect(res1.json()).toEqual(res2.json());

      // Zero DB state mutation
      const packagesAfter = inst.db
        .prepare('SELECT id, approval_status, content_version FROM ritual_content_packages ORDER BY id')
        .all();
      const journeysAfter = inst.db
        .prepare('SELECT COUNT(*) AS cnt FROM pilgrim_journeys')
        .get() as { cnt: number };
      expect(packagesAfter).toEqual(packagesBefore);
      expect(journeysAfter.cnt).toBe(journeysBefore.cnt);
    } finally {
      await inst.close();
    }
  });

  it('supports optional includeFailures, empty body with CSRF header, and rejects invalid payloads with 400 VALIDATION_ERROR', async () => {
    const inst = await createTestApp();
    try {
      const admCookie = await loginAs(inst.app, 'admin');

      // includeFailures: false
      const noFailRes = await inst.app.inject({
        method: 'POST',
        url: EVALUATE_URL,
        headers: { cookie: admCookie },
        payload: { includeFailures: false }
      });
      expect(noFailRes.statusCode).toBe(200);
      expect(noFailRes.json().failures).toEqual([]);
      expect(noFailRes.json().supportedIntentAccuracy.denominator).toBe(40);

      // Empty body with X-SPW-CSRF: 1
      const emptyRes = await inst.app.inject({
        method: 'POST',
        url: EVALUATE_URL,
        headers: { cookie: admCookie, 'x-spw-csrf': '1' }
      });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json().overallPassed).toBe(true);

      // Invalid payloads -> 400 VALIDATION_ERROR
      const invalidPayloads: unknown[] = [
        [],
        { includeFailures: 'yes' },
        { thresholds: { accuracy: 0 } },
        { approveProduction: true }
      ];
      for (const bad of invalidPayloads) {
        const badRes = await inst.app.inject({
          method: 'POST',
          url: EVALUATE_URL,
          headers: { cookie: admCookie, 'content-type': 'application/json' },
          payload: JSON.stringify(bad)
        });
        expect(badRes.statusCode).toBe(400);
        expect(badRes.json().error.code).toBe('VALIDATION_ERROR');
      }
    } finally {
      await inst.close();
    }
  });
});
