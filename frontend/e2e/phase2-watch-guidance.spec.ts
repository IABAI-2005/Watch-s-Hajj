import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

async function issueAccessCodeForAssignedWatch(page: import('@playwright/test').Page): Promise<{
  watchId: string;
  code: string;
}> {
  await page.goto('/');
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: /OPS — Ministry Operations Room/i }).click();
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();

  const issued = await page.evaluate(async () => {
    const resW = await fetch('/api/v1/watches', { credentials: 'same-origin' });
    const dataW = (await resW.json()) as {
      watches: Array<{ id: string; pool_status: string; device_has_pilgrim_data: number }>;
    };
    const assigned = dataW.watches.find((w) => w.pool_status === 'assigned' && w.device_has_pilgrim_data === 1);
    if (!assigned) throw new Error('No assigned watch found in isolated DB');

    const resC = await fetch(`/api/v1/watches/${assigned.id}/access-code`, {
      method: 'POST',
      headers: { 'x-spw-csrf': '1' },
      credentials: 'same-origin'
    });
    const dataC = (await resC.json()) as { code: string };
    return { watchId: assigned.id, code: dataC.code };
  });

  await page.getByRole('button', { name: /Sign Out/i }).click();
  return issued;
}

test('Feature 003 Phase 2: watch face, accuracy-aware off-route, straight-line direction, day view, 4 preset help buttons, audio scripts, on-demand map, low battery, and zero external requests', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const externalRequests: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (
      url.startsWith('http://127.0.0.1') ||
      url.startsWith('http://localhost') ||
      url.startsWith('data:') ||
      url.startsWith('blob:')
    ) {
      return route.continue();
    }
    externalRequests.push(url);
    return route.abort();
  });

  const { watchId, code } = await issueAccessCodeForAssignedWatch(page);

  await page.goto(`/p/${code}`);
  await expect(page.getByTestId('watch-face-bezel')).toBeVisible();
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await expect(page.getByTestId('watch-clock-time')).toBeVisible();
  await expect(page.getByTestId('gateway-status')).toBeVisible();

  // No staff-entered activity time -> no countdown rendered
  await expect(page.getByTestId('watch-countdown')).toHaveCount(0);

  // On-demand map must NOT be mounted by default
  await expect(page.getByTestId('watch-on-demand-map')).toHaveCount(0);

  // Tap face -> shows "Where am I?" & "What is next?"
  await page.getByTestId('watch-face-tap').click();
  await expect(page.getByTestId('watch-tap-orientation')).toBeVisible();

  // Simulated Makkah route & good-accuracy on-route fix (±3 m): NO poor-accuracy warning!
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setRoute({
      id: 'sim-makkah-e2e',
      version: 1,
      publishedAtSimMs: Date.now(),
      waypoints: [
        { lat: 21.4225, lon: 39.8262, labelEn: 'Start (Sim)' },
        { lat: 21.4225, lon: 39.8275, labelEn: 'End (Sim)' }
      ]
    });
    window.__SPW_WATCH_SIM__?.setMissingDayScript(false);
    window.__SPW_WATCH_SIM__?.setOffRouteDurationMs(0);
    window.__SPW_WATCH_SIM__?.setFix({ lat: 21.4225, lon: 39.8262, accuracy: 3, recordedAtMs: Date.now() });
  });
  await expect(page.getByTestId('watch-simulated-badge')).toBeVisible();
  await expect(page.getByTestId('watch-decision-warning')).toHaveCount(0);

  // 35 m off-route with GOOD accuracy (±3 m) for >= 60 s -> triggers off_route warning
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setOffRouteDurationMs(65_000);
    window.__SPW_WATCH_SIM__?.setFix({ lat: 21.422815, lon: 39.8262, accuracy: 3, recordedAtMs: Date.now() });
  });
  await expect(page.getByTestId('watch-decision-warning')).toHaveAttribute('data-warning-kind', 'off_route');

  // 35 m off-route with POOR accuracy (±40 m) -> suppresses off_route, shows poor_accuracy ("الموقع غير دقيق الآن")
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setFix({ lat: 21.422815, lon: 39.8262, accuracy: 40, recordedAtMs: Date.now() });
  });
  await expect(page.getByTestId('watch-decision-warning')).toHaveAttribute('data-warning-kind', 'poor_accuracy');

  // Far from route (> 150 m) -> straight-line direction arrow + distance (not a walking path)
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setOffRouteDurationMs(0);
    window.__SPW_WATCH_SIM__?.setFix({ lat: 21.4243, lon: 39.8262, accuracy: 4, recordedAtMs: Date.now() });
  });
  await expect(page.getByTestId('watch-direction-mode')).toBeVisible();

  // Low battery (20%) -> reduces local sampling to 60_000 ms; recovery (21%) reverts to 10_000 ms
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setBattery(20, false);
  });
  await expect(page.getByTestId('pilgrim-battery-status')).toContainText('20%');
  expect(await page.evaluate(() => window.__SPW_WATCH_SIM__?.getSamplingMs())).toBe(60_000);
  // Low battery (<= 20%): persistent dismissible warning (R31), sampling drops 10s -> 60s
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setBattery(19, false);
  });
  await expect(page.getByTestId('watch-low-battery-warning')).toBeVisible();
  expect(await page.evaluate(() => window.__SPW_WATCH_SIM__?.getSamplingMs())).toBe(60_000);
  await page.getByTestId('watch-low-battery-dismiss').click();
  await expect(page.getByTestId('watch-low-battery-warning')).toHaveCount(0);
  // Repeated <= 20% reading does not re-open dismissed one-time warning
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setBattery(17, false);
  });
  await expect(page.getByTestId('watch-low-battery-warning')).toHaveCount(0);

  // Standby duty cycle toggle (60m) & recovery back to normal (R15)
  await page.getByTestId('watch-standby-toggle').click();
  await expect(page.getByTestId('watch-duty-cycle-badge')).toContainText('60m');
  expect(await page.evaluate(() => window.__SPW_WATCH_SIM__?.getDutyCycleMode())).toBe('standby');
  await page.getByTestId('watch-standby-toggle').click();
  await expect(page.getByTestId('watch-duty-cycle-badge')).toContainText('5m');

  // Battery recovery restores 10s sampling
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setBattery(21, false);
  });
  expect(await page.evaluate(() => window.__SPW_WATCH_SIM__?.getSamplingMs())).toBe(10_000);

  // On-demand map opens with visible attribution and unmounts cleanly on close
  await page.getByTestId('watch-map-toggle').click();
  await expect(page.getByTestId('watch-on-demand-map')).toBeVisible();
  await expect(page.getByTestId('watch-map-attribution')).toBeVisible();
  await page.getByTestId('watch-map-close').click();
  await expect(page.getByTestId('watch-on-demand-map')).toHaveCount(0);

  // Audio panel: unlock button, missing scripts listed honestly, hidden-page gap disclosure
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.triggerHiddenGap(42);
  });
  await page.getByTestId('watch-audio-toggle').click();
  await expect(page.getByTestId('watch-audio-panel')).toBeVisible();
  await expect(page.getByTestId('missing-audio-scripts')).toBeVisible();
  await expect(page.getByTestId('hidden-page-gap')).toContainText('42');
  await page.getByTestId('watch-audio-unlock').click();
  await expect(page.getByTestId('watch-audio-unlock')).toContainText(/unlocked|مفعّل/i);
  await page.getByRole('button', { name: /Back to watch|العودة للساعة/i }).click();

  // Day view: explicit missing-script handling when missing day script is set
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setMissingDayScript(true);
  });
  await page.getByTestId('watch-tab-day').click();
  await expect(page.getByTestId('watch-day-view')).toBeVisible();
  await expect(page.getByTestId('day-missing-script')).toBeVisible();
  await page.getByRole('button', { name: /Back to watch|العودة للساعة/i }).click();

  // Help sheet: exactly 4 preset spoken icon buttons
  await page.getByTestId('watch-help-button').click();
  await expect(page.getByTestId('watch-help-sheet')).toBeVisible();
  await expect(page.getByTestId('help-btn-pilgrim_lost')).toBeVisible();
  await expect(page.getByTestId('help-btn-pilgrim_exhausted')).toBeVisible();
  await expect(page.getByTestId('help-btn-pilgrim_need_help')).toBeVisible();
  await expect(page.getByTestId('help-btn-pilgrim_finished')).toBeVisible();

  // Tap pilgrim_lost -> acked -> shows Delivered ("تم التسليم")
  await page.getByTestId('help-btn-pilgrim_lost').click();
  await expect(page.getByTestId('watch-help-status')).toContainText(/Delivered|تم التسليم/, { timeout: 10_000 });

  // Tap pilgrim_finished -> acked -> log-only
  await page.getByTestId('help-btn-pilgrim_finished').click();
  await expect(page.getByTestId('watch-help-status')).toContainText(/Delivered|تم التسليم/, { timeout: 10_000 });

  // Zero public-host requests throughout the full Phase 2 flow
  expect(externalRequests).toEqual([]);
});

