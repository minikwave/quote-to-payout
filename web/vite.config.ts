import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** With these two a browser gives the encryption all its cores. The host that serves the build has to send them too. */
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  server: { headers },
  preview: { headers },
  plugins: [react()],
  // Relative paths, so the build can be served from any folder of any static host.
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4_000 },
  optimizeDeps: { exclude: ['@zama-fhe/sdk'] },
});
