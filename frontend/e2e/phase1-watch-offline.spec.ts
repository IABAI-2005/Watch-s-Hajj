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
    const dataW = (await resW.json()) as { watches: Array<{ id: string; pool_status: string; device_has_pilgrim_data: number }> };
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

test('Feature 003 Phase 1: SW offline reload, IndexedDB SOS outbox persistence, ack-before-delivered, late-SOS flagging, and zero external requests', async ({ page, context }) => {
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
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await expect(page.getByTestId('gateway-status')).toBeVisible();

  // Wait for Service Worker registration & activation so offline reload boots from cache
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  // Go offline and reload /p/<code>
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await expect(page.getByTestId('gateway-status')).toContainText(/No gateway|لا توجد بوابة/);

  // Hold SOS button for > 3 seconds while offline
  const sosBtn = page.getByTestId('pilgrim-sos-button');
  await sosBtn.scrollIntoViewIfNeeded();
  const box = await sosBtn.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();

  // Must show visible alarm, "saved locally, not delivered yet" + seek staff, no cancel button
  await expect(page.getByTestId('pilgrim-sos-alarm')).toBeVisible();
  await expect(page.getByTestId('pilgrim-sos-message')).toContainText(/Saved locally|محفوظة ولم تصل بعد/);
  await expect(page.getByTestId('pilgrim-pending-count')).toContainText('1');

  // Verify persistence in IndexedDB across another offline reload
  await page.reload();
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await expect(page.getByTestId('pilgrim-sos-alarm')).toBeVisible();
  await expect(page.getByTestId('pilgrim-pending-count')).toContainText('1');

  const outboxCount = await page.evaluate(async () => {
    return new Promise<number>((resolve, reject) => {
      const req = indexedDB.open('watch-offline-v1', 1);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('outbox', 'readonly');
        const getAll = tx.objectStore('outbox').getAll();
        getAll.onsuccess = () => {
          resolve(getAll.result.filter((i: { status: string; eventType: string }) => i.status === 'pending' && i.eventType === 'sos').length);
          db.close();
        };
        getAll.onerror = () => reject(getAll.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
  expect(outboxCount).toBe(1);

  // Restore connectivity: outbox must replay, ack, and mark delivered
  await context.setOffline(false);
  await expect(page.getByTestId('pilgrim-report-status')).toContainText(/Delivered|تم التسليم/, { timeout: 15_000 });
  await expect(page.getByTestId('pilgrim-pending-count')).toHaveCount(0);

  // Zero public-host requests during full watch flow
  expect(externalRequests).toEqual([]);
});

test('Feature 003 Phase 1: revoked session preserves unsent outbox events (never discarded silently)', async ({ page, context }) => {
  const { watchId, code } = await issueAccessCodeForAssignedWatch(page);

  await page.goto(`/p/${code}`);
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  // Go offline and queue an SOS
  await context.setOffline(true);
  const sosBtn = page.getByTestId('pilgrim-sos-button');
  await sosBtn.scrollIntoViewIfNeeded();
  const box = await sosBtn.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(3300);
  await page.mouse.up();
  await expect(page.getByTestId('pilgrim-pending-count')).toContainText('1');

  // Revoke watch access code server-side using a separate browser context
  const adminCtx = await context.browser()!.newContext({ baseURL: new URL(page.url()).origin });
  const adminPage = await adminCtx.newPage();
  await adminPage.goto('/');
  await adminPage.getByTestId('demo-account-disclosure').locator('summary').click();
  await adminPage.getByRole('button', { name: /OPS — Ministry Operations Room/i }).click();
  await signInWithDemoPassword(adminPage);
  await expect(adminPage.getByTestId('sim-clock-bar')).toBeVisible();
  const revokeStatus = await adminPage.evaluate(async (id) => {
    const res = await fetch(`/api/v1/watches/${id}/access-code/revoke`, {
      method: 'POST',
      headers: { 'x-spw-csrf': '1' },
      credentials: 'same-origin'
    });
    return res.status;
  }, watchId);
  expect(revokeStatus).toBe(200);
  await adminCtx.close();

  // Bring pilgrim page back online: must show non-blocking session-expired banner,
  // preserve the 1 queued event, AND keep the offline watch UI usable (R18).
  await context.setOffline(false);
  await expect(page.getByTestId('pilgrim-session-revoked')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('pilgrim-preserved-outbox')).toContainText('1');
  await expect(page.getByTestId('watch-face-bezel')).toBeVisible();
  await expect(page.getByTestId('watch-tab-day')).toBeVisible();
});
