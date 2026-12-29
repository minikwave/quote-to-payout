/** Public transaction metadata only. Never put amounts, calldata, signatures or decrypted values here. */
export type Hash = `0x${string}`;
export type Status = 'pending' | 'confirmed' | 'failed' | 'unknown';
export type Flow = 'running' | 'completed' | 'stopped';
export const ACTIONS = {
  mint: 'Get test USDC', approve: 'Approve wrapping', wrap: 'Make money private', setOperator: 'Update payment permission',
  openRun: 'Open a run', accept: 'Accept a quote', cancel: 'Cancel a line', pay: 'Pay a line', payShortfalls: 'Pay shortfalls',
  setAgent: 'Give an agent a budget', removeAgent: 'Remove an agent', addViewer: 'Add a reader', shareRunTotal: 'Share totals',
  proveAtLeast: 'Make a proof', requestAnswer: 'Ask for an answer', publishAnswer: 'Publish an answer',
} as const;
export type Action = keyof typeof ACTIONS;
export type Target = { runId?: string; orderIds?: string[] };
export type Transaction = {
  hash: Hash;
  account: Hash;
  action: Action;
  operation: string;
  status: Status;
  flow: Flow;
  submittedAt: number;
  updatedAt?: number;
  checkedAt?: number;
  target?: Target;
  replacementHash?: Hash;
  replacementReason?: 'repriced' | 'replaced' | 'cancelled';
};
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void; readonly length?: number; key?(index: number): string | null; removeItem?(key: string): void };
type Receipt = { status: 'success' | 'reverted'; transactionHash: Hash };
export type Replacement = { reason: 'repriced' | 'replaced' | 'cancelled'; transactionReceipt: Receipt };
type Snapshot = { transactions: readonly Transaction[]; active?: string; persistent: boolean };
const hash = (v: unknown): v is Hash => typeof v === 'string' && /^0x[\da-f]{64}$/i.test(v);
const account = (v: unknown): v is Hash => typeof v === 'string' && /^0x[\da-f]{40}$/i.test(v);
const isUnresolved = (t: Transaction) => t.status === 'pending' || t.status === 'unknown';
const publicId = (v: unknown): v is string => typeof v === 'string' && /^[1-9]\d{0,77}$/.test(v);
function publicTarget(value: unknown): Target | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const t = value as Partial<Target>;
  const runId = publicId(t.runId) ? t.runId : undefined;
  const orderIds = Array.isArray(t.orderIds) && t.orderIds.length > 0 && t.orderIds.length <= 20 && t.orderIds.every(publicId) ? [...t.orderIds] : undefined;
  return runId || orderIds ? { ...(runId ? { runId } : {}), ...(orderIds ? { orderIds } : {}) } : undefined;
}

function merge(...sets: ReadonlyArray<readonly Transaction[]>): Transaction[] {
  const all = new Map<Hash, Transaction>();
  for (const set of sets) for (const t of set) {
    const previous = all.get(t.hash);
    if (!previous) { all.set(t.hash, t); continue; }
    // An older tab's pending/unknown read cannot undo a confirmed receipt.
    const winner = isUnresolved(previous) !== isUnresolved(t) ? isUnresolved(t) ? previous : t :
      (previous.updatedAt ?? previous.checkedAt ?? previous.submittedAt) > (t.updatedAt ?? t.checkedAt ?? t.submittedAt) ? previous : t;
    all.set(t.hash, { ...winner, ...(previous.flow === 'completed' || t.flow === 'completed' ? { flow: 'completed' } : {}), target: winner.target ?? previous.target ?? t.target });
  }
  return [...all.values()].sort((a, b) => a.submittedAt - b.submittedAt || a.hash.localeCompare(b.hash));
}

/** Rebuild a whitelist of fields when reading storage; extra fields can never be written back. */
function restore(raw: string | null, interrupted = true): Transaction[] {
  if (!raw) return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) throw new Error('Invalid transaction history');
  return data.flatMap((t: Partial<Transaction>) => {
    if (!t || !hash(t.hash) || !account(t.account) || !t.action || !Object.hasOwn(ACTIONS, t.action) ||
      typeof t.operation !== 'string' || !/^[\w-]{1,80}$/.test(t.operation) ||
      !['pending', 'confirmed', 'failed', 'unknown'].includes(t.status ?? '') ||
      !['running', 'completed', 'stopped'].includes(t.flow ?? '') || !Number.isFinite(t.submittedAt)) return [];
    return [{
      hash: t.hash, account: t.account, action: t.action, operation: t.operation,
      status: interrupted && t.status === 'pending' ? 'unknown' : t.status!, flow: interrupted && t.flow === 'running' ? 'stopped' : t.flow!, submittedAt: t.submittedAt!,
      ...(Number.isFinite(t.updatedAt) ? { updatedAt: t.updatedAt } : {}),
      ...(Number.isFinite(t.checkedAt) ? { checkedAt: t.checkedAt } : {}),
      ...(publicTarget(t.target) ? { target: publicTarget(t.target) } : {}),
      ...(hash(t.replacementHash) && ['repriced', 'replaced', 'cancelled'].includes(t.replacementReason ?? '') ?
        { replacementHash: t.replacementHash, replacementReason: t.replacementReason } : {}),
    }];
  });
}

