import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** With these two a browser gives the encryption all its cores. The host that serves the build has to send them too. */
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

/** What a link to the page looks like when somebody shares it. Those pictures need a full address: SITE_URL=https://… npm run build */
const site = process.env.SITE_URL?.replace(/\/?$/, '/');
const preview = {
  'og:type': 'website',
  'og:title': 'Quote to Payout',
  'og:description': 'The payment went through. Did the money? An encrypted record of what was agreed and what arrived, on BNB Smart Chain testnet.',
  'og:url': site,
  'og:image': `${site}cover.png`,
  'og:image:width': '1200',
  'og:image:height': '630',
  'twitter:card': 'summary_large_image',
};

export default defineConfig({
  server: { headers },
  preview: { headers },
  plugins: [
    react(),
    {
      name: 'link-preview',
      transformIndexHtml: () => (site ? Object.entries(preview).map(([k, content]) => ({ tag: 'meta', attrs: { [k.startsWith('og:') ? 'property' : 'name']: k, content: content! }, injectTo: 'head' as const })) : []),
    },
  ],
  // Relative paths, so the build can be served from any folder of any static host.
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4_000 },
  optimizeDeps: { exclude: ['@zama-fhe/sdk'] },
});
