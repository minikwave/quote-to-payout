export const RUNS_PER_PAGE = 20;

export type RunSummary = {
  id: bigint;
  payer: string;
  orders: number;
  dueAt: number;
  settled: boolean;
  answer: { published: boolean; paidInFull: boolean } | null;
};
type Block = { number: bigint | null; hash: string | null };
export type RunSnapshot = { chainId: number; contract: string; blockNumber: bigint; blockHash: string; totalRuns: bigint };
export type RunCursor = { snapshot: RunSnapshot; beforeId: bigint };
export type RunPage = { snapshot: RunSnapshot; entries: RunSummary[]; nextCursor: RunCursor | null };
export type RunListSource = {
  chainId: number;
  contract: string;
  latestBlock(): Promise<Block>;
  blockAt(number: bigint): Promise<Block>;
  countAt(number: bigint): Promise<bigint>;
  runAt(id: bigint, number: bigint): Promise<RunSummary>;
};

export class RunSnapshotUnavailable extends Error {
  constructor() {
    super('This saved block can no longer be verified. Refresh the list to start a new reading.');
    this.name = 'RunSnapshotUnavailable';
  }
}

function sameSnapshot(a: RunSnapshot, b: RunSnapshot): boolean {
  return a.chainId === b.chainId && a.contract.toLowerCase() === b.contract.toLowerCase() && a.blockNumber === b.blockNumber && a.blockHash.toLowerCase() === b.blockHash.toLowerCase() && a.totalRuns === b.totalRuns;
}

async function verifyBlock(source: RunListSource, snapshot: RunSnapshot): Promise<void> {
  let block: Block;
  try {
    block = await source.blockAt(snapshot.blockNumber);
  } catch {
    throw new RunSnapshotUnavailable();
  }
  if (block.number !== snapshot.blockNumber || block.hash?.toLowerCase() !== snapshot.blockHash.toLowerCase()) throw new RunSnapshotUnavailable();
}

/** A page reads only public run metadata, at one block, and never reads line amounts. */
export async function readRunListPage(source: RunListSource, cursor?: RunCursor): Promise<RunPage> {
  let snapshot: RunSnapshot;
  if (cursor) {
    snapshot = cursor.snapshot;
    if (snapshot.chainId !== source.chainId || snapshot.contract.toLowerCase() !== source.contract.toLowerCase()) throw new RunSnapshotUnavailable();
    if (cursor.beforeId < 1n || cursor.beforeId > snapshot.totalRuns + 1n) throw new RunSnapshotUnavailable();
  } else {
    const block = await source.latestBlock();
    if (block.number === null || block.hash === null) throw new RunSnapshotUnavailable();
    const totalRuns = await source.countAt(block.number);
    if (totalRuns < 0n) throw new RunSnapshotUnavailable();
    snapshot = { chainId: source.chainId, contract: source.contract, blockNumber: block.number, blockHash: block.hash, totalRuns };
  }
  await verifyBlock(source, snapshot);
  const beforeId = cursor?.beforeId ?? snapshot.totalRuns + 1n;
  const available = beforeId - 1n;
  const size = Number(available < BigInt(RUNS_PER_PAGE) ? available : BigInt(RUNS_PER_PAGE));
  const ids = Array.from({ length: size }, (_, index) => available - BigInt(index));
  const entries = await Promise.all(ids.map(async (id): Promise<RunSummary> => {
    const run = await source.runAt(id, snapshot.blockNumber);
    if (run.id !== id) throw new Error('The run could not be read at the saved block.');
    // Keep an explicit public-only shape even if a reader returns extra fields.
    return { id, payer: run.payer, orders: run.orders, dueAt: run.dueAt, settled: run.settled, answer: run.answer ? { published: run.answer.published, paidInFull: run.answer.paidInFull } : null };
  }));
  await verifyBlock(source, snapshot);
  const oldest = ids[ids.length - 1];
  return { snapshot, entries, nextCursor: oldest !== undefined && oldest > 1n ? { snapshot, beforeId: oldest } : null };
}

export type RunListState = {
  entries: RunSummary[];
  snapshot: RunSnapshot | null;
  nextCursor: RunCursor | null;
  loading: 'refresh' | 'more' | null;
  error: string | null;
  needsRefresh: boolean;
};

const unique = (entries: readonly RunSummary[]) => [...new Map(entries.map((entry) => [String(entry.id), entry])).values()];

/** Keep successful pages while retrying; a refresh owns all later state updates. */
export function createRunList(reader: (cursor?: RunCursor) => Promise<RunPage>) {
  let state: RunListState = { entries: [], snapshot: null, nextCursor: null, loading: null, error: null, needsRefresh: false };
  let generation = 0;
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const publish = (next: RunListState) => { state = next; for (const listener of listeners) listener(); };

  function refresh(): Promise<void> {
    if (state.loading === 'refresh' && pending) return pending;
    const current = ++generation;
    publish({ ...state, loading: 'refresh', error: null, needsRefresh: true });
    const work = (async () => {
      try {
        const page = await reader();
        if (current !== generation) return;
        publish({ entries: unique(page.entries), snapshot: page.snapshot, nextCursor: page.nextCursor, loading: null, error: null, needsRefresh: false });
      } catch (error) {
        if (current !== generation) return;
        publish({ ...state, loading: null, error: error instanceof RunSnapshotUnavailable ? error.message : state.snapshot ? 'Could not refresh the list. Previously loaded runs are still shown. Try refreshing again.' : 'Could not read the runs. Try refreshing again.', needsRefresh: true });
      } finally {
        if (current === generation) pending = undefined;
      }
    })();
    pending = work;
    return work;
  }

  function more(): Promise<void> {
    if (state.loading) return pending ?? Promise.resolve();
    if (state.needsRefresh || !state.nextCursor) return Promise.resolve();
    const cursor = state.nextCursor;
    const current = generation;
    publish({ ...state, loading: 'more', error: null });
    const work = (async () => {
      try {
        const page = await reader(cursor);
        if (current !== generation) return;
        if (!sameSnapshot(page.snapshot, cursor.snapshot) || (page.nextCursor && (!sameSnapshot(page.nextCursor.snapshot, cursor.snapshot) || page.nextCursor.beforeId >= cursor.beforeId))) throw new RunSnapshotUnavailable();
        const seen = new Set(state.entries.map((entry) => String(entry.id)));
        const added = unique(page.entries).filter((entry) => !seen.has(String(entry.id)));
        publish({ ...state, entries: [...state.entries, ...added], nextCursor: page.nextCursor, loading: null, error: null, needsRefresh: false });
      } catch (error) {
        if (current !== generation) return;
        const needsRefresh = error instanceof RunSnapshotUnavailable;
        publish({ ...state, loading: null, error: needsRefresh ? error.message : 'Could not load older runs. Your loaded runs are still here. Try again.', needsRefresh });
      } finally {
        if (current === generation) pending = undefined;
      }
    })();
    pending = work;
    return work;
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    refresh,
    more,
  };
}
