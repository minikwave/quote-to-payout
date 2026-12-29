/**
 * Films the page: six people, each in their own browser with their own account, from the first payment to the answer.
 *
 *   npm run film              on the twin on this computer
 *   npm run film -- --testnet on BNB Smart Chain testnet, after `npm run testnet`. Uses the account in .env
 *   npm run film -- --stills  only the pictures at the end of each caption, to look at before filming
 *   npm run film -- --close   only the last scene again, joined to the scenes that are in film/parts. Sends nothing
 *
 * Needs ffmpeg. The result is film/quote-to-payout.mp4 with its captions in film/captions.srt. Waiting is cut, nothing
 * else: every amount on the screen was encrypted, sent and opened by the account whose screen it is.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { concat, createPublicClient, createWalletClient, http, keccak256, nonceManager, parseAbi, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';
import { LOCAL_RPC_URL, people, root, start, startLocalChain } from './local-chain.mjs';

const { chromium } = createRequire(`${root}web/package.json`)('@playwright/test');
const TESTNET = process.argv.includes('--testnet');
const STILLS = process.argv.includes('--stills');
const CLOSE = process.argv.includes('--close');
const FPS = 30;
/** 1920 x 1080 in the end. The page is laid out a little smaller and drawn larger, so it can be read in a video. */
const VIEW = { width: 1600, height: 900 };
const SCALE = 1.2;
const OUT = `${root}film/`;
mkdirSync(`${OUT}parts`, { recursive: true });
mkdirSync(`${OUT}stills`, { recursive: true });

// ---- the network, the money and the accounts
if (TESTNET && existsSync(`${root}.env`)) process.loadEnvFile(`${root}.env`);
const chainHere = TESTNET ? undefined : await startLocalChain();
const url = TESTNET ? process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com' : LOCAL_RPC_URL;
const chain = { ...bscTestnet, rpcUrls: { default: { http: [url] } } };
const pub = createPublicClient({ chain, transport: http(url, { retryCount: 5 }), pollingInterval: TESTNET ? 1_000 : 50 });
const key = TESTNET ? process.env.DEPLOYER_KEY : toHex(people[0].getHdKey().privateKey);
const clientOf = (k) => createWalletClient({ account: privateKeyToAccount(k, { nonceManager }), chain, transport: http(url, { retryCount: 5 }) });
const bank = clientOf(key);
const other = (name) => clientOf(keccak256(concat([key, toHex(`quote to payout, film, ${name}, ${TESTNET ? Date.now() : 0}`)])));
const [studio, mara, ines, agent, auditor, landlord] = ['studio', 'mara', 'ines', 'agent', 'auditor', 'landlord'].map(other);
const usdc = (n) => BigInt(n) * 1_000_000n;
const mined = async (hash) => {
  const r = await pub.waitForTransactionReceipt({ hash, confirmations: TESTNET ? 2 : 1 });
  if (r.status !== 'success') throw new Error(`${hash} was refused`);
};
const contract = TESTNET ? JSON.parse(readFileSync(`${root}web/src/deployment.json`, 'utf8')).contract : await chainHere.make('QuoteToPayout', [chainHere.token]);
if (!contract) throw new Error('nothing is deployed on the testnet yet: npm run testnet');
const token = await pub.readContract({ address: contract, abi: parseAbi(['function token() view returns (address)']), functionName: 'token' });
const TOKEN = parseAbi(['function underlying() view returns (address)', 'function wrap(address to, uint256 amount) returns (bytes32)', 'function setOperator(address operator, uint48 until)']);
const MONEY = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)']);
const underlying = await pub.readContract({ address: token, abi: TOKEN, functionName: 'underlying' });
const makePrivate = async (n) => {
  await mined(await studio.writeContract({ address: underlying, abi: MONEY, functionName: 'approve', args: [token, usdc(n)] }));
  await mined(await studio.writeContract({ address: token, abi: TOKEN, functionName: 'wrap', args: [studio.account.address, usdc(n)] }));
};

