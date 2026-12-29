import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData, encodeFunctionResult, parseAbi, zeroHash, type Abi, type Hex } from 'viem';
import { QUOTE_TO_PAYOUT } from '../src/chain/abi';

const PAYER = '0x1111111111111111111111111111111111111111';
const PAYEE = '0x2222222222222222222222222222222222222222';
const OTHER = '0x3333333333333333333333333333333333333333';
const AGENT = '0x4444444444444444444444444444444444444444';
const READER = '0x5555555555555555555555555555555555555555';
const TOKEN = '0x6666666666666666666666666666666666666666';
const UNDERLYING = '0x7777777777777777777777777777777777777777';
const CONTRACT = '0x4d8d98E87234d8d17518C94F4895A36B9444b12a';
const HANDLE = `0x${'a'.repeat(64)}` as Hex;
const txHash = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const abi = [...QUOTE_TO_PAYOUT, ...parseAbi([
  'function underlying() view returns (address)', 'function allowance(address,address) view returns (uint256)',
  'function balanceOf(address) view returns (uint256)', 'function confidentialBalanceOf(address) view returns (bytes32)',
  'function isOperator(address,address) view returns (bool)',
])] as Abi;
type Call = { functionName: string; args: readonly unknown[] | undefined };

async function fixture(page: Page, owner = PAYER) {
  const state = {
    count: 2, cancelled: new Set<number>(), agent: true, failReads: false,
    receipt: 'success' as 'success' | 'pending', declineAt: 0, attempts: 0,
    writes: [] as Array<Call & { hash: Hex }>, external: [] as string[], applied: new Set<Hex>(),
    /** Holds back every reading that starts after a transaction was confirmed. */
    hold: undefined as Promise<void> | undefined,
  };
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.continue();
    state.external.push(url.href);
    return route.abort();
  });
  await page.exposeFunction('__fixtureSend', ({ data }: { data: Hex }) => {
    state.attempts++;
    if (state.attempts === state.declineAt) return { declined: true };
    const call = decodeFunctionData({ abi, data });
    const hash = txHash(state.attempts);
    state.writes.push({ ...call, hash });
    return { hash };
  });
  await page.addInitScript(({ owner }) => {
    const provider = {
      async request({ method, params }: { method: string; params?: unknown[] }) {
        if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [owner];
        if (method === 'eth_chainId') return '0x61';
        if (method === 'wallet_switchEthereumChain') return null;
        if (method === 'eth_sendTransaction') {
          const result = await (window as unknown as { __fixtureSend(call: unknown): Promise<{ hash?: string; declined?: boolean }> }).__fixtureSend(params?.[0]);
          if (result.declined) throw Object.assign(new Error('User declined the fixture request'), { code: 4001 });
          return result.hash;
        }
        throw new Error(`Offline fixture forbids wallet method ${method}`);
      },
      on() {}, removeListener() {},
    };
    const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info: { uuid: 'offline-fixture', name: 'Offline fixture', icon: '', rdns: 'test.offline' }, provider } }));
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
  }, { owner });
  function result(functionName: string, value: unknown) { return encodeFunctionResult({ abi, functionName, result: value }); }
  function rpc(method: string, params: unknown[]) {
    if (method === 'eth_chainId') return '0x61';
    if (method === 'eth_blockNumber') return '0x64';
    if (method === 'eth_getBalance') return '0xde0b6b3a7640000';
    if (method === 'eth_getTransactionReceipt') {
      const hash = params[0] as Hex;
      if (state.receipt === 'pending') return null;
      const call = state.writes.find((t) => t.hash === hash);
      if (call && !state.applied.has(hash)) {
        state.applied.add(hash);
        if (call.functionName === 'removeAgent') state.agent = false;
        if (call.functionName === 'cancel') state.cancelled.add(Number(call.args?.[0]));
      }
      return { transactionHash: hash, transactionIndex: '0x0', blockHash: txHash(100), blockNumber: '0x64', from: owner, to: CONTRACT, cumulativeGasUsed: '0x5208', gasUsed: '0x5208', effectiveGasPrice: '0x1', contractAddress: null, logs: [], logsBloom: `0x${'0'.repeat(512)}`, status: '0x1', type: '0x0' };
    }
    if (method === 'eth_getTransactionByHash') return { hash: params[0], blockHash: null, blockNumber: null, transactionIndex: null, from: owner, to: CONTRACT, value: '0x0', input: '0x', gas: '0x5208', gasPrice: '0x1', nonce: '0x0', v: '0x0', r: zeroHash, s: zeroHash, type: '0x0' };
    if (method === 'eth_getBlockByNumber') return { number: '0x64', hash: txHash(100), parentHash: txHash(99), timestamp: '0x1', transactions: [], gasLimit: '0x1000000', gasUsed: '0x0', extraData: '0x', logsBloom: `0x${'0'.repeat(512)}`, miner: PAYER, mixHash: zeroHash, nonce: '0x0000000000000000', receiptsRoot: zeroHash, sha3Uncles: zeroHash, size: '0x0', stateRoot: zeroHash, transactionsRoot: zeroHash, difficulty: '0x0', totalDifficulty: '0x0', uncles: [] };
    if (method !== 'eth_call') throw new Error(`Unexpected read ${method}`);
    const call = decodeFunctionData({ abi, data: (params[0] as { data: Hex }).data });
    const id = Number(call.args?.[0]);
    const now = Math.floor(Date.now() / 1000);
    switch (call.functionName) {
      case 'runCount': return result(call.functionName, 4);
      case 'getRun': return result(call.functionName, { payer: PAYER, dueAt: now - 3600, openedAt: now - 7200, firstOrder: 1, orders: state.count, settled: id === 4, referenceHash: zeroHash });
      case 'latestAnswer': return result(call.functionName, id === 1 ? 0 : id);
      case 'getAnswer': return result(call.functionName, { runId: id, askedAt: now - 200, orders: state.count, published: id !== 3, paidInFull: id === 4, value: HANDLE });
      case 'getOrder': return result(call.functionName, { runId: 1, payee: id === 1 ? PAYEE : OTHER, accepted: false, cancelled: state.cancelled.has(id), payments: 0, quoted: HANDLE, paid: zeroHash, short: HANDLE, complete: HANDLE });
      case 'getViewers': return result(call.functionName, id === 1 ? [READER] : []);
      case 'getAgent': return result(call.functionName, [state.agent && String(call.args?.[1]).toLowerCase() === AGENT.toLowerCase() ? now + 86400 : 0, HANDLE]);
      case 'getTotal': return result(call.functionName, { sharedAt: 0, orders: 0, quoted: zeroHash, paid: zeroHash });
      case 'token': return result(call.functionName, TOKEN);
      case 'underlying': return result(call.functionName, UNDERLYING);
      case 'balanceOf': case 'allowance': return result(call.functionName, 1000000000n);
      case 'confidentialBalanceOf': return result(call.functionName, zeroHash);
      case 'isOperator': return result(call.functionName, true);
      case 'removeAgent': case 'cancel': case 'payShortfalls': return '0x';
      default: throw new Error(`Unexpected call ${call.functionName}`);
    }
  }
  await page.route('http://127.0.0.1:4186/rpc', async (route) => {
    const data = route.request().postDataJSON();
    if (state.applied.size && JSON.stringify(data).includes('"eth_call"')) await state.hold;
    const respond = (call: { id: number; method: string; params?: unknown[] }) => {
      if (state.failReads && call.method === 'eth_call') return { id: call.id, jsonrpc: '2.0', error: { code: -32602, message: 'Offline fixture temporarily unavailable' } };
      return { id: call.id, jsonrpc: '2.0', result: rpc(call.method, call.params ?? []) };
    };
    await route.fulfill({ json: Array.isArray(data) ? data.map(respond) : respond(data) });
  });
  return state;
}
async function connect(page: Page) { await page.getByRole('button', { name: 'Connect Offline fixture' }).click(); }

