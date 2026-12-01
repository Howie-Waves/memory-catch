import { defineConfig } from '@playwright/test';

/**
 * Real-world run: real web pages, the real extension and YOUR configured model, on a throw-away library.
 * Costs real tokens (well under ¥1–2 per run with a typical Chinese model). Never runs in `pnpm test:e2e`.
 *   pnpm test:real
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  timeout: 15 * 60_000,
  expect: { timeout: 60_000 },
  workers: 1,
  reporter: [['list']],
  globalSetup: './setup.ts',
});
