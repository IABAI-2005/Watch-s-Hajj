import { test, expect } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

async function issueWatchCode(page: import('@playwright/test').Page): Promise<{ watchId: string; code: string }> {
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
    const w = dataW.watches.find((item) => item.pool_status === 'assigned' && item.device_has_pilgrim_data === 1);
    if (!w) throw new Error('No assigned watch found');
    const resC = await fetch(`/api/v1/watches/${w.id}/access-code`, {
      method: 'POST',
      headers: { 'x-spw-csrf': '1' },
      credentials: 'same-origin'
    });
    const dataC = (await resC.json()) as { code: string };
    return { watchId: w.id, code: dataC.code };
  });

  await page.getByRole('button', { name: /Sign Out/i }).click();
  return issued;
}

test('Feature 003 T3.7: runtime zero-public-host network audit for /p/<code>', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { watchId, code } = await issueWatchCode(page);

  const publicHostRequests: string[] = [];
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
    publicHostRequests.push(url);
    return route.abort();
  });

  await page.goto(`/p/${code}`);
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);

  // Exercise every interactive surface on /p/<code>
  await page.getByTestId('watch-face-tap').click();
  await page.getByTestId('watch-map-toggle').click();
  await expect(page.getByTestId('watch-on-demand-map')).toBeVisible();
  await page.getByTestId('watch-map-close').click();
  await page.getByTestId('watch-tab-day').click();
  await page.getByRole('button', { name: /Back to watch|العودة للساعة/i }).click();
  await page.getByTestId('watch-help-button').click();
  await page.getByRole('button', { name: /Back to watch|العودة للساعة/i }).click();
  await page.getByTestId('watch-audio-toggle').click();
  await page.getByRole('button', { name: /Back to watch|العودة للساعة/i }).click();

  // Offline reload check
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await context.setOffline(false);

  expect(publicHostRequests).toEqual([]);
});
