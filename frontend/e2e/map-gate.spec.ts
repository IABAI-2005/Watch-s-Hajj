import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

/**
 * SC-008 Real Offline Map Gate (npm run test:e2e:map-gate).
 * Requires a legally verified makkah.pmtiles + manifest.json installed in runtime data/map/.
 * Skips cleanly when the unverified external dataset is not yet present.
 */
test('SC-008 Offline Makkah & Holy Sites map gate (zero external requests, Range 206, attribution)', async ({ page }) => {
  const externalRequests: string[] = [];
  const tileResponses: number[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/map/makkah.pmtiles')) tileResponses.push(response.status());
  });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost') || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    externalRequests.push(url);
    return route.abort();
  });

  await page.goto('/');
  await signInWithDemoPassword(page);
  await page.waitForURL(/\/(ministry|hotel|watch)$/);

  const status = await page.evaluate(async () => {
    const response = await fetch('/api/v1/map/status', { credentials: 'same-origin' });
    return response.json();
  });
  test.skip(!status.installed, 'UNVERIFIED external gate: data/map/makkah.pmtiles + manifest.json not installed yet');

  if (await page.getByRole('button', { name: /Map|خريطة/ }).count()) {
    await page.getByRole('button', { name: /Map|خريطة/ }).first().click();
  }
  if (await page.getByTestId('watch-map-toggle').count()) {
    await page.getByTestId('watch-map-toggle').click();
  }
  await expect(page.getByTestId('offline-map-canvas')).toBeVisible();
  await expect.poll(() => tileResponses.some((status) => status === 206)).toBe(true);
  expect(status.attribution).toBeTruthy();
  expect(externalRequests).toEqual([]);
  await page.screenshot({ path: '../.impeccable/shots/offline-map-final.png', fullPage: true });
});