test('Feature 003 Phase 2 (Day View): manual confirmation persists ritual_progress in IndexedDB across reload and GPS never auto-completes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/');
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: /OPS — Ministry Operations Room/i }).click();
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();

  const provisioned = await page.evaluate(async () => {
    const [wRes, tRes, jRes] = await Promise.all([
      fetch('/api/v1/watches', { credentials: 'same-origin' }),
      fetch('/api/v1/journey-templates', { credentials: 'same-origin' }),
      fetch('/api/v1/journeys', { credentials: 'same-origin' })
    ]);
    const watches = ((await wRes.json()) as { watches: Array<{ id: string; pool_status: string; active_pilgrim_id: string | null }> }).watches;
    const templates = ((await tRes.json()) as { templates: Array<{ id: string; pathway_type: string }> }).templates;
    const journeys = ((await jRes.json()) as { journeys: Array<{ watch_id: string; status: string }> }).journeys;
    const activeWatchIds = new Set(
      journeys.filter((j) => j.status === 'provisioned' || j.status === 'active').map((j) => j.watch_id)
    );
    const assignedWithPilgrim = watches.filter((w) => w.pool_status === 'assigned' && w.active_pilgrim_id);
    const watch = assignedWithPilgrim.find((w) => !activeWatchIds.has(w.id)) ?? assignedWithPilgrim[0];
    const umrahTpl = templates.find((t) => t.pathway_type === 'umrah') ?? templates[0];
    if (!watch || !umrahTpl) throw new Error('Missing assigned watch or journey template');

    if (!activeWatchIds.has(watch.id)) {
      const pRes = await fetch(`/api/v1/watches/${watch.id}/provision-journey`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-spw-csrf': '1' },
        credentials: 'same-origin',
        body: JSON.stringify({ pilgrimId: watch.active_pilgrim_id, templateId: umrahTpl.id })
      });
      if (!pRes.ok) throw new Error(`Provision failed: ${pRes.status} ${await pRes.text()}`);
    }

    const cRes = await fetch(`/api/v1/watches/${watch.id}/access-code`, {
      method: 'POST',
      headers: { 'x-spw-csrf': '1' },
      credentials: 'same-origin'
    });
    if (!cRes.ok) throw new Error(`Access code failed: ${cRes.status}`);
    const codeData = (await cRes.json()) as { code: string };
    return { watchId: watch.id, code: codeData.code };
  });

  await page.getByRole('button', { name: /Sign Out/i }).click();

  await page.goto(`/p/${provisioned.code}`);
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(provisioned.watchId);

  // Inject simulated Makkah GPS fix: GPS MUST NEVER auto-complete a ritual stage (D-045)
  await page.evaluate(() => {
    window.__SPW_WATCH_SIM__?.setFix({ lat: 21.4225, lon: 39.8262, accuracy: 3, recordedAtMs: Date.now() });
  });

  await page.getByTestId('watch-tab-day').click();
  await expect(page.getByTestId('day-stages-list')).toBeVisible();
  const initialConfirmed = await page.evaluate(async () => {
    return new Promise<string[]>((resolve, reject) => {
      const req = indexedDB.open('watch-offline-v1', 1);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('progress', 'readonly');
        const g = tx.objectStore('progress').get('ritual_progress');
        g.onsuccess = () => {
          resolve((g.result as { confirmedStageIds?: string[] } | undefined)?.confirmedStageIds ?? []);
          db.close();
        };
        g.onerror = () => reject(g.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  expect(initialConfirmed).toHaveLength(0);

  // Pilgrim explicitly confirms current stage via "تم" / "Done"
  await page.getByTestId('day-confirm-completed').click();

  await expect.poll(async () => {
    return page.evaluate(async () => {
      return new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('watch-offline-v1', 1);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('progress', 'readonly');
          const g = tx.objectStore('progress').get('ritual_progress');
          g.onsuccess = () => {
            const ids = (g.result as { confirmedStageIds?: string[] } | undefined)?.confirmedStageIds ?? [];
            resolve(ids.length);
            db.close();
          };
          g.onerror = () => reject(g.error);
        };
        req.onerror = () => reject(req.error);
      });
    });
  }).toBe(1);

  // Reload /p/<code> and verify manual confirmation persisted in IndexedDB across reload
  await page.reload();
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(provisioned.watchId);
  await page.getByTestId('watch-tab-day').click();
  await expect(page.getByTestId('day-stages-list')).toContainText(/Done|تم/);
});