test('public list distinguishes every answer state', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('#/runs');
  await expect(page.getByRole('cell', { name: 'No (published)', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Asked, not published', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Not asked yet', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Yes', exact: true })).toBeVisible();
  expect(state.external).toEqual([]);
  expect(state.attempts).toBe(0);
});

test('cancel synchronizes both selections and existing readers cannot be added again', async ({ page }) => {
  const state = await fixture(page);
  await page.goto('#/run/1');
  await connect(page);
  await page.getByLabel('to this reader', { exact: true }).fill(READER);
  await page.locator('form', { hasText: 'Or pay one line' }).getByLabel('Amount', { exact: true }).fill('300');
  await expect(page.getByRole('button', { name: 'Add the reader', exact: true })).toBeDisabled();
  await expect(page.getByText('This account can already read this line.')).toBeVisible();
  await page.getByRole('button', { name: /^Cancel 0x222/ }).click();
  await expect(page.getByRole('status')).toContainText('The line is cancelled.');
  await expect(page.getByLabel('Or pay one line')).toHaveValue('2');
  await expect(page.getByLabel('One line', { exact: true })).toHaveCount(0);
  await expect(page.locator('form', { hasText: 'Or pay one line' }).getByLabel('Amount', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Your line, to this reader', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Add the reader', exact: true })).toBeDisabled();
  await page.getByLabel('Your line, to this reader', { exact: true }).fill(READER);
  await expect(page.getByRole('button', { name: 'Add the reader', exact: true })).toBeEnabled();
  expect(state.writes.map((w) => [w.functionName, w.args?.[0]])).toEqual([['cancel', 1n]]);
  expect(state.external).toEqual([]);
});

test('individual revoke displays its hash while pending and recovers on refresh without resending', async ({ page }, testInfo) => {
  const state = await fixture(page);
  state.receipt = 'pending';
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('#/run/1');
  await connect(page);
  await page.getByLabel('Agent’s address').fill(AGENT);
  await expect(page.getByRole('button', { name: 'Remove this agent' })).toBeEnabled();
  await page.getByLabel('Agent’s address').fill(OTHER);
  await expect(page.getByRole('button', { name: 'Remove this agent' })).toHaveCount(0);
  await page.getByLabel('Agent’s address').fill(AGENT);
  await page.getByRole('button', { name: 'Remove this agent' }).click();
  await expect(page.getByText('Remove an agent: pending', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: txHash(1), exact: true })).toHaveAttribute('href', `https://testnet.bscscan.com/tx/${txHash(1)}`);
  await page.screenshot({ path: testInfo.outputPath('pending-mobile.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Submitted transactions' })).toBeVisible();
  state.receipt = 'success';
  await page.getByRole('button', { name: 'Check transaction statuses' }).click();
  await expect(page.getByText('Remove an agent: confirmed', { exact: true })).toBeVisible();
  await page.getByLabel('Agent’s address').fill(AGENT);
  await expect(page.getByRole('button', { name: 'Remove this agent' })).toHaveCount(0);
  expect(state.writes.map((w) => [w.functionName, w.args?.[0]])).toEqual([['removeAgent', AGENT]]);
  expect(state.attempts).toBe(1);
  expect(state.external).toEqual([]);
});

