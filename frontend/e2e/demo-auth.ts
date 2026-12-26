import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

function loadDemoPassword(): string {
  if (process.env.DEMO_PASSWORD) return process.env.DEMO_PASSWORD;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(here, '../../.env');
  if (fs.existsSync(envPath)) {
    for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      if (line.slice(0, eq).trim() === 'DEMO_PASSWORD') {
        return line.slice(eq + 1).trim();
      }
    }
  }
  throw new Error('E2E requires DEMO_PASSWORD in the process environment or repo-root .env');
}

// Tests use the locally configured demo password without hard-coding it in source.
export const E2E_DEMO_PASSWORD = loadDemoPassword();

export async function signInWithDemoPassword(page: Page): Promise<void> {
  await page.locator('input[type="password"]').fill(E2E_DEMO_PASSWORD);
  await page.getByRole('button', { name: /Sign In|دخول/i }).click();
}