// ---- a browser for each of them. The wallet asks nothing and signs like any other.
async function wallet(page, client) {
  await page.exposeFunction('__sign', async (method, params) => {
    if (/^eth_(requestA|a)ccounts$/.test(method)) return [client.account.address];
    if (method === 'eth_chainId') return toHex(97);
    if (method === 'eth_sendTransaction') return client.sendTransaction({ to: params[0].to, data: params[0].data, value: params[0].value ? BigInt(params[0].value) : 0n });
    if (method === 'eth_signTypedData_v4') return client.account.signTypedData(JSON.parse(params[1]));
    return pub.request({ method, params });
  });
  await page.addInitScript(() => {
    const provider = { request: ({ method, params }) => window.__sign(method, params ?? []), on() {}, removeListener() {} };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'film', name: 'your wallet', icon: '', rdns: 'film.wallet' }, provider }) }));
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
  });
}

/** The caption bar and a pointer, on top of the page and outside of it. */
const OVERLAY = `
  #film-bar { position: fixed; inset: auto 0 0 0; height: 112px; background: #1a3e9c; color: #fff; display: flex; align-items: center; gap: 34px; padding: 0 44px; z-index: 2147483000; font: 560 27px/1.3 'Archivo Variable', Arial, sans-serif; font-stretch: 100%; }
  #film-bar .who { flex: none; min-width: 236px; text-align: center; font-weight: 700; font-size: 23px; color: #000; padding: 9px 20px 10px; border-radius: 3px; }
  #film-bar .say { margin: 0; max-width: 1230px; text-wrap: pretty; }
  #film-pointer { position: fixed; left: 0; top: 0; width: 30px; height: 30px; z-index: 2147483001; pointer-events: none; filter: drop-shadow(0 1px 2px #0006); }
  #film-ring { position: fixed; left: -26px; top: -26px; width: 52px; height: 52px; border: 4px solid #1a3e9c; border-radius: 50%; z-index: 2147483001; pointer-events: none; opacity: 0; }
  #root { transform-origin: 0 0; padding-bottom: 150px; }
  html { scrollbar-width: none; overflow-x: hidden; }`;
const PLY = { public: '#ffd994', payer: '#ffffff', payee: '#fff2a0', agent: '#d3eecf', auditor: '#ffd3dd', verifier: '#dde4ea' };

const captions = [];
let clock = 0;
let film; // the encoder of the scene that is being filmed

