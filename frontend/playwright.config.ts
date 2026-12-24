import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  retries: 0,
  // E2E scenarios mutate the shared demo SQLite database; keep them isolated.
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:3000',
    trace: 'on-first-retry'
  },
  webServer: {
    command: 'node backend/dist/index.js',
    cwd: '..',
    env: {
      DB_PATH: 'data/demo/spw-demo.sqlite',
      MAP_DATA_DIR: 'data/map'
    },
    url: 'http://127.0.0.1:3000/api/v1/health',
    reuseExistingServer: !process.env.CI,
    timeout: 30000
  }
});
