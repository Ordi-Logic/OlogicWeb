import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: false,
  workers: 4,
  timeout: 45000,
  reporter: 'list',
  use: { locale: 'fr-CA', ...devices['Desktop Chrome'], viewport: { width: 1500, height: 900 }, screenshot: 'only-on-failure', actionTimeout: 8000 },
});
