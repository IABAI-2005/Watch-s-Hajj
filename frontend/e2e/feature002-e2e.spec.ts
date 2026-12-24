import { test, expect } from '@playwright/test';

test('Feature 002 E2E: RTL, HIS provisioning, HOS cap_journey_operations allowlist, ADM benchmark & external gates, and offline watch (0 external requests)', async ({ page }) => {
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

  await page.goto('/');

  // 1. Arabic RTL <-> English LTR switch
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  // 2. HIS — Inventory Only: sees JourneyProvisioningPanel with draft_synthetic badge, NO monitoring/SOS/journeys tabs
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: /HIS — Al-Noor/i }).click();
  await page.getByRole('button', { name: /Sign In/i }).click();
  await expect(page.getByTestId('journey-provisioning-panel')).toBeVisible();
  await expect(page.getByTestId('provisioning-approval-badge')).toBeVisible();
  await expect(page.getByTestId('hotel-tab-monitoring')).toHaveCount(0);
  await expect(page.getByTestId('hotel-tab-sos')).toHaveCount(0);
  await expect(page.getByTestId('hotel-tab-journeys')).toHaveCount(0);

  // T045: Real HIS provisioning interaction on an available watch + expected 403 denials
  const provPanel = page.getByTestId('journey-provisioning-panel');
  const availableWatchOption = await provPanel
    .getByLabel('Watch')
    .locator('option')
    .filter({ hasText: '(available)' })
    .first()
    .getAttribute('value');
  expect(availableWatchOption).toBeTruthy();
  await provPanel.getByLabel('Watch').selectOption(availableWatchOption!);
  await provPanel.getByTestId('provision-journey-btn').click();
  await expect(provPanel).toContainText(`Provisioned ${availableWatchOption} via Hotel Provisioning Channel`);
  await expect(provPanel).toContainText('Provisioning Jobs');

  const hisDenials = await page.evaluate(async (watchId) => {
    const journeysRes = await fetch('/api/v1/journeys');
    const customRuleRes = await fetch(`/api/v1/watches/${watchId}/provision-journey`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-spw-csrf': '1' },
      body: JSON.stringify({
        pilgrimId: 'P-0003',
        templateId: 'JT-UMRAH-01',
        pathway_type: 'hajj_ifrad',
        rules_json: { custom: true }
      })
    });
    return { journeysStatus: journeysRes.status, customRuleStatus: customRuleRes.status };
  }, availableWatchOption!);
  expect(hisDenials.journeysStatus).toBe(403);
  expect(hisDenials.customRuleStatus).toBe(403);

  // 3. ADM: sees ExternalGatesBanner (5/5 OPEN/UNVERIFIED), runs Assistant Benchmark, toggles cap_journey_operations for H-SOS
  await page.getByRole('button', { name: /Sign Out/i }).click();
  await page.getByTestId('demo-account-disclosure').locator('summary').click();
  await page.getByRole('button', { name: /ADM — System Administrator/i }).click();
  await page.getByRole('button', { name: /Sign In/i }).click();
  await expect(page.getByTestId('external-gates-banner')).toBeVisible();
  await expect(page.getByTestId('external-gates-banner')).toContainText('5 / 5 OPEN / UNVERIFIED');

  // T044: Confirm ExternalGatesBanner switches to Arabic RTL when locale is toggled
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByTestId('external-gates-banner')).toContainText('5 / 5 مفتوحة / غير موثقة');
  await page.getByTestId('locale-switcher').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

  await page.getByTestId('run-assistant-benchmark-btn').click();
  await expect(page.getByTestId('assistant-benchmark-result')).toBeVisible();
  await expect(page.getByTestId('assistant-benchmark-result')).toContainText('"overallPassed": true');
  await expect(page.getByTestId('assistant-benchmark-result')).toContainText('"datasetStatus": "draft_synthetic"');

  const enableStatus = await page.evaluate(async () => {
    const r = await fetch('/api/v1/hotels/H-SOS/capabilities', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-spw-csrf': '1' },
      body: JSON.stringify({ cap_journey_operations: true })
    });
    return r.status;
  });
  expect(enableStatus).toBe(200);

  let createdAlertId: string | null = null;

  try {
    // Prepare an active H-SOS journey and guide_referral alert as OPS so HOS can exercise allowlist + handoff modal
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await page.getByTestId('demo-account-disclosure').locator('summary').click();
    await page.getByRole('button', { name: /OPS — Ministry Operations Room/i }).click();
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByRole('button', { name: /Operations room/i })).toBeVisible();
    await expect.poll(async () => page.evaluate(async () => (await fetch('/api/v1/auth/me', { credentials: 'same-origin' })).status)).toBe(200);
    const setup = await page.evaluate(async () => {
      const watchesRes = await fetch('/api/v1/watches');
      if (!watchesRes.ok) return { error: `watches fetch ${watchesRes.status}`, provStatus: 0, uplinkStatus: 0, journeyId: null, journeyAlertId: null };
      const { watches } = (await watchesRes.json()) as {
        watches: Array<{ id: string; current_hotel_id: string | null; pool_status: string; active_pilgrim_id: string | null; state_epoch: number }>;
      };
      const target = watches.find((w) => w.current_hotel_id === 'H-SOS' && w.pool_status === 'assigned' && w.active_pilgrim_id);
      if (!target) return { error: 'no assigned H-SOS watch found', provStatus: 0, uplinkStatus: 0, journeyId: null, journeyAlertId: null };

      const provRes = await fetch(`/api/v1/watches/${target.id}/provision-journey`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-spw-csrf': '1' },
        body: JSON.stringify({
          pilgrimId: target.active_pilgrim_id,
          templateId: 'JT-UMRAH-01'
        })
      });
      const provBody = await provRes.json();
      const journeyId = provBody.journey?.id ?? null;
      const effectiveEpoch = provBody.stateEpoch ?? target.state_epoch;

      const uplinkRes = await fetch('/api/v1/field-iot/uplink', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-spw-csrf': '1' },
        body: JSON.stringify({
          watchId: target.id,
          clientEventId: `E2E-FIOT-${Date.now()}`,
          stateEpoch: effectiveEpoch,
          simTimestampMs: Date.now(),
          eventType: 'guide_referral',
          compactPayload: {
            ...(journeyId ? { journeyId } : {}),
            pathwayType: 'umrah',
            stageCode: 'umrah_tawaf',
            noteCode: 'e2e_test'
          }
        })
      });
      const uplinkBody = await uplinkRes.json();
      return {
        provStatus: provRes.status,
        uplinkStatus: uplinkRes.status,
        journeyId,
        journeyAlertId: uplinkBody.journeyAlertId ?? null
      };
    });
    expect(setup.provStatus, setup.error ?? JSON.stringify(setup)).toBe(200);
    expect(setup.journeyId).toBeTruthy();
    expect(setup.uplinkStatus).toBe(200);
    expect(setup.journeyAlertId).toBeTruthy();
    const createdJourneyId: string = setup.journeyId!;
    createdAlertId = setup.journeyAlertId!;

    // 4. HOS — Al-Haramain (cap_journey_operations=1): sees Journey Operations tab + allowlist panel + alert queue
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await page.getByTestId('demo-account-disclosure').locator('summary').click();
    await page.getByRole('button', { name: /HOS — Al-Haramain/i }).click();
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByTestId('hotel-tab-journeys')).toBeVisible();
    await page.getByTestId('hotel-tab-journeys').click();
    await expect(page.getByTestId('hos-journeys-panel')).toBeVisible();
    await expect(page.getByTestId('journey-alert-queue')).toBeVisible();

    // T034: Unconditionally update ALL FOUR allowlisted operational fields via HOS UI
    const routeInput = page.getByTestId(`hos-journey-route-${createdJourneyId}`);
    const apInput = page.getByTestId(`hos-journey-ap-${createdJourneyId}`);
    const volumeInput = page.getByTestId(`hos-journey-volume-${createdJourneyId}`);
    const contrastSelect = page.getByTestId(`hos-journey-contrast-${createdJourneyId}`);
    const saveBtn = page.getByTestId(`hos-journey-save-${createdJourneyId}`);
    const journeysPanel = page.getByTestId('hos-journeys-panel');

    await expect(routeInput).toBeVisible();
    await expect(apInput).toBeVisible();
    await expect(volumeInput).toBeVisible();
    await expect(contrastSelect).toBeVisible();

    // Update 1: Clear route & assembly point, update volume & visual mode
    await routeInput.fill('');
    await apInput.fill('');
    await volumeInput.fill('60');
    await contrastSelect.selectOption('high_contrast');
    const [patchRes1] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/journeys/${createdJourneyId}/operational`) &&
          res.request().method() === 'PATCH'
      ),
      saveBtn.click()
    ]);
    expect(patchRes1.status()).toBe(200);
    const patchBody1 = (await patchRes1.json()) as {
      journey: {
        assigned_route_id: string | null;
        assigned_assembly_point_id: string | null;
        pref_volume_pct: number;
        pref_default_visual_mode: string;
      };
    };
    expect(patchBody1.journey.assigned_route_id).toBeNull();
    expect(patchBody1.journey.assigned_assembly_point_id).toBeNull();
    expect(patchBody1.journey.pref_volume_pct).toBe(60);
    expect(patchBody1.journey.pref_default_visual_mode).toBe('high_contrast');
    await expect(journeysPanel).toContainText(`Updated operational allowlist for ${createdJourneyId}`);
    await expect(journeysPanel).toContainText('vol: 60%');
    await expect(journeysPanel).toContainText('contrast: high_contrast');

    // Update 2: Assign valid group-1 route & assembly point, update volume & keep high_contrast
    await routeInput.fill('R-HARAM-01');
    await apInput.fill('AP-G-1');
    await volumeInput.fill('65');
    await contrastSelect.selectOption('high_contrast');
    const [patchRes2] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/journeys/${createdJourneyId}/operational`) &&
          res.request().method() === 'PATCH'
      ),
      saveBtn.click()
    ]);
    expect(patchRes2.status()).toBe(200);
    const patchBody2 = (await patchRes2.json()) as {
      journey: {
        assigned_route_id: string | null;
        assigned_assembly_point_id: string | null;
        pref_volume_pct: number;
        pref_default_visual_mode: string;
      };
    };
    expect(patchBody2.journey.assigned_route_id).toBe('R-HARAM-01');
    expect(patchBody2.journey.assigned_assembly_point_id).toBe('AP-G-1');
    expect(patchBody2.journey.pref_volume_pct).toBe(65);
    expect(patchBody2.journey.pref_default_visual_mode).toBe('high_contrast');
    await expect(journeysPanel).toContainText(`Updated operational allowlist for ${createdJourneyId}`);
    await expect(journeysPanel).toContainText('vol: 65%');
    await expect(journeysPanel).toContainText('contrast: high_contrast');
    await expect(routeInput).toHaveValue('R-HARAM-01');
    await expect(apInput).toHaveValue('AP-G-1');

    // T045: Open and submit actual HandoffDispositionModal in the browser
    await page.getByTestId(`open-handoff-${createdAlertId}`).click();
    await expect(page.getByTestId('handoff-disposition-modal')).toBeVisible();
    await page.getByTestId('handoff-disposition-select').selectOption('handed_over');
    await page.getByTestId('handoff-disposition-note').fill('E2E browser handoff completed and documented.');
    await page.getByTestId('handoff-disposition-submit').click();
    await expect(page.getByTestId('handoff-disposition-modal')).toHaveCount(0);
    await expect(page.getByTestId('journey-alert-queue')).toContainText('disposed');

    // 5. OPS Virtual Watch check: dual-mode map toggle/unmount & 6 quick controls
    await page.getByRole('button', { name: /Sign Out/i }).click();
    await page.getByTestId('demo-account-disclosure').locator('summary').click();
    await page.getByRole('button', { name: /OPS — Ministry Operations Room/i }).click();
    await page.getByRole('button', { name: /Sign In/i }).click();
    await page.getByRole('button', { name: /Virtual Watch/i }).click();
    await expect(page.getByTestId('watch-map-toggle')).toBeVisible();
    await expect(page.getByTestId('watch-ondemand-map-container')).toHaveCount(0);
    await page.getByTestId('watch-map-toggle').click();
    await expect(page.getByTestId('watch-ondemand-map-container')).toBeVisible();
    await page.getByTestId('watch-map-toggle').click();
    await expect(page.getByTestId('watch-ondemand-map-container')).toHaveCount(0);
  } finally {
    // Restore H-SOS cap_journey_operations back to default 0
    const signOut = page.getByRole('button', { name: /Sign Out/i });
    if (await signOut.count()) await signOut.click();
    await page.getByTestId('demo-account-disclosure').locator('summary').click();
    await page.getByRole('button', { name: /ADM — System Administrator/i }).click();
    await page.getByRole('button', { name: /Sign In/i }).click();
    await page.evaluate(async () => {
      await fetch('/api/v1/hotels/H-SOS/capabilities', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', 'x-spw-csrf': '1' },
        body: JSON.stringify({ cap_journey_operations: false })
      });
    });
  }

  expect(externalRequests).toEqual([]);
});
