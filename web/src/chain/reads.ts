import { createPublicClient, http, parseAbi, zeroAddress, zeroHash, type Address, type Hex } from 'viem';
import { QUOTE_TO_PAYOUT } from './abi';
import { CHAIN, CONTRACT, RPC_URL } from './config';
import { readRunListPage, type RunCursor } from './run-list';

export const publicClient = createPublicClient({ chain: CHAIN, transport: http(RPC_URL, { batch: { batchSize: 40 }, retryCount: 4 }) });

export const TOKEN_ABI = parseAbi([
  'function underlying() view returns (address)',
  'function symbol() view returns (string)',
  'function confidentialBalanceOf(address account) view returns (bytes32)',
  'function isOperator(address holder, address spender) view returns (bool)',
  'function setOperator(address operator, uint48 until)',
  'function wrap(address to, uint256 amount) returns (bytes32)',
]);
export const MONEY_ABI = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
]);

export type Order = {
  id: bigint;
  payee: Address;
  accepted: boolean;
  cancelled: boolean;
  payments: number;
  quoted: Hex;
  paid: Hex;
  viewers: readonly Address[];
};
export type Answer = { id: bigint; runId: bigint; askedAt: number; orders: number; published: boolean; paidInFull: boolean; handle: Hex };
export type Run = {
  id: bigint;
  payer: Address;
  dueAt: number;
  openedAt: number;
  settled: boolean;
  referenceHash: Hex;
  orders: Order[];
  answer: Answer | null;
};

const at = () => {
  if (!CONTRACT) throw new Error('The contract is not on this network yet.');
  return { address: CONTRACT, abi: QUOTE_TO_PAYOUT } as const;
};

export async function readRun(id: bigint): Promise<Run> {
  const c = at();
  const [r, latest] = await Promise.all([
    publicClient.readContract({ ...c, functionName: 'getRun', args: [id] }),
    publicClient.readContract({ ...c, functionName: 'latestAnswer', args: [id] }),
  ]);
  const ids = Array.from({ length: r.orders }, (_, i) => BigInt(r.firstOrder + i));
  const [orders, answer] = await Promise.all([
    Promise.all(
      ids.map(async (orderId): Promise<Order> => {
        const [o, viewers] = await Promise.all([
          publicClient.readContract({ ...c, functionName: 'getOrder', args: [orderId] }),
          publicClient.readContract({ ...c, functionName: 'getViewers', args: [orderId] }),
        ]);
        return { id: orderId, payee: o.payee, accepted: o.accepted, cancelled: o.cancelled, payments: o.payments, quoted: o.quoted, paid: o.paid, viewers };
      }),
    ),
    latest === 0 ? null : readAnswer(BigInt(latest)),
  ]);
  return { id, payer: r.payer, dueAt: r.dueAt, openedAt: r.openedAt, settled: r.settled, referenceHash: r.referenceHash, orders, answer };
}

export async function readAnswer(id: bigint): Promise<Answer> {
  const a = await publicClient.readContract({ ...at(), functionName: 'getAnswer', args: [id] });
  return { id, runId: BigInt(a.runId), askedAt: a.askedAt, orders: a.orders, published: a.published, paidInFull: a.paidInFull, handle: a.value };
}

/** What an account was given on a run besides its own lines. */
export async function readExtras(run: Run, account: Address) {
  const c = at();
  const [agent, total] = await Promise.all([
    publicClient.readContract({ ...c, functionName: 'getAgent', args: [run.payer, account] }),
    publicClient.readContract({ ...c, functionName: 'getTotal', args: [run.id, account] }),
  ]);
  return { agentUntil: agent[0], total: total.sharedAt === 0 ? null : { sharedAt: total.sharedAt, orders: total.orders, quoted: total.quoted, paid: total.paid } };
}

export async function readAgent(payer: Address, agent: Address) {
  const [until, budget] = await publicClient.readContract({ ...at(), functionName: 'getAgent', args: [payer, agent] });
  return { until, budget };
}