// A name instead of a number in the address the page shows. Browsers trust *.localhost like the computer itself.
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP quote-to-payout.localhost 127.0.0.1:4193'] });
class Screen {
  static async of(client, path, who, connected = true) {
    const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE });
    const s = new Screen();
    s.page = await context.newPage();
    s.page.setDefaultTimeout(TESTNET ? 240_000 : 60_000);
    s.x = 860;
    s.y = 640;
    if (client) await wallet(s.page, client);
    await s.page.addInitScript(({ css }) => {
      addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = css;
        const box = document.createElement('div');
        box.innerHTML = '<div id="film-bar"><span class="who"></span><p class="say"></p></div><div id="film-ring"></div><svg id="film-pointer" viewBox="0 0 24 24"><path d="M3 2v18l5-4.6 3.1 7 3.2-1.4-3-6.9H18z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
        document.documentElement.append(style, box);
      });
    }, { css: OVERLAY });
    await s.page.goto(`${SITE}${path}`);
    if (client && connected) await s.page.getByRole('button', { name: 'Connect your wallet' }).click();
    await s.as(who);
    return s;
  }
  /** Whose screen this is. Also after a reload, which forgets the caption and the pointer. */
  async as([label, ply]) {
    await this.page.evaluate(({ label, color, x, y }) => {
      const who = document.querySelector('#film-bar .who');
      who.textContent = label;
      who.style.background = color;
      document.querySelector('#film-pointer').style.transform = `translate(${x - 3}px, ${y - 2}px)`;
    }, { label, color: PLY[ply], x: this.x, y: this.y });
  }
  /** One picture, shown for a number of frames. */
  async shoot(frames = 1) {
    if (frames < 1) return;
    clock += frames / FPS;
    if (STILLS) return;
    const jpeg = await this.page.screenshot({ type: 'jpeg', quality: 92, animations: 'allow', caret: 'initial' });
    for (let i = 0; i < frames; i++) if (!film.stdin.write(jpeg)) await new Promise((r) => film.stdin.once('drain', r));
  }
  async hold(seconds) {
    await this.shoot(Math.round(seconds * FPS));
  }
  /** Says something new. It stays until the next one, so `until` can wait for the time it takes to read it. */
  async say(text) {
    if (captions.length) captions.at(-1).to ??= clock;
    captions.push({ from: clock, text });
    this.since = clock;
    this.text = text;
    await this.page.evaluate((t) => (document.querySelector('#film-bar .say').textContent = t), text);
  }
  /** Holds the picture until the caption had its time: a reader takes about a second for sixteen letters. */
  async read(extra = 0) {
    const need = Math.max(2.2, this.text.length / 16 + 0.9) + extra - (clock - this.since);
    if (STILLS) {
      still += 1;
      await this.page.waitForTimeout(150);
      await this.page.screenshot({ type: 'jpeg', quality: 92, path: `${OUT}stills/${String(still).padStart(2, '0')}.jpg` });
    }
    await this.hold(Math.max(0.3, need));
  }
  async point(target, seconds = 0.65) {
    const box = await (typeof target === 'string' ? this.page.locator(target).first() : target).boundingBox();
    const to = { x: box.x + Math.min(box.width / 2, 150), y: box.y + box.height / 2 };
    const from = { x: this.x, y: this.y };
    const n = STILLS ? 1 : Math.round(seconds * FPS);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.x = from.x + (to.x - from.x) * e;
      this.y = from.y + (to.y - from.y) * e;
      await this.page.mouse.move(this.x, this.y);
      await this.page.evaluate(({ x, y }) => {
        document.querySelector('#film-pointer').style.transform = `translate(${x - 3}px, ${y - 2}px)`;
        document.querySelector('#film-ring').style.transform = `translate(${x}px, ${y}px)`;
      }, { x: this.x, y: this.y });
      await this.shoot();
    }
  }
  async click(target, seconds) {
    const at = typeof target === 'string' ? this.page.locator(target).first() : target;
    await at.scrollIntoViewIfNeeded();
    await this.point(at, seconds);
    const ring = (o) => this.page.evaluate((v) => (document.querySelector('#film-ring').style.opacity = v), o);
    await ring(1);
    await this.shoot(3);
    await ring(0);
    await this.page.mouse.click(this.x, this.y);
    await this.page.waitForTimeout(60);
    await this.shoot(3);
  }
  async type(target, text) {
    await this.click(target, 0.4);
    for (const c of text) {
      await this.page.keyboard.type(c);
      await this.shoot(3);
    }
  }
  /** Moves the camera: `target` in the middle of what is above the caption bar, `scale` times as large. */
  async look(target, scale, seconds = 0.8) {
    const p = this.page;
    const to = target
      ? await p.evaluate(({ box, scale, view }) => {
          const m = new DOMMatrix(getComputedStyle(document.querySelector('#root')).transform);
          const cx = (box.x + box.width / 2 - m.e) / m.a;
          const cy = (box.y + box.height / 2 - m.f) / m.a;
          const visible = view.height - 112;
          return { s: scale, x: Math.min(0, Math.max(view.width - view.width * scale, view.width / 2 - cx * scale)), y: Math.min(0, visible / 2 - cy * scale) };
        }, { box: await target.boundingBox(), scale, view: VIEW })
      : { s: 1, x: 0, y: 0 };
    const from = await p.evaluate(() => {
      const m = new DOMMatrix(getComputedStyle(document.querySelector('#root')).transform);
      return { s: m.a, x: m.e, y: m.f };
    });
    const n = STILLS ? 1 : Math.round(seconds * FPS);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const e = t * t * (3 - 2 * t);
      const v = (k) => from[k] + (to[k] - from[k]) * e;
      await p.evaluate(({ s, x, y }) => (document.querySelector('#root').style.transform = `translate(${x}px, ${y}px) scale(${s})`), { s: v('s'), x: v('x'), y: v('y') });
      await this.shoot();
    }
  }
  async scrollTo(target, seconds = 0.7, above = 40) {
    const [from, to] = [await this.page.evaluate(() => scrollY), Math.max(0, (await target.boundingBox()).y + (await this.page.evaluate(() => scrollY)) - above)];
    const n = STILLS ? 1 : Math.round(seconds * FPS);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      await this.page.evaluate((y) => window.scrollTo(0, y), from + (to - from) * t * t * (3 - 2 * t));
      await this.shoot();
    }
  }
  done(text) {
    return this.page.locator('.progress[data-kind="done"]').filter({ hasText: text }).waitFor();
  }
  row(who) {
    return this.page.locator('.sheet tbody tr').filter({ hasText: who });
  }
}