test('failed automatic refresh retains the last reading and blocks writes until a fresh read', async ({ page }, testInfo) => {
  const state = await fixture(page);
  await page.clock.install(); // before the page starts its timers
  await page.goto('#/run/1');
  await connect(page);
  await expect(page.getByRole('button', { name: 'Pay what is short on both lines' })).toBeEnabled();
  const lastRead = await page.locator('.read-status time').first().getAttribute('datetime');
  state.failReads = true;
  await page.clock.fastForward(13_000);
  await expect(page.locator('.read-status[data-stale="true"]').first()).toContainText('Refresh failed:');
  await expect(page.locator('.sheet')).toBeVisible();
  await expect(page.locator('.read-status time').first()).toHaveAttribute('datetime', lastRead!);
  await expect(page.getByRole('button', { name: 'Pay what is short on both lines' })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('stale-reading.png'), fullPage: true });
  state.failReads = false;
  await page.getByRole('button', { name: 'Refresh now' }).first().click();
  await expect(page.getByRole('button', { name: 'Pay what is short on both lines' })).toBeEnabled();
  expect(state.writes).toEqual([]);
  expect(state.external).toEqual([]);
});

for (const [name, path, action] of [
  ['a run', '#/run/1', 'Pay what is short on both lines'],
  ['the test money page', '#/money', 'Get 10,000 test USDC'],
] as const) test(`${name} keeps itself fresh, and its buttons work meanwhile`, async ({ page }) => {
  const state = await fixture(page);
  await page.clock.install();
  await page.goto(path);
  await connect(page);
  const button = page.getByRole('button', { name: action, exact: true });
  await expect(button).toBeEnabled();
  await button.evaluate((b: HTMLButtonElement) => {
    const w = window as unknown as { __locked: number };
    w.__locked = 0;
    new MutationObserver(() => { if (b.disabled) w.__locked++; }).observe(b, { attributes: true });
  });
  // Nobody touches the page for more than a minute.
  for (let i = 0; i < 6; i++) {
    const before = await page.locator('.read-status time').getAttribute('datetime');
    await page.clock.fastForward(12_500);
    await expect(page.locator('.read-status time')).not.toHaveAttribute('datetime', before!);
  }
  await expect(page.locator('.read-status')).toHaveAttribute('data-stale', 'false');
  expect(await page.evaluate(() => (window as unknown as { __locked: number }).__locked)).toBe(0);
  expect(state.external).toEqual([]);
});

