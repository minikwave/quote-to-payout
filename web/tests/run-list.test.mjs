import test from 'node:test';
import assert from 'node:assert/strict';
import { createRunList, readRunListPage, RunSnapshotUnavailable, RUNS_PER_PAGE } from '../src/chain/run-list.ts';

const CONTRACT = '0x1111111111111111111111111111111111111111';
const PAYER = '0x2222222222222222222222222222222222222222';
const HASH = `0x${'a'.repeat(64)}`;
const OTHER_HASH = `0x${'b'.repeat(64)}`;
const entry = (id) => ({ id: BigInt(id), payer: PAYER, orders: 2, dueAt: 2000, settled: false, answer: null });
const snapshot = (totalRuns = 40n, blockNumber = 100n, blockHash = HASH) => ({ chainId: 97, contract: CONTRACT, blockNumber, blockHash, totalRuns });
const page = (ids, beforeId, at = snapshot()) => ({ snapshot: at, entries: ids.map(entry), nextCursor: beforeId === null ? null : { snapshot: at, beforeId: BigInt(beforeId) } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

function source(total = 23n) {
  const calls = [];
  return {
    calls,
    chainId: 97,
    contract: CONTRACT,
    latestBlock: async () => { calls.push(['latest']); return { number: 100n, hash: HASH }; },
    blockAt: async (number) => { calls.push(['block', number]); return { number, hash: HASH }; },
    countAt: async (number) => { calls.push(['count', number]); return total; },
    runAt: async (id, number) => { calls.push(['run', id, number]); return entry(id); },
  };
}

test('pages load at most 20 newest-first entries at the same block, then continue without rereading a moving count', async () => {
  const rpc = source();
  const first = await readRunListPage(rpc);
  assert.equal(first.entries.length, RUNS_PER_PAGE);
  assert.deepEqual(first.entries.map((r) => r.id), Array.from({ length: 20 }, (_, i) => 23n - BigInt(i)));
  assert.equal(first.nextCursor.beforeId, 4n);
  const second = await readRunListPage(rpc, first.nextCursor);
  assert.deepEqual(second.entries.map((r) => r.id), [3n, 2n, 1n]);
  assert.equal(second.nextCursor, null);
  assert.deepEqual(second.snapshot, first.snapshot);
  assert.equal(rpc.calls.filter(([call]) => call === 'count').length, 1);
  assert.equal(rpc.calls.filter(([call]) => call === 'latest').length, 1);
  assert.equal(rpc.calls.filter(([call]) => call === 'block').length, 4);
  assert.ok(rpc.calls.filter(([call]) => call === 'run').every(([, , number]) => number === 100n));
});

test('an empty snapshot makes no run reads and has no next cursor', async () => {
  const rpc = source(0n);
  const result = await readRunListPage(rpc);
  assert.deepEqual(result.entries, []);
  assert.equal(result.nextCursor, null);
  assert.equal(rpc.calls.some(([call]) => call === 'run'), false);
});

test('a block hash change during a page discards that page', async () => {
  const rpc = source(2n);
  let checks = 0;
  rpc.blockAt = async (number) => ({ number, hash: ++checks === 1 ? HASH : OTHER_HASH });
  await assert.rejects(readRunListPage(rpc), RunSnapshotUnavailable);
});

test('an unavailable saved block requires a new snapshot before any more run reads', async () => {
  const rpc = source();
  const first = await readRunListPage(rpc);
  const before = rpc.calls.filter(([call]) => call === 'run').length;
  rpc.blockAt = async () => { throw new Error('saved block unavailable'); };
  await assert.rejects(readRunListPage(rpc, first.nextCursor), RunSnapshotUnavailable);
  assert.equal(rpc.calls.filter(([call]) => call === 'run').length, before);
});

test('a cursor belongs to its network and deployment', async () => {
  const rpc = source();
  const first = await readRunListPage(rpc);
  await assert.rejects(readRunListPage({ ...rpc, chainId: 1 }, first.nextCursor), RunSnapshotUnavailable);
  await assert.rejects(readRunListPage({ ...rpc, contract: PAYER }, first.nextCursor), RunSnapshotUnavailable);
});

test('list entries retain only the public summary, not extra line data or encrypted handles', async () => {
  const rpc = source(1n);
  rpc.runAt = async (id) => ({ ...entry(id), amount: 'fixture-only', quoted: 'not-retained', answer: { published: true, paidInFull: false, handle: 'not-retained' } });
  const result = await readRunListPage(rpc);
  assert.deepEqual(result.entries, [{ ...entry(1), answer: { published: true, paidInFull: false } }]);
});

test('repeated initial refresh calls share their request', async () => {
  const wait = deferred();
  let calls = 0;
  const list = createRunList(() => { calls++; return wait.promise; });
  const first = list.refresh();
  const repeated = list.refresh();
  assert.equal(first, repeated);
  assert.equal(calls, 1);
  wait.resolve(page([40, 39], 39));
  await first;
  assert.equal(list.getSnapshot().loading, null);
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [40n, 39n]);
});

test('an older-page error preserves rows and cursor for a successful retry', async () => {
  const cursors = [];
  let fail = true;
  const list = createRunList(async (cursor) => {
    if (!cursor) return page([40, 39], 39);
    cursors.push(cursor);
    if (fail) { fail = false; throw new Error('temporary read failure'); }
    return page([38, 37], 37);
  });
  await list.refresh();
  const before = list.getSnapshot();
  await list.more();
  assert.deepEqual(list.getSnapshot().entries, before.entries);
  assert.equal(list.getSnapshot().nextCursor, before.nextCursor);
  assert.equal(list.getSnapshot().needsRefresh, false);
  assert.match(list.getSnapshot().error, /Try again/);
  await list.more();
  assert.equal(cursors[0], cursors[1]);
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [40n, 39n, 38n, 37n]);
  assert.equal(list.getSnapshot().error, null);
});

