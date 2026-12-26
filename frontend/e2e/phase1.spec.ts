import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

test('Phase 1 E2E: RTL switch, Virtual Watch SOS, and Adaptive Hotel Dashboard (no external requests)', async ({ page }) => {
  const externalRequests: string[] = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost') || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    externalRequests.push(url);
    return route.abort();
  });

  await page.goto('/');
  // Switch Arabic RTL <-> English LTR
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  // Sign in as OPS and open Virtual Watch
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();
  await page.getByRole('button', { name: /Virtual Watch/i }).click();
  await expect(page.getByTestId('watch-sos-button')).toBeVisible();

  // Sign out and sign in as Inventory-only HIS (no Monitoring / SOS tabs)
  await page.getByRole('button', { name: /Sign Out/i }).click();
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: /HIS — Al-Noor/i }).click();
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('hotel-tab-monitoring')).toHaveCount(0);
  await expect(page.getByTestId('hotel-tab-sos')).toHaveCount(0);

  expect(externalRequests).toEqual([]);
});
