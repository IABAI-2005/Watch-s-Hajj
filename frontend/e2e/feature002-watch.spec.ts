import { test, expect } from '@playwright/test';

test('Arabic speech uses an Arabic voice and speaks ritual guidance', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, '__spwSpoken', { value: [], configurable: true });
    const FakeUtterance = class {
      text: string;
      lang = '';
      rate = 1;
      voice: { lang: string } | null = null;
      onend: ((event: SpeechSynthesisEvent) => void) | null = null;
      onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null;
      constructor(text: string) { this.text = text; }
    };
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
    const synthesis = window.speechSynthesis;
    Object.defineProperty(synthesis, 'getVoices', {
      configurable: true,
      value: () => [{ name: 'Arabic test voice', lang: 'ar-SA' }]
    });
    Object.defineProperty(synthesis, 'cancel', { configurable: true, value: () => undefined });
    Object.defineProperty(synthesis, 'speak', {
      configurable: true,
      value: (utterance: SpeechSynthesisUtterance) => {
        (window as typeof window & { __spwSpoken: Array<{ text: string; lang: string; voice: string | undefined }> }).__spwSpoken.push({
          text: utterance.text,
          lang: utterance.lang,
          voice: utterance.voice?.lang
        });
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.getByRole('button', { name: /Virtual Watch/i }).click();
  await page.getByTestId('watch-speak-guidance').click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __spwSpoken: unknown[] }).__spwSpoken.length)).toBe(1);
  await page.getByTestId('ritual-speak-guidance').click();
  const spoken = await page.evaluate(() => (window as typeof window & { __spwSpoken: Array<{ text: string; lang: string; voice: string | undefined }> }).__spwSpoken);
  expect(spoken).toHaveLength(2);
  expect(spoken.every((item) => item.lang.startsWith('ar') && item.voice?.startsWith('ar'))).toBe(true);
  expect(spoken[1].text).toContain('إرشاد تجريبي غير معتمد');
});

test('falls back to an English voice and English guidance when Arabic speech is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, '__spwSpoken', { value: [], configurable: true });
    const FakeUtterance = class {
      text: string;
      lang = '';
      rate = 1;
      voice: { lang: string } | null = null;
      onend: ((event: SpeechSynthesisEvent) => void) | null = null;
      onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null;
      constructor(text: string) { this.text = text; }
    };
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: FakeUtterance });
    const synthesis = window.speechSynthesis;
    Object.defineProperty(synthesis, 'getVoices', {
      configurable: true,
      value: () => [{ name: 'English test voice', lang: 'en-US' }]
    });
    Object.defineProperty(synthesis, 'cancel', { configurable: true, value: () => undefined });
    Object.defineProperty(synthesis, 'speak', {
      configurable: true,
      value: (utterance: SpeechSynthesisUtterance) => {
        (window as typeof window & { __spwSpoken: Array<{ text: string; lang: string; voice: string | undefined }> }).__spwSpoken.push({
          text: utterance.text,
          lang: utterance.lang,
          voice: utterance.voice?.lang
        });
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.getByRole('button', { name: /Virtual Watch/i }).click();
  await page.getByTestId('watch-speak-guidance').click();
  await expect.poll(() => page.evaluate(() => (window as typeof window & { __spwSpoken: unknown[] }).__spwSpoken.length)).toBe(1);
  const spoken = await page.evaluate(() => (window as typeof window & { __spwSpoken: Array<{ text: string; lang: string; voice: string | undefined }> }).__spwSpoken);
  expect(spoken[0].lang).toBe('en-US');
  expect(spoken[0].voice).toBe('en-US');
  expect(spoken[0].text).not.toMatch(/[\u0600-\u06FF]/);
  expect(spoken[0].text).toMatch(/Continue straight|Turn left|Turn right|Turn around|arrived|no active navigation route/i);
  await expect(page.getByRole('status').filter({ hasText: /English fallback|صوت إنجليزي/i })).toBeVisible();
});

test('Feature 002 US3: Offline Virtual Watch — simple primary default, on-demand map toggle/unmount, six quick controls, non-ASR banner & 0 external requests', async ({ page }) => {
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
  await page.getByRole('button', { name: /Sign In/i }).click();
  await expect(page.getByTestId('sim-clock-bar')).toBeVisible();
  await page.getByRole('button', { name: /Virtual Watch/i }).click();

  // Theme toggle changes the actual document theme and can be reversed.
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Default simple primary mode: map renderer is unmounted / inactive
  await expect(page.getByTestId('watch-sos-button')).toBeVisible();
  await page.getByTestId('watch-speak-guidance').click();
  await expect(page.getByRole('status').filter({ hasText: /الإرشاد|النطق|الصوت|guidance|speech/i })).toBeVisible();
  await page.getByTestId('watch-voice-auto').click();
  await expect(page.getByTestId('watch-voice-auto')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('watch-sim-step-off').click();
  await expect(page.getByText(/deviated|off.route|انحراف|خارج المسار/i).first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /guidance|الإرشاد|الصوت|speech|voice/i })).toBeVisible();
  await page.getByTestId('watch-voice-auto').click();
  await page.getByTestId('watch-offline-toggle').click();
  await expect(page.getByText(/Offline|أوفلاين/).first()).toBeVisible();
  await page.evaluate(() => {
    const device = document.querySelector('.watch-device-shell');
    if (device) window.scrollTo(0, window.scrollY + device.getBoundingClientRect().top - 180);
  });
  await page.locator('.watch-device-shell').screenshot({ path: '../.impeccable/shots/virtual-watch-final.png' });
  await expect(page.getByTestId('watch-ondemand-map-container')).toHaveCount(0);

  // All 6 quick contextual controls exist and work offline
  for (const key of ['where_am_i', 'next_step', 'repeat_instructions', 'completed_step', 'not_sure', 'need_help']) {
    await expect(page.getByTestId(`quick-btn-${key}`)).toBeVisible();
  }
  await page.getByTestId('quick-btn-where_am_i').click();
  await expect(page.getByTestId('watch-audio-cue-badge')).toBeVisible();
  await expect(page.getByTestId('watch-haptic-badge')).toBeVisible();
  await expect(page.getByTestId('assistant-response-card')).toBeVisible();

  // Simulated voice drawer displays explicit non-ASR disclaimer
  await expect(page.getByTestId('simulated-voice-drawer')).toContainText(/NOT VALIDATED ARABIC ASR|ليس تعرفاً صوتياً/i);

  // Toggle On-Demand Map ON -> mounts container + simulation-vs-hardware disclaimer
  await page.getByTestId('watch-map-toggle').click();
  await expect(page.getByTestId('watch-ondemand-map-container')).toBeVisible();
  await expect(page.getByTestId('watch-map-sim-disclaimer')).toBeVisible();
  await expect(page.getByTestId('offline-map-canvas')).toHaveAttribute('data-route-waypoints', /[2-9]|[1-9][0-9]+/);

  // Toggle On-Demand Map OFF -> unmounts immediately
  await page.getByTestId('watch-map-toggle').click();
  await expect(page.getByTestId('watch-ondemand-map-container')).toHaveCount(0);

  // Zero external network requests
  expect(externalRequests).toEqual([]);
});