test('after a transaction the buttons wait for a reading that knows of it', async ({ page }) => {
  const state = await fixture(page);
  let release = () => {};
  state.hold = new Promise((r) => { release = r; });
  await page.goto('#/run/1');
  await connect(page);
  const pay = page.getByRole('button', { name: 'Pay what is short on both lines' });
  await pay.click();
  await expect(page.getByRole('status')).toContainText('Done.');
  await expect(pay).toBeDisabled();
  release();
  await expect(pay).toBeEnabled();
  expect(state.attempts).toBe(1);
  expect(state.external).toEqual([]);
});

test('a payee with only cancelled lines is not offered a new public answer request', async ({ page }) => {
  const state = await fixture(page, PAYEE);
  state.cancelled.add(1);
  await page.goto('#/run/1');
  await connect(page);
  await expect(page.getByText('Payee’s copy.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask and publish', exact: true })).toHaveCount(0);
  expect(state.attempts).toBe(0);
  expect(state.external).toEqual([]);
});

test('a later declined batch keeps the first confirmed step visible after refresh', async ({ page }, testInfo) => {
  const state = await fixture(page);
  state.count = 7;
  state.declineAt = 2;
  await page.goto('#/run/1');
  await connect(page);
  await page.getByRole('button', { name: 'Pay what is short on all 7 lines' }).click();
  await expect(page.getByRole('status')).toContainText('You declined in the wallet. Transactions sent before that: 1 went through.');
  await expect(page.getByText(/Partially completed action/)).toBeVisible();
  await expect(page.getByText('Pay shortfalls: confirmed', { exact: true })).toBeVisible();
  await expect(page.getByRole('status')).not.toContainText('Nothing was');
  await page.screenshot({ path: testInfo.outputPath('partial-batch.png'), fullPage: true });
  await page.reload();
  await expect(page.getByText(/Partially completed action/)).toBeVisible();
  expect(state.attempts).toBe(2);
  expect(state.writes.map((w) => [w.functionName, w.args?.[0]])).toEqual([['payShortfalls', [1n, 2n, 3n, 4n, 5n, 6n]]]);
  expect(state.external).toEqual([]);
});
