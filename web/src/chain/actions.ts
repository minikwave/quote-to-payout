import { BaseError, ContractFunctionRevertedError, parseEventLogs, UnauthorizedProviderError, UserRejectedRequestError, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem';
import { QUOTE_TO_PAYOUT } from './abi';
import { CONTRACT } from './config';
import { fheFor } from './fhe';
import { MONEY_ABI, publicClient, readAnswer, TOKEN_ABI, tokens } from './reads';
import { activeWallet, checkWalletAccount, useOurChain, type Wallet } from './wallet';
import { transactions } from './transactions';
import type { Action, Target } from './transaction-journal';
import { requireNewRunAmounts } from '../totals';

/** Try the call first, so a refusal is explained before the wallet opens. Then send it and wait for it. */
async function send(w: Wallet, call: { address: Address; abi: Abi | readonly unknown[]; functionName: Action; args: readonly unknown[] }, target?: Target) {
  activeWallet.assert(w);
  return transactions.submit({
    account: w.address, action: call.functionName, target,
    send: async () => {
      activeWallet.assert(w);
      await useOurChain(w.provider);
      await checkWalletAccount(w);
      const { request } = await publicClient.simulateContract({ ...call, account: w.address } as Parameters<typeof publicClient.simulateContract>[0]);
      await checkWalletAccount(w);
      return w.client.writeContract({ ...request, account: w.client.account } as Parameters<typeof w.client.writeContract>[0]);
    },
    wait: (hash, onReplaced) => publicClient.waitForTransactionReceipt({ hash, onReplaced, timeout: 120_000 }),
  });
}
const q2p = (w: Wallet, functionName: Action, args: readonly unknown[], target?: Target) => {
  if (!target && ['accept', 'cancel', 'pay', 'addViewer'].includes(functionName)) target = { orderIds: [String(args[0])] };
  if (!target && ['payShortfalls', 'proveAtLeast'].includes(functionName)) target = { orderIds: (args[0] as bigint[]).map(String) };
  if (!target && ['requestAnswer', 'shareRunTotal'].includes(functionName)) target = { runId: String(args[0]) };
  return send(w, { address: CONTRACT!, abi: QUOTE_TO_PAYOUT, functionName, args }, target);
};

/** The number a transaction made. Others use the contract too, so the newest number may be someone else's. */
function numberFrom(receipt: TransactionReceipt, eventName: 'RunOpened' | 'AnswerRequested' | 'AtLeastProved'): bigint {
  const [event] = parseEventLogs({ abi: QUOTE_TO_PAYOUT, logs: receipt.logs.filter((l) => l.address.toLowerCase() === CONTRACT!.toLowerCase()), eventName });
  if (!event) throw new Error('It went through, but its number could not be read. Look for it in the list of runs.');
  const { args } = event;
  if ('runId' in args && eventName === 'RunOpened') transactions.identify(receipt.transactionHash, { runId: String(args.runId) });
  return 'proofId' in args ? args.proofId : 'answerId' in args ? args.answerId : args.runId;
}

export const mint = async (w: Wallet, amount: bigint) => send(w, { address: (await tokens()).underlying, abi: MONEY_ABI, functionName: 'mint', args: [w.address, amount] });
export async function makePrivate(w: Wallet, amount: bigint, allowance: bigint) {
  const { token, underlying } = await tokens();
  if (allowance < amount) await send(w, { address: underlying, abi: MONEY_ABI, functionName: 'approve', args: [token, amount] });
  return send(w, { address: token, abi: TOKEN_ABI, functionName: 'wrap', args: [w.address, amount] });
}
/** Let the contract move the payer's private money until a date. Zero ends it. */
export const allow = async (w: Wallet, until: number) => send(w, { address: (await tokens()).token, abi: TOKEN_ABI, functionName: 'setOperator', args: [CONTRACT!, until] });

export async function openRun(w: Wallet, rows: Array<{ to: Address; amount: bigint }>, dueAt: number, referenceHash: Hex): Promise<bigint> {
  requireNewRunAmounts(rows.map((r) => r.amount));
  const { handles, proof } = await (await fheFor(w)).encrypt(w.address, rows.map((r) => r.amount));
  return numberFrom(await q2p(w, 'openRun', [rows.map((r) => r.to), handles, proof, dueAt, referenceHash]), 'RunOpened');
}
export const accept = (w: Wallet, orderId: bigint) => q2p(w, 'accept', [orderId]);
export const cancel = (w: Wallet, orderId: bigint) => q2p(w, 'cancel', [orderId]);
export async function pay(w: Wallet, orderId: bigint, amount: bigint) {
  const { handles, proof } = await (await fheFor(w)).encrypt(w.address, [amount]);
  return q2p(w, 'pay', [orderId, handles[0], proof]);
}
export const payShortfalls = (w: Wallet, orderIds: bigint[]) => q2p(w, 'payShortfalls', [orderIds]);
export async function setAgent(w: Wallet, agent: Address, budget: bigint, until: number) {
  const { handles, proof } = await (await fheFor(w)).encrypt(w.address, [budget]);
  return q2p(w, 'setAgent', [agent, handles[0], proof, until]);
}
export const removeAgent = (w: Wallet, agent: Address) => q2p(w, 'removeAgent', [agent]);
export const addViewer = (w: Wallet, orderId: bigint, viewer: Address) => q2p(w, 'addViewer', [orderId, viewer]);
export const shareTotals = (w: Wallet, runId: bigint, auditor: Address) => q2p(w, 'shareRunTotal', [runId, auditor]);
export async function prove(w: Wallet, orderIds: bigint[], threshold: bigint, verifier: Address): Promise<bigint> {
  return numberFrom(await q2p(w, 'proveAtLeast', [orderIds, threshold, verifier]), 'AtLeastProved');
}
export const askPublicly = async (w: Wallet, runId: bigint) => numberFrom(await q2p(w, 'requestAnswer', [runId]), 'AnswerRequested');
export async function publishAnswer(w: Wallet, answerId: bigint) {
  const a = await readAnswer(answerId);
  const { value, proof } = await (await fheFor(w)).openPublic(a.handle);
  await q2p(w, 'publishAnswer', [answerId, value, proof], { runId: String(a.runId) });
  return value;
}

const REFUSALS: Record<string, string> = {
  BadCount: 'That number of lines is not possible here.',
  BadAddress: 'One of the addresses cannot be used. Nobody can pay themselves.',
  BadDueDate: 'The date has to be in the future.',
  UnknownRun: 'There is no run with that number.',
  UnknownOrder: 'There is no line with that number.',
  NotPayer: 'Only the payer of this run can do that.',
  NotPayee: 'Only the person who is paid can do that.',
  NotParty: 'Only someone on this run can do that.',
  NotAllowedToPay: 'This account may not pay this line. The payer has to give it a budget first, and it cannot be the one who is paid.',
  AlreadyStarted: 'The line was accepted or paid into, so it stays.',
  Cancelled: 'This line was cancelled.',
  TooManyViewers: 'This line has as many readers as it can have.',
  NotDueYet: 'A payee can ask once the due date has passed.',
  NoOpenRequest: 'This answer was published already.',
  ERC7984UnauthorizedSpender: 'The contract may not move your private money yet. Allow it on the test money page.',
};

/** The same for the encryption library, by its error codes. */
const ZAMA: Record<string, string> = {
  SIGNING_REJECTED: 'You declined the current wallet request. Earlier submitted transactions, if any, remain in the transaction history.',
  NOT_ENTITLED: 'This account may not open that value.',
  NO_CIPHERTEXT: 'The network has not finished computing this value. Try again in a minute.',
  RELAYER_REQUEST_FAILED: 'The decryption service did not answer in time. Try again in a minute.',
  RPC_RATE_LIMITED: 'The test network is busy. Try again in a minute.',
  WALLET_ACCOUNT_CHANGED: 'The wallet switched to another account. Try again with this one.',
  CHAIN_MISMATCH: 'The wallet is on another network. Switch it to BNB Smart Chain testnet.',
};

const NOT_SHARED = 'The wallet does not let this page use the account on this network. Disconnect the page in the wallet, then connect it again.';

/** What went wrong, in a sentence that says what to do about it. */
export function inWords(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return 'You declined the current wallet request. Earlier submitted transactions, if any, remain in the transaction history.';
    if (e.walk((x) => x instanceof UnauthorizedProviderError)) return NOT_SHARED;
    const reverted = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = reverted?.data?.errorName;
    if (name) return REFUSALS[name] ?? `The contract refused: ${name}.`;
    return e.shortMessage;
  }
  const err = (e ?? {}) as { code?: number | string; message?: string };
  if (typeof err.code === 'string' && ZAMA[err.code]) return ZAMA[err.code]!;
  if (err.code === 4100) return NOT_SHARED;
  if (err.code === 4001) return 'You declined the current wallet request. Earlier submitted transactions, if any, remain in the transaction history.';
  return err.message || 'The action stopped. Review any submitted transactions before trying again.';
}
