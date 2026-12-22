import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: process.env.CUSTOMS_OS_TEST_URL || 'http://127.0.0.1:4173',
    storageState: process.env.CUSTOMS_OS_PLAYWRIGHT_STORAGE_STATE || undefined,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'webkit',
      use: { ...devices['iPhone 13'], browserName: 'webkit' },
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], browserName: 'chromium' },
    },
  ],
});
