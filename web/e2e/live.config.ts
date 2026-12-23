import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const proxy = process.env.HTTPS_PROXY;
export default defineConfig({
  testDir: '.',
  testMatch: '*.live.ts',
  timeout: 240_000,
  use: { baseURL: 'http://127.0.0.1:4175/', ...(proxy ? { launchOptions: { proxy: { server: proxy, bypass: '127.0.0.1' } }, ignoreHTTPSErrors: true } : {}) },
  webServer: { cwd: fileURLToPath(new URL('..', import.meta.url)), command: 'npx vite --port 4175 --host 127.0.0.1', url: 'http://127.0.0.1:4175/', env: { VITE_CONTRACT: '0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0' }, timeout: 60_000 },
});
