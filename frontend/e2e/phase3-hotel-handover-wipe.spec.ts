import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

async function signInAs(page: import('@playwright/test').Page, labelPattern: RegExp) {
  await page.goto('/');
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: labelPattern }).click();
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();
}

test('Feature 003 Phase 3: HOS custom route editor & draft edit -> OPS approve -> SHA-256 package -> HIS handover Ready -> failed flush blocks wipe -> OPS flush succeeds before wipe', async ({ page }) => {
  // 1. HOS (Al-Safwa H-MON, cap_journey_operations = 1) creates own-hotel route draft
  //    with explicit custom waypoints and an explicit activity datetime (no hardcoded defaults).
  await signInAs(page, /HOS — Al-Safwa/i);
  await page.getByTestId('hotel-tab-journeys').click();
  await expect(page.getByTestId('hos-hotel-routes-panel')).toBeVisible();
  await page.getByTestId('route-draft-name-ar').fill('مسار الصفوة التجريبي');
  await page.getByTestId('route-draft-name-en').fill('Al-Safwa Test Walk');

  await page.getByTestId('route-wp-lat-0').fill('21.4221');
  await page.getByTestId('route-wp-lon-0').fill('39.8261');
  await page.getByTestId('route-wp-label-ar-0').fill('بوابة الفندق');
  await page.getByTestId('route-wp-label-en-0').fill('Hotel Gate');

  await page.getByTestId('route-wp-lat-1').fill('21.4229');
  await page.getByTestId('route-wp-lon-1').fill('39.8271');
  await page.getByTestId('route-wp-label-ar-1').fill('الممر الأوسط');
  await page.getByTestId('route-wp-label-en-1').fill('Mid Corridor');

  await page.getByTestId('route-add-waypoint-btn').click();
  await page.getByTestId('route-wp-lat-2').fill('21.4237');
  await page.getByTestId('route-wp-lon-2').fill('39.8278');
  await page.getByTestId('route-wp-label-ar-2').fill('ساحة الحرم');
  await page.getByTestId('route-wp-label-en-2').fill('Haram Plaza');

  await page.getByTestId('route-add-activity-btn').click();
  await page.getByTestId('route-act-label-ar-0').fill('تجمع الصباح');
  await page.getByTestId('route-act-label-en-0').fill('Morning Assembly');
  await page.getByTestId('route-act-start-0').fill('2026-12-27T08:30');

  const [createResp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/routes') && r.request().method() === 'POST'),
    page.getByTestId('create-route-draft-btn').click()
  ]);
  expect(createResp.status()).toBe(200);
  const createdJson = (await createResp.json()) as { route: { id: string; is_approved: number; version: number; waypoints: unknown[]; activityTimes: unknown[] } };
  const routeId = createdJson.route.id;
  expect(createdJson.route.is_approved).toBe(0);
  expect(createdJson.route.waypoints).toHaveLength(3);
  expect(createdJson.route.activityTimes).toHaveLength(1);
  await expect(page.getByTestId(`hotel-route-row-${routeId}`)).toBeVisible();

  // 1b. HOS edits the existing own-hotel draft via PATCH /api/v1/routes/:id -> stays is_approved = 0
  await page.getByTestId(`edit-hotel-route-${routeId}`).click();
  await page.getByTestId('route-draft-name-en').fill('Al-Safwa Test Walk Edited');
  const [patchResp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(`/api/v1/routes/${routeId}`) && r.request().method() === 'PATCH'),
    page.getByTestId('create-route-draft-btn').click()
  ]);
  expect(patchResp.status()).toBe(200);
  const patchedJson = (await patchResp.json()) as { route: { is_approved: number; version: number; name_en: string } };
  expect(patchedJson.route.is_approved).toBe(0);
  expect(patchedJson.route.version).toBe(createdJson.route.version + 1);
  await expect(page.getByTestId(`hotel-route-row-${routeId}`)).toContainText(/v2/);
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 2. OPS approves the draft route -> computes turnPoints
  await signInAs(page, /OPS — Ministry Operations Room/i);
  await expect(page.getByTestId('ops-route-approval-queue')).toBeVisible();
  const approveBtn = page.getByTestId('ops-route-approval-queue').getByRole('button', { name: /Approve|اعتماد/i }).first();
  await expect(approveBtn).toBeVisible();
  await approveBtn.click();
  await expect(page.getByTestId('ops-route-approval-queue')).toContainText(/Approved|معتمد/);
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 3. HOS builds versioned SHA-256 hotel package
  await signInAs(page, /HOS — Al-Safwa/i);
  await page.getByTestId('hotel-tab-journeys').click();
  await page.getByTestId('build-hotel-package-btn').click();
  await expect(page.getByTestId('hotel-latest-package')).toBeVisible();
  await expect(page.getByTestId('hotel-latest-package')).toContainText('sha256:');
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 4. HIS opens /handover -> track replay is strictly DENIED; completes 4-check handover -> Ready
  await signInAs(page, /HIS — Al-Noor/i);
  await page.getByRole('button', { name: /Handover & Wipe|التسليم والمسح/i }).click();
  await expect(page.getByTestId('handover-screen')).toBeVisible();
  await expect(page.getByTestId('track-replay-denied')).toBeVisible();
  await expect(page.getByTestId('track-replay-panel')).toHaveCount(0);

  await page.getByTestId('handover-check-package').check();
  await page.getByTestId('handover-check-gps').check();
  await page.getByTestId('handover-check-sound').check();
  await page.getByTestId('handover-check-airplane').check();
  await page.getByTestId('handover-submit').click();
  await expect(page.getByTestId('handover-ready-badge')).toBeVisible();

  // Helper to seed & read IndexedDB outbox items
  const seedOutbox = async (item: Record<string, unknown>) => {
    await page.evaluate(async (entry) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('watch-offline-v1', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('package')) db.createObjectStore('package');
          if (!db.objectStoreNames.contains('progress')) db.createObjectStore('progress');
          if (!db.objectStoreNames.contains('track')) db.createObjectStore('track', { keyPath: 'id', autoIncrement: true });
          if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'clientEventId' });
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
        };
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['package', 'outbox'], 'readwrite');
          tx.objectStore('package').put({ watchId: 'W-SEED' }, 'pilgrim_plan');
          tx.objectStore('outbox').put(entry, undefined);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    }, item);
  };

  const countOutbox = async () =>
    page.evaluate(async () => {
      return new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('watch-offline-v1', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'clientEventId' });
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('outbox')) {
            db.close();
            resolve(0);
            return;
          }
          const tx = db.transaction('outbox', 'readonly');
          const getAll = tx.objectStore('outbox').getAll();
          getAll.onsuccess = () => {
            resolve(getAll.result.length);
            db.close();
          };
          getAll.onerror = () => reject(getAll.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

  // 5. Failed flush blocks wipe: HIS has no watch session, so 'flushed' uplink fails (403)
  //    and the pending SOS event MUST stay safely in IndexedDB.
  const selectedWatchId = await page.getByTestId('handover-watch-select').inputValue();
  await seedOutbox({
    clientEventId: 'e2e-flush-fail-sos-1',
    seq: 1,
    channel: 'telemetry',
    eventType: 'sos',
    payload: {
      watchId: selectedWatchId,
      clientEventId: 'e2e-flush-fail-sos-1',
      seq: 1,
      stateEpoch: 1,
      simTimestampMs: Date.now(),
      recordedAtMs: Date.now(),
      lat: 21.4225,
      lon: 39.8262,
      batteryPct: 80,
      connectionStatus: 'connected',
      routeStatus: 'no_route',
      eventType: 'sos'
    },
    recordedAtMs: Date.now(),
    gpsTimestampMs: null,
    queuedOffline: true,
    status: 'pending',
    attempts: 0,
    nextRetryAtMs: 0,
    lastError: null
  });

  await page.getByTestId('wipe-unsent-action').selectOption('flushed');
  await page.getByTestId('handover-run-wipe').click();
  await expect(page.getByTestId('handover-error')).toBeVisible();
  await expect(page.getByTestId('wipe-confirmed-badge')).toHaveCount(0);
  expect(await countOutbox()).toBe(1);
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 6. Successful flush before wipe: OPS can flush the pending telemetry event -> 200 uplink -> wipe confirmed
  await signInAs(page, /OPS — Ministry Operations Room/i);
  await page.getByRole('button', { name: /Handover & Wipe|التسليم والمسح/i }).click();
  await expect(page.getByTestId('handover-screen')).toBeVisible();
  await page.getByTestId('wipe-unsent-action').selectOption('flushed');

  const [uplinkResp, wipeResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/telemetry/uplink') && r.request().method() === 'POST'),
    page.waitForResponse((r) => r.url().includes('/wipe-report') && r.request().method() === 'POST'),
    page.getByTestId('handover-run-wipe').click()
  ]);
  expect(uplinkResp.status()).toBe(200);
  expect(wipeResp.status()).toBe(200);
  const wipeJson = (await wipeResp.json()) as { wipeReport: { unsentEventsAction: string; unsentEventsCount: number; wipeConfirmed: boolean } };
  expect(wipeJson.wipeReport.unsentEventsAction).toBe('flushed');
  expect(wipeJson.wipeReport.unsentEventsCount).toBeGreaterThanOrEqual(1);
  expect(wipeJson.wipeReport.wipeConfirmed).toBe(true);
  await expect(page.getByTestId('wipe-confirmed-badge')).toBeVisible();
  expect(await countOutbox()).toBe(0);
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 7. R38: Group Supervisor (GS) can see local track replay panel on MinistryDashboard
  //    but has NO navigation access to hotel handover/wipe controls.
  await signInAs(page, /GS — Group Supervisor/i);
  await expect(page.getByTestId('track-replay-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: /Handover & Wipe|التسليم والمسح/i })).toHaveCount(0);
});
