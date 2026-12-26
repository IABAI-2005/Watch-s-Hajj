import { defineConfig } from '@playwright/test';

// Use a dedicated port so E2E never reuses (or collides with) a developer
// server on :3000 that may point at a different database or a stale build.
const e2ePort = process.env.E2E_PORT || '3100';
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${e2ePort}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  retries: 0,
  // E2E scenarios mutate the shared demo SQLite database; keep them isolated.
  workers: 1,
  use: {
    baseURL,
    trace: 'on-first-retry',
    // On Windows headless Chromium defaults to SwiftShader Vulkan for WebGL;
    // the dashboard map routinely crashes that GPU process during long flows,
    // which freezes unrelated UI actions. Prefer native ANGLE/D3D11 when present.
    ...(process.platform === 'win32'
      ? { launchOptions: { args: ['--use-gl=angle', '--use-angle=d3d11'] } }
      : {})
  },
  webServer: {
    command: 'node backend/dist/index.js',
    cwd: '..',
    env: {
      DB_PATH: 'data/demo/spw-demo.sqlite',
      MAP_DATA_DIR: 'data/map',
      PUBLIC_BASE_URL: '',
      PORT: e2ePort
    },
    url: `${baseURL}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 30000
  }
});