let still = 0;
const parts = [];
/** One scene, one file. All with the same settings, so they can be joined without encoding again. */
async function scene(name, play) {
  const part = `${OUT}parts/${String(parts.length + 1).padStart(2, '0')}-${name}.mp4`;
  parts.push(part);
  const from = clock;
  if (!STILLS) film = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-vf', 'scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS), `${part}.tmp.mp4`], { stdio: ['pipe', 'inherit', 'inherit'] });
  await play();
  if (!STILLS) {
    film.stdin.end();
    const code = await new Promise((r) => film.on('exit', r));
    if (code !== 0) throw new Error(`ffmpeg stopped with ${code} in ${name}`);
    renameSync(`${part}.tmp.mp4`, part);
  }
  console.log(`${name.padEnd(10)} ${(clock - from).toFixed(1)} s`);
}

// ---- the page, built for this network
writeFileSync(`${root}web/.env.film`, TESTNET ? `VITE_CONTRACT=${contract}\n` : `VITE_NETWORK=local\nVITE_CONTRACT=${contract}\n`);
spawnSync('npx', ['vite', 'build', '--mode', 'film', '--outDir', 'dist-film', '--emptyOutDir', '--logLevel', 'error'], { cwd: `${root}web`, stdio: 'inherit' });
const server = await start('npx', ['vite', 'preview', '--outDir', 'dist-film', '--port', '4193', '--host', '127.0.0.1'], '4193', { cwd: `${root}web` });
const SITE = 'http://quote-to-payout.localhost/';
const stop = () => {
  server.stop();
  chainHere?.stop();
};
process.on('SIGINT', () => (stop(), process.exit(130)));

try {
  await (CLOSE ? keepAllButTheLast() : shootEverything());
  await close();
  if (!STILLS) join();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  stop();
}
process.exit();

