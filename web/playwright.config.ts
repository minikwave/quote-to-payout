import { defineConfig } from '@playwright/test';

/** Needs scripts/local-chain.mjs running; `npm run e2e` in the root starts everything. */
export default defineConfig({
  testDir: './e2e',
  testIgnore: 'frontend.spec.ts',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4174/', viewport: { width: 1280, height: 900 }, trace: 'retain-on-failure' },
  webServer: { command: 'npx vite build --mode local-chain --outDir dist-local --emptyOutDir && npx vite preview --outDir dist-local --port 4174 --host 127.0.0.1 --bypass-lock', url: 'http://127.0.0.1:4174/', reuseExistingServer: false, timeout: 120_000 },
});