/** `paidBy`: who opened the runs of the proven lines. Without it the answer means little. */
export type Proof = { id: bigint; payee: Address; verifier: Address; threshold: bigint; provedAt: number; handle: Hex; lines: number; paidBy: Array<{ payer: Address; run: bigint; lines: number }> };
export async function readProof(id: bigint): Promise<Proof | null> {
  const c = at();
  const p = await publicClient.readContract({ ...c, functionName: 'getProof', args: [id] });
  if (p.payee === zeroAddress) return null;
  const orders = await Promise.all(p.orderIds.map((orderId) => publicClient.readContract({ ...c, functionName: 'getOrder', args: [BigInt(orderId)] })));
  const runs = [...new Set(orders.map((o) => BigInt(o.runId)))];
  const paidBy = await Promise.all(runs.map(async (run) => ({ run, payer: (await publicClient.readContract({ ...c, functionName: 'getRun', args: [run] })).payer, lines: orders.filter((o) => BigInt(o.runId) === run).length })));
  return { id, payee: p.payee, verifier: p.verifier, threshold: p.threshold, provedAt: p.provedAt, handle: p.value, lines: orders.length, paidBy };
}

/** The newest runs on the contract, newest first. Who pays, how many lines and when are public. */
export async function readLatestRuns(n: number) {
  const c = at();
  const count = await publicClient.readContract({ ...c, functionName: 'runCount' });
  const ids = Array.from({ length: Math.min(n, count) }, (_, i) => BigInt(count - i));
  return Promise.all(ids.map(async (id) => {
    const [run, latest] = await Promise.all([
      publicClient.readContract({ ...c, functionName: 'getRun', args: [id] }),
      publicClient.readContract({ ...c, functionName: 'latestAnswer', args: [id] }),
    ]);
    return { id, ...run, answer: latest === 0 ? null : await readAnswer(BigInt(latest)) };
  }));
}

/** Public list pages use one verified block. Full run/amount reads remain separate. */
export async function readRunPage(cursor?: RunCursor) {
  const c = at();
  return readRunListPage({
    chainId: CHAIN.id,
    contract: c.address,
    latestBlock: () => publicClient.getBlock({ blockTag: 'latest' }),
    blockAt: (blockNumber) => publicClient.getBlock({ blockNumber }),
    countAt: async (blockNumber) => BigInt(await publicClient.readContract({ ...c, functionName: 'runCount', blockNumber })),
    runAt: async (id, blockNumber) => {
      const [run, latest] = await Promise.all([
        publicClient.readContract({ ...c, functionName: 'getRun', args: [id], blockNumber }),
        publicClient.readContract({ ...c, functionName: 'latestAnswer', args: [id], blockNumber }),
      ]);
      const answer = latest === 0 ? null : await publicClient.readContract({ ...c, functionName: 'getAnswer', args: [BigInt(latest)], blockNumber });
      return { id, payer: run.payer, orders: run.orders, dueAt: run.dueAt, settled: run.settled, answer: answer ? { published: answer.published, paidInFull: answer.paidInFull } : null };
    },
  }, cursor);
}

let addresses: Promise<{ token: Address; underlying: Address }> | undefined;
export function tokens() {
  addresses ??= (async () => {
    const token = await publicClient.readContract({ ...at(), functionName: 'token' });
    return { token, underlying: await publicClient.readContract({ address: token, abi: TOKEN_ABI, functionName: 'underlying' }) };
  })();
  addresses.catch(() => (addresses = undefined));
  return addresses;
}

export async function readMoney(account: Address) {
  const { token, underlying } = await tokens();
  const [gas, open, allowance, sealed, allowed] = await Promise.all([
    publicClient.getBalance({ address: account }),
    publicClient.readContract({ address: underlying, abi: MONEY_ABI, functionName: 'balanceOf', args: [account] }),
    publicClient.readContract({ address: underlying, abi: MONEY_ABI, functionName: 'allowance', args: [account, token] }),
    publicClient.readContract({ address: token, abi: TOKEN_ABI, functionName: 'confidentialBalanceOf', args: [account] }),
    publicClient.readContract({ address: token, abi: TOKEN_ABI, functionName: 'isOperator', args: [account, CONTRACT!] }),
  ]);
  return { gas, open, allowance, sealed: sealed === zeroHash ? null : sealed, allowed, token, underlying };
}
export type Money = Awaited<ReturnType<typeof readMoney>>;
