import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransactionJournal, sentSoFar } from '../src/chain/transaction-journal.ts';

const owner = `0x${'1'.repeat(40)}`;
const other = `0x${'2'.repeat(40)}`;
const hash = (n) => `0x${String(n).padStart(64, '0')}`;
const receipt = (n, status = 'success') => ({ transactionHash: hash(n), status });
const deferred = () => { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; };
function fixture(read = async () => 'unknown') {
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), get length() { return saved.size; }, key: (i) => [...saved.keys()][i] ?? null, removeItem: (k) => saved.delete(k) };
  const options = { storage, key: 'test-history', now: () => 1000, read };
  const journal = createTransactionJournal(options);
  const send = (n, more = {}) => journal.submit({ account: owner, action: 'payShortfalls', send: async () => hash(n), wait: async () => receipt(n), ...more });
  return { journal, saved, options, send };
}

test('publishes and persists the hash before the receipt arrives', async () => {
  const { journal, saved, send } = fixture();
  const mining = deferred();
  const sent = deferred();
  const pending = send(1, { wait: async () => { sent.resolve(); return mining.promise; } });
  await sent.promise;
  assert.equal(journal.getSnapshot().transactions[0].hash, hash(1));
  assert.equal(journal.getSnapshot().transactions[0].status, 'pending');
  const fields = Object.keys(JSON.parse(saved.get('test-history'))[0]).sort();
  assert.deepEqual(fields, ['account', 'action', 'flow', 'hash', 'operation', 'status', 'submittedAt', 'updatedAt']);
  mining.resolve(receipt(1));
  await pending;
  assert.equal(journal.getSnapshot().transactions[0].status, 'confirmed');
  assert.equal(journal.getSnapshot().transactions[0].flow, 'completed');
});

test('a declined request before a hash creates no phantom transaction and releases the lock', async () => {
  const { journal, send } = fixture();
  const rejection = Object.assign(new Error('Wallet request declined'), { code: 4001 });
  await assert.rejects(send(1, { send: async () => { throw rejection; } }), (e) => e === rejection);
  assert.equal(journal.getSnapshot().transactions.length, 0);
  assert.equal(journal.getSnapshot().active, undefined);
  await send(2);
});

test('a mined revert is failed; a wait timeout stays unknown and recovers without resending', async () => {
  const { journal, send, options } = fixture(async () => 'confirmed');
  await assert.rejects(send(1, { wait: async () => receipt(1, 'reverted') }), /mined but reverted/);
  assert.equal(journal.getSnapshot().transactions[0].status, 'failed');
  await assert.rejects(send(2, { wait: async () => { throw new Error('timeout'); } }), /may still complete/);
  assert.equal(journal.getSnapshot().transactions[1].status, 'unknown');
  const restored = createTransactionJournal(options);
  await restored.reconcile(owner);
  assert.equal(restored.getSnapshot().transactions[1].status, 'confirmed');
  assert.equal(restored.getSnapshot().transactions[1].flow, 'stopped');
});

test('reloading during submission restores an unknown stopped step, never repeats it', async () => {
  const { journal, send, options } = fixture(async () => 'pending');
  const mining = deferred();
  const sent = deferred();
  const pending = send(1, { wait: async () => { sent.resolve(); return mining.promise; } });
  await sent.promise;
  const restored = createTransactionJournal(options);
  assert.equal(restored.getSnapshot().transactions[0].status, 'unknown');
  assert.equal(restored.getSnapshot().transactions[0].flow, 'stopped');
  let sends = 0;
  await assert.rejects(restored.submit({ account: owner, action: 'pay', send: async () => { sends++; return hash(2); }, wait: async () => receipt(2) }), /pending or unknown/);
  assert.equal(sends, 0);
  mining.resolve(receipt(1));
  await pending;
  assert.equal(journal.getSnapshot().transactions.length, 1);
});

test('resolving an older submission stops a fresh attempt for review instead of sending twice', async () => {
  const { journal, send } = fixture(async () => 'confirmed');
  await assert.rejects(send(1, { wait: async () => { throw new Error('connection lost'); } }));
  let sends = 0;
  await assert.rejects(send(2, { send: async () => { sends++; return hash(2); } }), /has just been resolved/);
  assert.equal(sends, 0);
  assert.equal(journal.getSnapshot().transactions[0].status, 'confirmed');
  // A later, explicitly chosen action may proceed after the review.
  await send(2, { send: async () => { sends++; return hash(2); } });
  assert.equal(sends, 1);
});

