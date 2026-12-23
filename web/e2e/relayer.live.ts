/**
 * What this page needs from the real testnet, in a real browser, as far as it goes without an account.
 *
 *   npx playwright test --config e2e/live.config.ts
 *
 * It needs the internet, so it is not part of `npm run e2e`. Nothing is signed and nothing is sent.
 */
import { expect, test, type Page } from '@playwright/test';
import { createPublicClient, http, parseAbiItem, type Hex } from 'viem';
import { bscTestnet } from 'viem/chains';

type Module = typeof import('../src/chain/fhe');
async function start(page: Page) {
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('requestfailed', (r) => console.log('failed', r.url().slice(0, 120), r.failure()?.errorText));
  const hosts = new Set<string>();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.goto('/');
  return hosts;
}

test('this browser can encrypt for the testnet', async ({ page }) => {
  const hosts = await start(page);
  const out = await page.evaluate(async () => {
    const { fheFor } = (await import('/src/chain/fhe.ts' as string)) as Module;
    const t = performance.now();
    const fhe = await fheFor(undefined);
    const { handles } = await fhe.encrypt('0x70997970C51812dc3A010C7d01b50e0d17dc79C8', [1_200_000_000n, 860_000_000n]);
    return { handles, seconds: Math.round((performance.now() - t) / 100) / 10 };
  });
  console.log(JSON.stringify({ ...out, hosts: [...hosts] }));
  expect(out.handles).toHaveLength(2);
  // Byte 30 names the type (5, a 64-bit number); bytes 22 to 29 the chain.
  for (const h of out.handles) expect(h.slice(-4, -2)).toBe('05');
});

test('this browser gets a public answer with a proof the testnet accepts', async ({ page }) => {
  // Any yes or no that some contract made public lately. Ours is not needed for this.
  const chain = createPublicClient({ chain: bscTestnet, transport: http('https://bsc-testnet-rpc.publicnode.com') });
  const event = parseAbiItem('event AllowedForDecryption(address indexed caller, bytes32[] handlesList)');
  let handle: Hex | undefined;
  for (let to = await chain.getBlockNumber(), i = 0; !handle && i < 40; i++, to -= 5_000n) {
    const logs = await chain.getLogs({ address: '0x9Adac873Ae2f737AF011f0778305Cff0B220ac36', event, fromBlock: to - 4_999n, toBlock: to });
    handle = logs.flatMap((l) => l.args.handlesList ?? []).find((h) => h.slice(-4, -2) === '00');
  }
  test.skip(!handle, 'nobody made a yes or no public lately');
  const hosts = await start(page);
  const out = await page.evaluate(async (h) => {
    const { fheFor } = (await import('/src/chain/fhe.ts' as string)) as Module;
    const t = performance.now();
    const { value, proof } = await (await fheFor(undefined)).openPublic(h);
    return { value, proof, seconds: Math.round((performance.now() - t) / 100) / 10 };
  }, handle!);
  console.log(JSON.stringify({ value: out.value, seconds: out.seconds, hosts: [...hosts] }));
  expect(typeof out.value).toBe('boolean');
  const check = {
    address: '0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB',
    abi: [{ type: 'function', name: 'verifyDecryptionEIP712KMSSignatures', stateMutability: 'nonpayable', inputs: [{ name: 'handles', type: 'bytes32[]' }, { name: 'result', type: 'bytes' }, { name: 'proof', type: 'bytes' }], outputs: [{ type: 'bool' }] }],
    functionName: 'verifyDecryptionEIP712KMSSignatures',
  } as const;
  const word = (v: boolean) => `0x${(v ? '1' : '0').padStart(64, '0')}` as const;
  expect((await chain.simulateContract({ ...check, args: [[handle!], word(out.value), out.proof] })).result).toBe(true);
  await expect(chain.simulateContract({ ...check, args: [[handle!], word(!out.value), out.proof] })).rejects.toThrow();
});
