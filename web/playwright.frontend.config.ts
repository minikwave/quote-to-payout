import { defineConfig } from '@playwright/test';

/** Offline frontend fixtures: no chain, key, relayer, signing or real transaction is used. */
export default defineConfig({
  testDir: './e2e',
  testMatch: 'frontend.spec.ts',
  timeout: 45_000,
  expect: { timeout: 12_000 },
  workers: 1,
  outputDir: './test-results/frontend',
  use: {
    baseURL: 'http://127.0.0.1:4186/', viewport: { width: 1280, height: 900 }, trace: 'retain-on-failure',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {},
  },
  webServer: {
    command: 'VITE_RPC_URL=http://127.0.0.1:4186/rpc npx vite --port 4186 --host 127.0.0.1 --strictPort',
    url: 'http://127.0.0.1:4186/', reuseExistingServer: false, timeout: 60_000,
  },
});
