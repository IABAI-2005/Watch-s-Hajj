import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

const accounts = [
  { label: /OPS — Ministry Operations Room/i, preview: 'Follow pilgrim movement', storyImage: 'masjid-al-haram-night.jpg', dashboard: /Ministry Dashboard/i, canReset: true, canSimulate: true },
  { label: /ADM — System Administrator/i, preview: 'Manage system access', storyImage: 'mina-tents.jpg', dashboard: /Ministry Dashboard/i, canReset: true, canSimulate: true },
  { label: /MV — Ministry Viewer/i, preview: 'Review ministry level', storyImage: 'kaaba-2024.jpg', dashboard: /Ministry Dashboard/i, canReset: false, canSimulate: false },
  { label: /GS — Group Supervisor/i, preview: 'Follow your group', storyImage: 'masjid-al-haram-night.jpg', dashboard: /Ministry Dashboard/i, canReset: false, canSimulate: false },
  { label: /HIS — Al-Noor/i, preview: 'Manage watches and hotel inventory', storyImage: 'mina-tents.jpg', dashboard: /Hotel Dashboard/i, canReset: false, canSimulate: false },
  { label: /HOS — Al-Safwa/i, preview: 'Monitor hotel operations', storyImage: 'kaaba-2024.jpg', dashboard: /Hotel Dashboard/i, canReset: false, canSimulate: false },
  { label: /HOS — Al-Haramain/i, preview: 'Receive and follow hotel emergency', storyImage: 'masjid-al-haram-night.jpg', dashboard: /Hotel Dashboard/i, canReset: false, canSimulate: false }
];

test('all six roles open their dashboard with role-scoped navigation', async ({ page }) => {
  await page.goto('/');

  for (const [index, account] of accounts.entries()) {
    if (index > 0) await page.getByRole('button', { name: /Sign Out/i }).click();
    if (index === 0) {
      await expect(page.getByRole('button', { name: account.label })).toHaveCount(0);
      await page.screenshot({ path: '../.impeccable/shots/login-final.png', fullPage: true });
    }
    await page.getByTestId('demo-account-disclosure').locator('summary').click();
    await page.getByRole('button', { name: account.label }).click();
    await expect(page.getByTestId('demo-role-preview')).toContainText(account.preview);
    await expect(page.locator('.login-story')).toHaveCSS('background-image', new RegExp(account.storyImage));
    await expect(page.locator('.demo-role-photo-main')).toHaveAttribute('src', new RegExp(account.storyImage));
    await expect.poll(() => page.getByTestId('demo-role-preview').locator('img').evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
    await signInWithDemoPassword(page);

    await expect.poll(async () => page.evaluate(async () => (await fetch('/api/v1/auth/me', { credentials: 'same-origin' })).status)).toBe(200);
    await expect(page.getByTestId('sim-clock-bar')).toBeVisible();
    await expect(page.getByRole('button', { name: account.dashboard }).first()).toBeVisible();
    const demoStatus = await page.evaluate(async () => {
      const res = await fetch('/api/v1/simulation/demo/status', { credentials: 'same-origin' });
      return (await res.json()) as { resetAvailable: boolean };
    });
    const expectResetVisible = account.canReset && demoStatus.resetAvailable;
    await expect(page.getByRole('button', { name: /Reset demo data/i })).toHaveCount(expectResetVisible ? 1 : 0);
    if (account.canReset && !demoStatus.resetAvailable) {
      // Security contract: non-demo/isolated databases must reject reset attempts with HTTP 403.
      const resetStatus = await page.evaluate(async () => {
        const res = await fetch('/api/v1/simulation/demo/reset', {
          method: 'POST',
          headers: { 'x-spw-csrf': '1' },
          credentials: 'same-origin'
        });
        return res.status;
      });
      expect(resetStatus).toBe(403);
    }
    await expect(page.getByRole('button', { name: /Virtual Watch/i })).toHaveCount(account.canSimulate ? 1 : 0);
  }
});