test('a later declined step preserves partial completion across a reload', async () => {
  const { journal, send, options } = fixture();
  const operation = journal.begin();
  await send(1, { action: 'approve' });
  await assert.rejects(send(2, { action: 'wrap', send: async () => { throw new Error('Declined'); } }));
  journal.finish(operation, false);
  const restored = createTransactionJournal(options).getSnapshot().transactions;
  assert.equal(restored.length, 1);
  assert.equal(restored[0].status, 'confirmed');
  assert.equal(restored[0].flow, 'stopped');
  assert.equal(sentSoFar(restored), 'Transactions sent before that: 1 went through. See Submitted transactions.');
  assert.equal(sentSoFar([]), 'Nothing was sent.');
  assert.equal(sentSoFar([...restored, { ...restored[0], status: 'failed' }, { ...restored[0], status: 'unknown' }]), 'Transactions sent before that: 1 went through, 1 failed, 1 without an answer yet. See Submitted transactions.');
});

test('RPC failures remain unknown and never authorize a resend', async () => {
  const { journal, send } = fixture(async () => { throw new Error('RPC unavailable'); });
  await assert.rejects(send(1, { wait: async () => { throw new Error('timeout'); } }));
  await journal.reconcile(owner);
  assert.equal(journal.getSnapshot().transactions[0].status, 'unknown');
  await assert.rejects(send(2), /pending or unknown/);
  assert.equal(journal.getSnapshot().transactions.length, 1);
});

test('one account cannot resolve or block the other account’s submissions', async () => {
  const reads = [];
  const { journal, send } = fixture(async (id) => { reads.push(id); return 'pending'; });
  await assert.rejects(send(1, { wait: async () => { throw new Error('timeout'); } }));
  await journal.reconcile(other);
  assert.deepEqual(reads, []);
  await send(2, { account: other });
  assert.equal(journal.getSnapshot().transactions[1].status, 'confirmed');
});

test('storage failure leaves a usable in-memory hash and a visible persistence flag', async () => {
  const journal = createTransactionJournal({ key: 'blocked', storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } }, read: async () => 'unknown' });
  await journal.submit({ account: owner, action: 'cancel', send: async () => hash(1), wait: async () => receipt(1) });
  assert.equal(journal.getSnapshot().persistent, false);
  assert.equal(journal.getSnapshot().transactions[0].hash, hash(1));
});

test('only allowlisted metadata survives restoration and storage writes', async () => {
  const { saved, options, send } = fixture();
  await send(1);
  const row = JSON.parse(saved.get('test-history'))[0];
  saved.set('test-history', JSON.stringify([{ ...row, amount: 'private fixture', signature: 'not stored', calldata: 'not stored' }, { ...row, hash: 'invalid' }]));
  const restored = createTransactionJournal(options);
  const op = restored.begin();
  restored.finish(op, true);
  const raw = saved.get('test-history');
  assert.doesNotMatch(raw, /private fixture|signature|calldata/);
  assert.equal(JSON.parse(raw).length, 1);
});

test('speed-up preserves the replacement hash while cancellation is not a successful action', async () => {
  for (const reason of ['repriced', 'replaced', 'cancelled']) {
    const { journal, send } = fixture();
    const work = send(1, { wait: async (_hash, onReplaced) => { onReplaced({ reason, transactionReceipt: receipt(2) }); return receipt(2); } });
    if (reason === 'repriced') await work;
    else await assert.rejects(work, /cancelled or replaced/);
    const tx = journal.getSnapshot().transactions[0];
    assert.equal(tx.hash, hash(1));
    assert.equal(tx.replacementHash, hash(2));
    assert.equal(tx.status, reason === 'repriced' ? 'confirmed' : 'failed');
  }
});

test('a stale background read cannot overwrite a receipt confirmed while it was in flight', async () => {
  const node = deferred();
  const mining = deferred();
  const sent = deferred();
  const { journal, send } = fixture(() => node.promise);
  const work = send(1, { wait: async () => { sent.resolve(); return mining.promise; } });
  await sent.promise;
  const check = journal.reconcile(owner);
  mining.resolve(receipt(1));
  await work;
  node.resolve('unknown');
  await check;
  assert.equal(journal.getSnapshot().transactions[0].status, 'confirmed');
});

test('concurrent submission and task starts are refused before another wallet request', async () => {
  const { journal, send } = fixture();
  const operation = journal.begin();
  assert.throws(() => journal.begin(), /still in progress/);
  const mining = deferred();
  const sent = deferred();
  const work = send(1, { wait: async () => { sent.resolve(); return mining.promise; } });
  await sent.promise;
  await assert.rejects(send(2), /still being submitted/);
  mining.resolve(receipt(1));
  await work;
  journal.finish(operation, true);
});

