import { test, expect, type Page } from '@playwright/test';
import { signInWithDemoPassword } from './demo-auth';

async function signInAs(page: Page, label: RegExp): Promise<void> {
  await page.goto('/');
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: label }).click();
  await signInWithDemoPassword(page);
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();
}

interface IssuedResponse {
  watchId: string;
  codeId: string;
  code: string;
  path: string;
  url: string;
  issuedAtWall: string;
}

/**
 * Part 2: Generate watch link on handover screen + hotel dashboard.
 * Covers full link/QR/copy only at generation, clean-context /p/<code>, reload persistence,
 * regenerate + revoke invalidation, and role/hotel visibility.
 */
test('Part 2: OPS generates watch link on handover, copy/QR shown once, clean context survives reload, regenerate + revoke invalidate', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await signInAs(page, /OPS — Ministry Operations Room/i);
  await page.goto('/handover');
  await expect(page.getByTestId('handover-screen')).toBeVisible();

  const watches = await page.evaluate(async () => {
    const res = await fetch('/api/v1/watches', { credentials: 'same-origin' });
    return (await res.json()) as { watches: Array<{ id: string; pool_status: string; device_has_pilgrim_data: number | boolean }> };
  });
  const chosen = watches.watches.find(
    (w) => w.pool_status === 'assigned' && Boolean(w.device_has_pilgrim_data)
  );
  expect(chosen, 'an assigned watch must exist in the isolated demo DB').toBeTruthy();
  const watchId = chosen!.id;

  await page.getByTestId('handover-watch-select').selectOption(watchId);
  const panel = page.getByTestId('watch-link-panel');
  await expect(panel).toBeVisible();

  const [issuedResp] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith(`/api/v1/watches/${watchId}/access-code`) && r.request().method() === 'POST'
    ),
    page.getByTestId('watch-link-generate').click()
  ]);
  expect(issuedResp.status()).toBe(200);
  const issued = (await issuedResp.json()) as IssuedResponse;
  expect(issued.path).toBe(`/p/${issued.code}`);
  expect(new URL(issued.url).origin).toBe(new URL(page.url()).origin);
  expect(issued.url).toBe(`${new URL(page.url()).origin}/p/${issued.code}`);

  // Full link + copy + locally generated QR appear at generation.
  await expect(page.getByTestId('watch-link-url')).toHaveValue(issued.url);
  const qr = page.getByTestId('watch-link-qr');
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute('src', /^data:image\/png;base64,/);
  await page.getByTestId('watch-link-copy').click();
  await expect(page.getByTestId('watch-link-copy')).toContainText(/Copied|تم النسخ/i);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (clipboard) expect(clipboard).toBe(issued.url);

  // Clean context (separate browser storage) opens the full link and survives reload.
  const cleanContext = await browser.newContext();
  const cleanPage = await cleanContext.newPage();
  await cleanPage.goto(issued.url);
  await expect(cleanPage.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await cleanPage.reload();
  await expect(cleanPage.getByTestId('pilgrim-watch-id')).toHaveText(watchId);
  await expect(cleanPage.getByTestId('pilgrim-invalid-code')).toHaveCount(0);

  // Regenerate (with confirm) replaces the link; old link and old session stop working.
  page.once('dialog', (dialog) => void dialog.accept());
  const [regenResp] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith(`/api/v1/watches/${watchId}/access-code`) && r.request().method() === 'POST'
    ),
    page.getByTestId('watch-link-regenerate').click()
  ]);
  expect(regenResp.status()).toBe(200);
  const regenerated = (await regenResp.json()) as IssuedResponse;
  expect(regenerated.code).not.toBe(issued.code);
  expect(regenerated.url).not.toBe(issued.url);
  await expect(page.getByTestId('watch-link-url')).toHaveValue(regenerated.url);

  const oldLinkContext = await browser.newContext();
  const oldLinkPage = await oldLinkContext.newPage();
  await oldLinkPage.goto(issued.url);
  await expect(oldLinkPage.getByTestId('pilgrim-invalid-code')).toBeVisible();
  // The old session (already established in cleanContext) must also be rejected after regenerate:
  // the watch keeps working offline by design (D-054) while showing the revoked-session banner.
  await cleanPage.reload();
  await expect(cleanPage.getByTestId('pilgrim-session-revoked')).toBeVisible();

  const newLinkContext = await browser.newContext();
  const newLinkPage = await newLinkContext.newPage();
  await newLinkPage.goto(regenerated.url);
  await expect(newLinkPage.getByTestId('pilgrim-watch-id')).toHaveText(watchId);

  // Reloading the ops page later shows status only — never the full link or QR again.
  await page.reload();
  await expect(page.getByTestId('handover-screen')).toBeVisible();
  await page.getByTestId('handover-watch-select').selectOption(watchId);
  await expect(page.getByTestId('watch-link-status')).toBeVisible();
  await expect(page.getByTestId('watch-link-url')).toHaveCount(0);
  await expect(page.getByTestId('watch-link-qr')).toHaveCount(0);

  // Revoke (with confirm) ends access immediately.
  page.once('dialog', (dialog) => void dialog.accept());
  const [revokeResp] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith(`/api/v1/watches/${watchId}/access-code/revoke`) && r.request().method() === 'POST'
    ),
    page.getByTestId('watch-link-revoke').click()
  ]);
  expect(revokeResp.status()).toBe(200);
  await expect(page.getByTestId('watch-link-generate')).toBeVisible();
  await newLinkPage.reload();
  await expect(newLinkPage.getByTestId('pilgrim-session-revoked')).toBeVisible();
  // A fresh browser context with the revoked link cannot establish any session at all.
  const revokedFreshContext = await browser.newContext();
  const revokedFreshPage = await revokedFreshContext.newPage();
  await revokedFreshPage.goto(regenerated.url);
  await expect(revokedFreshPage.getByTestId('pilgrim-invalid-code')).toBeVisible();
  await revokedFreshContext.close();

  await Promise.all([cleanContext.close(), oldLinkContext.close(), newLinkContext.close()]);
});

