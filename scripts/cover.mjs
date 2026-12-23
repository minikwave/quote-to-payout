/**
 * Draws the picture that links to the page show, from the page itself: node scripts/cover.mjs
 * Build the page first. The result is web/public/cover.png.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { root, start } from './local-chain.mjs';

const { chromium } = createRequire(`${root}web/package.json`)('@playwright/test');
const server = await start('npx', ['vite', 'preview', '--port', '4191', '--host', '127.0.0.1'], '4191', { cwd: `${root}web` });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto('http://127.0.0.1:4191/');
  await page.getByRole('tab', { name: 'Ines, who is paid' }).click();
  await page.evaluate(() => {
    const pack = document.querySelector('.pack').cloneNode(true);
    pack.querySelector('.tabs-label').remove();
    pack.querySelector('.source').remove();
    const head = document.createElement('div');
    head.innerHTML = '<p>Quote to Payout</p><h1>The payment<br>went through.<br>Did the money?</h1><p>An encrypted record of what was agreed and what arrived, on BNB Smart Chain.</p>';
    const main = document.createElement('main');
    main.append(head, pack);
    document.body.replaceChildren(main);
    const css = document.createElement('style');
    css.textContent = `
      body { overflow: hidden; }
      main { position: relative; width: 1200px; height: 630px; max-width: none; margin: 0; padding: 0; }
      main > div:first-child { position: absolute; left: 56px; top: 56px; width: 460px; height: 518px; display: flex; flex-direction: column; }
      main > div:first-child p:first-child { font-weight: 700; font-stretch: 112%; font-size: 24px; margin: 0; }
      main > div:first-child h1 { font-size: 57px; line-height: 1.02; margin: auto 0 22px; }
      main > div:first-child p:last-child { font-size: 23px; line-height: 1.35; margin: 0; max-width: 410px; }
      .pack { position: absolute; left: 548px; top: 54px; width: 780px; margin: 0; transform: scale(0.93); transform-origin: 0 0; }
    `;
    document.head.append(css);
  });
  await page.waitForTimeout(400);
  mkdirSync(`${root}web/public`, { recursive: true });
  await page.screenshot({ path: `${root}web/public/cover.png` });
} finally {
  await browser.close();
  server.stop();
}
