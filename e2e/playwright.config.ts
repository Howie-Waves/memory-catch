import { defineConfig } from '@playwright/test';
import { SERVER_PORT } from './env';

export default defineConfig({
  testDir: './tests',
  outputDir: `./test-results/${SERVER_PORT}`,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  globalSetup: './global-setup.ts',
  use: { trace: 'retain-on-failure' },
});