test('Part 2: watch link panel visible only to OPS, ADM, and same-hotel HIS (never HOS)', async ({ page }) => {
  // HOS: must not see the panel on hotel dashboard or handover screen.
  await signInAs(page, /HOS — Al-Safwa/i);
  await page.goto('/hotel');
  await expect(page.getByRole('button', { name: /Inventory & Lifecycle/i })).toBeVisible();
  await expect(page.getByTestId('watch-link-panel')).toHaveCount(0);
  await page.goto('/handover');
  await expect(page.getByTestId('handover-screen')).toBeVisible();
  await expect(page.getByTestId('watch-link-panel')).toHaveCount(0);
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // HIS: sees the panel on hotel dashboard and handover, scoped to own hotel watches.
  await signInAs(page, /HIS — Al-Noor/i);
  await expect(page.getByTestId('watch-link-panel')).toBeVisible();
  await expect(page.getByTestId('watch-link-static-note')).toHaveCount(0);
  const select = page.getByTestId('watch-link-watch-select');
  const options = await select.locator('option').allTextContents();
  expect(options.length).toBeGreaterThan(0);
  expect(options.every((text) => text.includes('(H-INV)'))).toBe(true);
  const [hisIssueResp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/access-code') && r.request().method() === 'POST'),
    page.getByTestId('watch-link-generate').click()
  ]);
  expect(hisIssueResp.status()).toBe(200);
  await expect(page.getByTestId('watch-link-url')).toHaveValue(/\/p\//);
  await page.goto('/handover');
  await expect(page.getByTestId('handover-screen')).toBeVisible();
  await expect(page.getByTestId('watch-link-panel')).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // ADM: sees the panel on handover.
  await signInAs(page, /ADM — System Administrator/i);
  await page.goto('/handover');
  await expect(page.getByTestId('watch-link-panel')).toBeVisible();
});