export function createTransactionJournal(options: {
  storage?: Storage;
  key: string;
  /** Receipt first; pending only when the node actually reports an unmined transaction. */
  read(hash: Hash): Promise<Status>;
  now?: () => number;
  /** Browser adapters coordinate the read/send/hash-save interval across tabs. */
  gate?(account: Hash, work: () => Promise<Hash>): Promise<Hash>;
  requirePersistence?: boolean;
}) {
  const now = options.now ?? Date.now;
  let serial = 0;
  let initial: Transaction[] = [];
  let persistent = !!options.storage;
  function stored(interrupted = false) {
    let all = restore(options.storage?.getItem(options.key) ?? null, interrupted);
    // Each hash also has its own key: concurrent writes of different hashes cannot erase one another.
    const storage = options.storage;
    if (storage?.key) for (let i = 0; i < (storage.length ?? 0); i++) {
      const key = storage.key(i);
      if (key?.startsWith(`${options.key}:`) && hash(key.slice(options.key.length + 1))) all = merge(all, restore(storage.getItem(key), interrupted));
    }
    return all;
  }
  try { initial = stored(true); } catch { persistent = false; }
  let snapshot: Snapshot = { transactions: initial, persistent };
  const listeners = new Set<() => void>();
  const checking = new Map<string, Promise<void>>();
  let submitting = false;
  function emit(transactions = snapshot.transactions, active = snapshot.active) {
    let combined = [...transactions];
    try { combined = merge(stored(), transactions); } catch { persistent = false; }
    // Keep every unresolved submission and the most recent 50 terminal records.
    const terminal = combined.filter((t) => !isUnresolved(t)).slice(-50);
    const keep = combined.filter((t) => isUnresolved(t) || terminal.includes(t));
    try {
      for (const t of keep) {
        const key = `${options.key}:${t.hash}`;
        const value = JSON.stringify([t]);
        if (options.storage?.getItem(key) !== value) options.storage?.setItem(key, value);
      }
      const index = JSON.stringify(keep);
      if (options.storage?.getItem(options.key) !== index) options.storage?.setItem(options.key, index);
      for (const t of combined) if (!keep.includes(t)) options.storage?.removeItem?.(`${options.key}:${t.hash}`);
    } catch { persistent = false; }
    snapshot = { transactions: keep, active, persistent };
    listeners.forEach((fn) => fn());
  }
  const update = (original: Hash, change: Partial<Transaction>) => emit(snapshot.transactions.map((t) => t.hash === original || t.replacementHash === original ? { ...t, ...change, updatedAt: now() } : t));
  function sync() {
    try { snapshot = { ...snapshot, transactions: merge(stored(), snapshot.transactions) }; }
    catch { persistent = false; snapshot = { ...snapshot, persistent }; }
    listeners.forEach((fn) => fn());
  }
  function begin() {
    if (snapshot.active) throw new Error('Another action is still in progress. Wait for it to finish before starting another.');
    const id = `${now()}-${++serial}-${Math.random().toString(36).slice(2, 10)}`;
    snapshot = { ...snapshot, active: id };
    listeners.forEach((fn) => fn());
    return id;
  }
  function finish(operation: string, completed: boolean) {
    const next = snapshot.transactions.map((t) => t.operation === operation ? { ...t, flow: completed ? 'completed' as const : 'stopped' as const, updatedAt: now() } : t);
    // Undefined is intentional here: release the in-memory lock, including when no hash was sent.
    if (snapshot.active === operation) snapshot = { ...snapshot, active: undefined };
    emit(next);
  }
  function reconcile(owner: Hash): Promise<void> {
    sync();
    const key = owner.toLowerCase();
    const current = checking.get(key);
    if (current) return current;
    const work = Promise.all(snapshot.transactions.filter((t) => t.account.toLowerCase() === key && isUnresolved(t)).map(async (t) => {
      let status: Status;
      try { status = await options.read(t.replacementHash ?? t.hash); } catch { status = 'unknown'; }
      // A receipt waiter may already have settled this entry while the background read was in flight.
      const latest = snapshot.transactions.find((v) => v.hash === t.hash);
      if (latest && isUnresolved(latest)) update(t.hash, { status, checkedAt: now() });
    })).then(() => undefined).finally(() => checking.delete(key));
    checking.set(key, work);
    return work;
  }
  async function submit<R extends Receipt>(args: {
    account: Hash;
    action: Action;
    target?: Target;
    send(): Promise<Hash>;
    wait(hash: Hash, onReplaced: (replacement: Replacement) => void): Promise<R>;
  }): Promise<R> {
    if (submitting) throw new Error('Another transaction is still being submitted or confirmed.');
    submitting = true;
    let ownOperation = false;
    let operation: string | undefined;
    let submitted: Hash | undefined;
    let replacement: Replacement | undefined;
    try {
      const start = async () => {
        sync();
        // Read existing submissions before opening the wallet again. A timeout is never permission to resend.
        const hadUnresolved = snapshot.transactions.some((t) => t.account.toLowerCase() === args.account.toLowerCase() && isUnresolved(t));
        await reconcile(args.account);
        if (snapshot.transactions.some((t) => t.account.toLowerCase() === args.account.toLowerCase() && isUnresolved(t))) {
          throw new Error('A submitted transaction is still pending or unknown. Check its status under Submitted transactions before sending another.');
        }
        if (hadUnresolved) throw new Error('An earlier submitted transaction has just been resolved. Review the refreshed run or balance and its transaction history before choosing another action.');
        emit();
        if (options.requirePersistence && !persistent) throw new Error('This browser cannot save transaction recovery history. Allow site storage before submitting a transaction.');
        ownOperation = !snapshot.active;
        operation = snapshot.active ?? begin();
        const original = await args.send();
        const target = publicTarget(args.target);
        emit([...snapshot.transactions, { hash: original, account: args.account, action: args.action, operation, status: 'pending', flow: 'running', submittedAt: now(), updatedAt: now(), ...(target ? { target } : {}) }]);
        return original;
      };
      submitted = await (options.gate ? options.gate(args.account, start) : start());
      const original = submitted;
      // The cross-tab gate ends after the hash is durable. Receipt waiting never owns that gate.
      const receipt = await args.wait(original, (next) => {
        replacement = next;
        update(original, { replacementHash: next.transactionReceipt.transactionHash, replacementReason: next.reason, status: next.reason === 'repriced' && next.transactionReceipt.status === 'success' ? 'confirmed' : 'failed', checkedAt: now() });
      });
      const changedCall = replacement && replacement.reason !== 'repriced';
      const failed = receipt.status !== 'success' || !!changedCall;
      update(original, { status: failed ? 'failed' : 'confirmed', checkedAt: now() });
      if (failed) throw new Error(changedCall ? 'This transaction was cancelled or replaced in the wallet. The original action did not complete. Review the replacement link.' : 'The transaction was mined but reverted. Review the failed transaction before trying again.');
      if (ownOperation && operation) finish(operation, true);
      return receipt;
    } catch (e) {
      if (submitted) {
        const known = snapshot.transactions.find((t) => t.hash === submitted);
        if (known && isUnresolved(known)) update(submitted, { status: 'unknown', checkedAt: now() });
      }
      if (ownOperation && operation) finish(operation, false);
      if (submitted && snapshot.transactions.find((t) => t.hash === submitted)?.status === 'unknown') {
        throw new Error('The transaction was submitted, but its outcome could not be confirmed. It may still complete. Check its saved hash before sending again.');
      }
      throw e;
    } finally { submitting = false; }
  }
  return {
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    getSnapshot: () => snapshot,
    begin, finish, reconcile, submit, sync,
    identify(hash: Hash, target: Target) { update(hash, { target: publicTarget(target) }); },
  };
}

/** What became of the transactions somebody had sent when an action stopped. */
export function sentSoFar(transactions: readonly Transaction[]): string {
  if (transactions.length === 0) return 'Nothing was sent.';
  const confirmed = transactions.filter((t) => t.status === 'confirmed').length;
  const failed = transactions.filter((t) => t.status === 'failed').length;
  const waiting = transactions.length - confirmed - failed;
  const parts = [confirmed && `${confirmed} went through`, failed && `${failed} failed`, waiting && `${waiting} without an answer yet`].filter(Boolean);
  return `Transactions sent before that: ${parts.join(', ')}. See Submitted transactions.`;
}