function join() {
  captions.at(-1).to ??= clock;
  const stamp = (t) => new Date(Math.round(t * 1000)).toISOString().slice(11, 23).replace('.', ',');
  writeFileSync(`${OUT}captions.srt`, captions.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n'));
  writeFileSync(`${OUT}parts/list.txt`, parts.map((p) => `file '${p}'`).join('\n'));
  const done = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${OUT}parts/list.txt`, '-c', 'copy', '-movflags', '+faststart', `${OUT}quote-to-payout.mp4`], { stdio: 'inherit' });
  if (done.status !== 0) throw new Error('the scenes could not be joined');
  rmSync(`${OUT}parts/list.txt`);
  console.log(`film/quote-to-payout.mp4, ${clock.toFixed(1)} s`);
}

/** Takes the scenes before the last one, and their captions, from the disk. */
function keepAllButTheLast() {
  const files = readdirSync(`${OUT}parts`).filter((f) => /^\d+-\w+\.mp4$/.test(f)).sort();
  if (!files.at(-1)?.endsWith('-close.mp4')) throw new Error('there is no finished film in film/parts');
  for (const file of files.slice(0, -1)) {
    parts.push(`${OUT}parts/${file}`);
    clock += Number(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', parts.at(-1)], { encoding: 'utf8' }).stdout) / FPS;
  }
  const seconds = (t) => Date.parse(`1970-01-01T${t.replace(',', '.')}Z`) / 1000;
  for (const block of readFileSync(`${OUT}captions.srt`, 'utf8').trim().split('\n\n')) {
    const [, times, ...text] = block.split('\n');
    const [from, to] = times.split(' --> ').map(seconds);
    if (from < clock - 0.01) captions.push({ from, to, text: text.join('\n') });
  }
}

async function shootEverything() {
  // Before the camera runs: fees for those who send something, and 1,300 private for the studio.
  const price = await pub.getGasPrice();
  for (const [who, gas] of [[studio, 14_000_000n], [ines, 1_500_000n], [agent, 3_000_000n]]) await mined(await bank.sendTransaction({ to: who.account.address, value: gas * price * 2n }));
  await mined(await studio.writeContract({ address: underlying, abi: MONEY, functionName: 'mint', args: [studio.account.address, usdc(10_000)] }));
  await makePrivate(1_300);
  await mined(await studio.writeContract({ address: token, abi: TOKEN, functionName: 'setOperator', args: [contract, Math.floor(Date.now() / 1000) + 30 * 86_400] }));

  const where = TESTNET ? 'on BNB Smart Chain testnet' : 'on a local copy of BNB Smart Chain testnet';
  const STUDIO = ['The studio’s screen', 'payer'];
  const INES = ['Ines’s screen', 'payee'];

  await scene('problem', async () => {
    const s = await Screen.of(null, '', ['What anyone sees', 'public']);
    const tab = (name) => s.page.getByRole('tab', { name });
    await s.say('A studio pays four freelancers in a confidential stablecoin. Four payments, four successes.');
    await s.hold(1.2);
    await s.point(s.row('Mara').locator('td').nth(0));
    await s.point(s.row('Jun').locator('td').nth(0), 0.9);
    await s.read();
    await s.say('This is all the chain will ever show. Did everybody get their money?');
    await s.read(0.4);
    await s.say('Two of them got nothing.');
    await s.click(tab('Studio, who pays'));
    await s.as(['The studio’s copy', 'payer']);
    await s.look(s.page.locator('.sheet table').first(), 1.32);
    await s.read(0.6);
    await s.say('The balance ran out halfway. A confidential transfer that is too big does not fail. It goes through and moves zero.');
    await s.read();
    await s.say('Quote to Payout keeps what was agreed and what arrived, both encrypted. Ines opens her own line, and nobody else’s.');
    await s.look(null, 1, 0.6);
    await s.click(tab('Ines, who is paid'));
    await s.as(['Ines’s copy', 'payee']);
    await s.look(s.page.locator('.sheet table').first(), 1.32);
    await s.read();
    await s.page.context().close();
  });

  await scene('contract', async () => {
    const source = readFileSync(`${root}contracts/QuoteToPayout.sol`, 'utf8');
    const move = source.slice(source.indexOf('function _move('));
    const lines = ['moved = ', 'o.paid = ', 'o.complete = ', 'o.short = '].map((l) => move.split('\n').find((x) => x.trim().startsWith(l)).trim());
    const s = await Screen.of(null, '', ['The contract', 'verifier']);
    await s.page.evaluate((code) => {
      document.querySelector('#film-pointer').style.display = 'none';
      const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      document.querySelector('#root').innerHTML = `<main style="padding: 118px 96px 0; max-width: none"><h1 style="font-size: 52px; max-width: 22em">What counts is the amount the token moved</h1><p class="lead" style="font-size: 25px; max-width: 46em">Every payment ends in these four lines of QuoteToPayout.sol. Every amount in them is a ciphertext.</p><ol style="list-style: none; margin-top: 54px; font: 500 27px/1.3 'DejaVu Sans Mono', monospace; letter-spacing: -0.02em">${code.map((c) => `<li style="padding: 21px 0; border-top: 1.5px solid #1a3e9c59">${esc(c)}</li>`).join('')}</ol></main>`;
      document.querySelectorAll('ol li')[0].style.fontWeight = '700';
    }, lines);
    await s.say('The contract does not believe the sender. It records what the token says it moved, and subtracts one encrypted number from another.');
    await s.read(0.6);
    await s.page.context().close();
  });

  let run;
  const payer = await Screen.of(studio, '#/new', STUDIO);
  await scene('quote', async () => {
    const s = payer;
    const line = (n) => s.page.getByRole('group', { name: `Line ${n}` });
    await s.page.getByLabel('What this pays for').scrollIntoViewIfNeeded();
    await s.page.evaluate(() => window.scrollTo(0, 0));
    await s.say(`Now live, ${where}. The studio has 1,300 in its private balance.`);
    for (const [n, who, name] of [[1, mara, 'Mara'], [2, ines, 'Ines']]) {
      await line(n).getByLabel('Address').fill(who.account.address);
      await line(n).getByLabel('Name').fill(name);
    }
    await s.read(-1);
    await s.say('It owes Mara 1,200 and Ines 860. The amounts are encrypted in this browser, before anything is sent.');
    await s.type(line(1).getByLabel('Amount'), '1,200');
    await s.type(line(2).getByLabel('Amount'), '860');
    await s.page.getByLabel('What this pays for').fill('Invoices of January');
    const go = s.page.getByRole('button', { name: 'Encrypt and open the run' });
    await s.click(go);
    await s.hold(0.7);
    await s.page.waitForURL(/#\/run\/\d+$/);
    run = new URL(s.page.url()).hash;
    await s.row('Mara').waitFor();
    await s.page.waitForTimeout(300);
    await s.hold(0.9);
    await s.click(s.page.getByRole('button', { name: 'Open what I can read' }));
    await s.row('Mara').getByText('1,200.00').first().waitFor();
    await s.page.waitForTimeout(200);
    await s.read(0.8);
  });

  const hers = await Screen.of(ines, run, INES);
  await scene('accept', async () => {
    const s = hers;
    await s.row(', you').waitFor();
    await s.say('Ines opens her quote with a signature from her own wallet, and accepts it. Mara’s line stays closed to her.');
    await s.hold(1);
    await s.click(s.page.getByRole('button', { name: 'Open what I can read' }));
    await s.row(', you').getByText('860.00').first().waitFor();
    await s.hold(0.8);
    await s.click(s.page.getByRole('button', { name: 'Accept this quote' }));
    await s.done('You accepted the quote.');
    await s.page.waitForTimeout(300);
    await s.read(0.4);
  });

  await scene('pay', async () => {
    const s = payer;
    await s.page.reload();
    await s.as(STUDIO);
    await s.row('Mara').waitFor();
    const again = s.page.getByRole('button', { name: 'Open what I can read' });
    if (await again.isVisible().catch(() => false)) await again.click();
    await s.row('Mara').getByText('1,200.00').first().waitFor();
    const form = s.page.locator('form', { hasText: 'Or pay one line' });
    await s.say('The studio pays both, line by line.');
    await s.scrollTo(form, 0.6, 330);
    for (const [name, sum] of [['Mara', '1200'], ['Ines', '860']]) {
      await s.page.getByLabel('Or pay one line').selectOption({ label: name });
      await s.type(form.getByLabel('Amount'), sum);
      await s.click(s.page.getByRole('button', { name: 'Pay this amount' }), 0.4);
      await s.hold(0.4);
      await s.done('The payment went through.');
      await s.page.waitForTimeout(200);
      await s.hold(0.4);
      await form.getByLabel('Amount').fill('');
    }
    // Exactly that: 860.00 has it at its end, and on the testnet the arrived amount takes a while to open.
    await s.row('Ines').getByText('0.00', { exact: true }).waitFor();
    await s.row('Ines').getByText('no', { exact: true }).waitFor();
    await s.page.waitForTimeout(300);
    await s.say('Both transactions succeed. But only 100 was left for Ines, so what arrived is an encrypted zero, and her line says so.');
    await s.scrollTo(s.page.locator('.sheet'), 0.7, 120);
    await s.point(s.row('Ines').locator('td').nth(0), 0.5);
    await s.read(0.4);
  });

  await scene('no', async () => {
    const s = payer;
    await s.say('One word can become public, when somebody asks: was every line paid in full? The key network signs the answer.');
    await s.scrollTo(s.page.locator('.sheet'), 0.4, 20);
    await s.click(s.page.getByRole('button', { name: 'Ask and publish' }));
    await s.hold(0.5);
    await s.done('Published');
    await s.page.locator('.stub .word', { hasText: 'No' }).waitFor();
    await s.page.waitForTimeout(200);
    await s.read(0.6);
  });

  await makePrivate(2_000);
  await scene('budget', async () => {
    const s = payer;
    const box = s.page.locator('form', { hasText: 'Give this budget' });
    await s.say('Now an agent may fix it. The studio adds money, and gives the agent an encrypted budget of 1,000.');
    await s.scrollTo(box, 0.7, 330);
    await s.page.getByLabel('Agent’s address').fill(agent.account.address);
    await s.type(box.getByLabel('Budget'), '1,000');
    await s.click(s.page.getByRole('button', { name: 'Give this budget' }));
    await s.hold(0.4);
    await s.done('The agent can pay now.');
    await s.page.waitForTimeout(200);
    await s.read();
  });

  const bot = await Screen.of(agent, run, ['The agent’s screen', 'agent']);
  await scene('agent', async () => {
    const s = bot;
    const pay = s.page.getByRole('button', { name: 'Pay what is short on both lines' });
    await pay.waitFor();
    await s.say('This is everything the agent sees. It pays whatever is short, and cannot read one amount, not even its own budget.');
    await s.hold(1.4);
    await s.point(s.row('line 2').locator('td').nth(2), 0.6);
    await s.hold(0.8);
    await s.scrollTo(s.page.locator('.sheet'), 0.6, 20);
    await s.click(pay);
    await s.hold(0.5);
    await s.done('Done.');
    await s.page.waitForTimeout(200);
    await s.read(0.4);
    await s.page.context().close();
  });

  await scene('arrived', async () => {
    const s = hers;
    await s.page.reload();
    await s.as(INES);
    await s.row(', you').waitFor();
    const again = s.page.getByRole('button', { name: 'Open what I can read' });
    if (await again.isVisible().catch(() => false)) await again.click();
    await s.row(', you').getByText('yes').waitFor();
    await s.page.waitForTimeout(200);
    await s.say('The 860 is there. Ines did not have to ask anybody.');
    await s.look(s.page.locator('.sheet table').first(), 1.25, 0.6);
    await s.read(0.3);
    await s.look(null, 1, 0.5);
  });

  let proof;
  await scene('proof', async () => {
    const s = hers;
    const form = s.page.locator('form', { hasText: 'Prove it' });
    await s.say('For her landlord, Ines proves one thing: she was paid at least 800.');
    await s.scrollTo(form, 0.7, 300);
    await form.getByLabel('To this account').fill(landlord.account.address);
    await s.type(form.getByLabel('At least'), '800');
    await s.click(s.page.getByRole('button', { name: 'Prove it' }));
    await s.done('The proof is ready.');
    proof = new URL(await s.page.getByText('Send them this page').getByRole('link').getAttribute('href'), s.page.url()).hash;
    await s.read(0.2);
  });
  await scene('landlord', async () => {
    const s = await Screen.of(landlord, proof, ['Her landlord’s screen', 'verifier']);
    await s.page.getByRole('button', { name: 'Open the answer' }).waitFor();
    await s.say('He gets a yes, and sees who paid. The amount stays closed.');
    await s.hold(0.7);
    await s.click(s.page.getByRole('button', { name: 'Open the answer' }));
    await s.page.locator('.stub .word', { hasText: 'Yes' }).waitFor();
    await s.page.waitForTimeout(200);
    await s.read(0.8);
    await s.page.context().close();
  });

  // The studio opens its copy again before the camera runs.
  await payer.page.reload();
  await payer.row('Mara').waitFor();
  await payer.page.getByRole('button', { name: 'Open what I can read' }).click();
  await payer.row('Ines').getByText('yes').waitFor();
  await scene('yes', async () => {
    const s = payer;
    await s.as(STUDIO);
    await s.say('The studio asks again. This time the public answer is yes.');
    await s.scrollTo(s.page.locator('.sheet'), 0.5, 20);
    await s.click(s.page.getByRole('button', { name: 'Ask and publish' }));
    await s.hold(0.4);
    await s.done('Published: every line was paid in full.');
    await s.page.locator('.stub .word', { hasText: 'Yes' }).waitFor();
    await s.page.waitForTimeout(200);
    await s.read(0.3);
    const all = await Screen.of(mara, run, ['What anyone sees', 'public'], false); // somebody who has not connected
    await all.page.locator('.stub .word', { hasText: 'Yes' }).waitFor();
    await all.say('Everybody can check that, and no amount was ever shown.');
    await all.scrollTo(all.page.locator('.sheet'), 0.6, 60);
    await all.read(0.6);
    await all.page.context().close();
    await s.page.getByLabel('Totals only, to an auditor').fill(auditor.account.address);
    await s.page.getByRole('button', { name: 'Share the totals' }).click();
    await s.done('The auditor can open');
  });
  await scene('auditor', async () => {
    const s = await Screen.of(auditor, run, ['The auditor’s screen', 'auditor']);
    const open = s.page.getByRole('button', { name: 'Open what I can read' });
    await open.waitFor();
    await s.say('An auditor gets two totals, and no single line.');
    await s.click(open);
    await s.page.locator('.sheet tfoot').getByText('2,060.00').first().waitFor();
    await s.page.waitForTimeout(200);
    await s.read(0.6);
    await s.page.context().close();
  });
}

/** The last scene. It names what does not move: the repository, which links the page, and the contract. */
async function close() {
  await scene('close', async () => {
    const s = await Screen.of(null, '', ['Everybody', 'public']);
    await s.page.evaluate(() => (document.querySelector('#film-pointer').style.display = 'none'));
    await s.page.evaluate(() => window.scrollTo(0, 0));
    const table = s.page.locator('.who-table');
    await s.page.evaluate((y) => window.scrollTo(0, y), (await table.boundingBox()).y - 90);
    await s.page.waitForTimeout(200);
    await s.say('The contract holds no money, has no owner and takes no fee. It works with any ERC-7984 token.');
    await s.read(0.4);
    await s.page.evaluate(({ testnet, contract }) => {
      window.scrollTo(0, 0);
      document.querySelector('#root').innerHTML = `<main style="padding: 156px 96px 0; max-width: none"><h1 style="font-size: 96px; line-height: 1; max-width: none">The payment went through.<br>Did the money?</h1><p class="lead" style="font-size: 30px; max-width: none; margin-top: 60px"><b>Quote to Payout</b>, built on Zama’s FHEVM for BNB Smart Chain</p><p class="lead" style="font-size: 26px; max-width: none; margin-top: 14px">Page and code: github.com/minikwave/quote-to-payout</p>${testnet ? `<p class="lead" style="font-size: 26px; max-width: none; margin-top: 6px">Contract: ${contract}</p>` : ''}</main>`;
      document.querySelector('#film-bar .who').textContent = testnet ? 'On the testnet' : 'On a local copy';
      document.querySelector('#film-bar .who').style.background = '#dde4ea';
    }, { testnet: TESTNET, contract });
    await s.say(TESTNET ? 'After the example at the start, everything was filmed on BNB Smart Chain testnet. Only waiting times are cut.' : 'Filmed on a local copy of BNB Smart Chain testnet, with the same contract and page. Waiting times are cut.');
    await s.read(1.2);
    await s.page.context().close();
  });
}