test('repeated more clicks share one page read and duplicate IDs appear once', async () => {
  const wait = deferred();
  let calls = 0;
  const list = createRunList((cursor) => cursor ? (calls++, wait.promise) : Promise.resolve(page([40, 39], 39)));
  await list.refresh();
  const first = list.more();
  assert.equal(list.more(), first);
  assert.equal(calls, 1);
  wait.resolve(page([39, 38, 38, 37], 37));
  await first;
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [40n, 39n, 38n, 37n]);
});

test('a failed refresh keeps the old rows and retries with a fresh snapshot', async () => {
  let calls = 0;
  const next = snapshot(41n, 101n, OTHER_HASH);
  const list = createRunList(async () => {
    if (++calls === 1) return page([40, 39], 39);
    if (calls === 2) throw new Error('refresh failed');
    return page([41, 40], 40, next);
  });
  await list.refresh();
  const before = list.getSnapshot();
  await list.refresh();
  assert.deepEqual(list.getSnapshot().entries, before.entries);
  assert.equal(list.getSnapshot().snapshot, before.snapshot);
  assert.equal(list.getSnapshot().needsRefresh, true);
  await list.more();
  assert.equal(calls, 2);
  await list.refresh();
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [41n, 40n]);
  assert.equal(list.getSnapshot().snapshot.blockNumber, 101n);
});

test('a snapshot failure keeps rows visible but prevents continuing that cursor', async () => {
  let calls = 0;
  const list = createRunList(async (cursor) => {
    calls++;
    if (!cursor) return page([40, 39], 39);
    throw new RunSnapshotUnavailable();
  });
  await list.refresh();
  await list.more();
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [40n, 39n]);
  assert.equal(list.getSnapshot().needsRefresh, true);
  await list.more();
  assert.equal(calls, 2);
  assert.match(list.getSnapshot().error, /Refresh the list/);
});

test('a late older-page result cannot replace a newer refresh or clear its state', async () => {
  const old = deferred();
  let refreshes = 0;
  const next = snapshot(41n, 101n, OTHER_HASH);
  const list = createRunList(async (cursor) => {
    if (cursor) return old.promise;
    return ++refreshes === 1 ? page([40, 39], 39) : page([41, 40], 40, next);
  });
  await list.refresh();
  const earlier = list.more();
  await list.refresh();
  old.resolve(page([38, 37], 37));
  await earlier;
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [41n, 40n]);
  assert.equal(list.getSnapshot().snapshot.blockNumber, 101n);
  assert.equal(list.getSnapshot().nextCursor.beforeId, 40n);
  assert.equal(list.getSnapshot().loading, null);
});

test('a page from another snapshot cannot be appended to existing rows', async () => {
  const list = createRunList(async (cursor) => cursor ? page([38, 37], 37, snapshot(41n, 101n, OTHER_HASH)) : page([40, 39], 39));
  await list.refresh();
  await list.more();
  assert.deepEqual(list.getSnapshot().entries.map((r) => r.id), [40n, 39n]);
  assert.equal(list.getSnapshot().needsRefresh, true);
});