test('a tab opened before another submission sees its unknown hash and cannot resend', async () => {
  const { journal: a, options, send, saved } = fixture();
  const b = createTransactionJournal(options);
  await assert.rejects(send(1, { wait: async () => { throw new Error('timeout'); } }));
  let sends = 0;
  await assert.rejects(b.submit({ account: owner, action: 'pay', send: async () => { sends++; return hash(2); }, wait: async () => receipt(2) }), /pending or unknown/);
  assert.equal(sends, 0);
  assert.deepEqual(JSON.parse(saved.get('test-history')).map((t) => t.hash), [hash(1)]);
  assert.equal(b.getSnapshot().transactions[0].status, 'unknown');
  assert.equal(a.getSnapshot().transactions[0].status, 'unknown');
});

test('a late emit preserves another tab’s hash; per-hash keys survive a stale aggregate index', async () => {
  const { journal: a, options, send, saved } = fixture();
  const b = createTransactionJournal(options);
  const operation = a.begin();
  await send(1);
  await b.submit({ account: other, action: 'cancel', send: async () => hash(2), wait: async () => receipt(2) });
  a.finish(operation, false);
  assert.deepEqual(JSON.parse(saved.get('test-history')).map((t) => t.hash), [hash(1), hash(2)]);
  // Even a stale aggregate mirror cannot erase the distinct hash records.
  saved.set('test-history', '[]');
  assert.deepEqual(createTransactionJournal(options).getSnapshot().transactions.map((t) => t.hash), [hash(1), hash(2)]);
});

test('storage sync preserves live flow and cannot downgrade a later confirmation', async () => {
  const { journal: a, options, send } = fixture();
  const b = createTransactionJournal(options);
  const mining = deferred();
  const sent = deferred();
  const work = send(1, { wait: async () => { sent.resolve(); return mining.promise; } });
  await sent.promise;
  b.sync();
  assert.equal(b.getSnapshot().transactions[0].flow, 'running');
  assert.equal(b.getSnapshot().transactions[0].status, 'pending');
  mining.resolve(receipt(1));
  await work;
  const op = b.begin();
  b.finish(op, false);
  b.sync();
  assert.equal(b.getSnapshot().transactions[0].status, 'confirmed');
  assert.equal(b.getSnapshot().transactions[0].flow, 'completed');
  a.sync();
  assert.equal(a.getSnapshot().transactions[0].status, 'confirmed');
});

test('a cross-tab gate covers wallet entry until the hash is saved, then the journal blocks later attempts', async () => {
  const base = fixture(async () => 'pending');
  let held = false;
  const gate = async (_account, work) => {
    if (held) throw new Error('Another tab holds the gate');
    held = true;
    try { return await work(); } finally { held = false; }
  };
  const a = createTransactionJournal({ ...base.options, gate });
  const b = createTransactionJournal({ ...base.options, gate });
  const wallet = deferred();
  const entered = deferred();
  const mining = deferred();
  const waiting = deferred();
  const one = a.submit({ account: owner, action: 'pay', send: async () => { entered.resolve(); return wallet.promise; }, wait: async () => { waiting.resolve(); return mining.promise; } });
  await entered.promise;
  let calls = 0;
  const two = () => b.submit({ account: owner, action: 'pay', send: async () => { calls++; return hash(2); }, wait: async () => receipt(2) });
  await assert.rejects(two(), /holds the gate/);
  assert.equal(calls, 0);
  wallet.resolve(hash(1));
  await waiting.promise;
  assert.equal(held, false);
  await assert.rejects(two(), /pending or unknown/);
  assert.equal(calls, 0);
  mining.resolve(receipt(1));
  await one;
});

test('required storage availability is checked before any wallet request', async () => {
  const journal = createTransactionJournal({ key: 'blocked', requirePersistence: true, storage: { getItem: () => null, setItem: () => { throw new Error('quota'); } }, read: async () => 'unknown' });
  let calls = 0;
  await assert.rejects(journal.submit({ account: owner, action: 'pay', send: async () => { calls++; return hash(1); }, wait: async () => receipt(1) }), /Allow site storage/);
  assert.equal(calls, 0);
});

test('public targets survive refresh while extra private fields are discarded and legacy targets stay unknown', async () => {
  const { journal, send, options, saved } = fixture();
  await send(1, { target: { runId: '12', orderIds: ['41', '42'], amount: 'private amount', signature: 'private signature' } });
  await send(2);
  journal.identify(hash(2), { runId: '13' });
  const restored = createTransactionJournal(options).getSnapshot().transactions;
  assert.deepEqual(restored[0].target, { runId: '12', orderIds: ['41', '42'] });
  assert.deepEqual(restored[1].target, { runId: '13' });
  for (const v of saved.values()) assert.doesNotMatch(v, /private amount|private signature/);
  const legacy = fixture();
  await legacy.send(3);
  assert.equal(createTransactionJournal(legacy.options).getSnapshot().transactions[0].target, undefined);
});
