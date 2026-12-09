import { defineConfig, devices } from '@playwright/test';

const remoteBaseUrl = process.env.E2E_BASE_URL?.trim();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: remoteBaseUrl ? 90_000 : 60_000,
  expect: {
    timeout: remoteBaseUrl ? 20_000 : 10_000,
  },
  reporter: [['list']],
  use: {
    baseURL: remoteBaseUrl || 'http://localhost:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(remoteBaseUrl
    ? {}
    : {
        webServer: [
          {
            command: 'pnpm.cmd --filter @elms/api start',
            url: 'http://127.0.0.1:4000/api/v1/health',
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
          {
            command: 'pnpm.cmd --filter @elms/web preview --port 5173 --host localhost',
            url: 'http://localhost:5173',
            reuseExistingServer: !process.env.CI,
            timeout: 60_000,
          },
        ],
      }),
});
