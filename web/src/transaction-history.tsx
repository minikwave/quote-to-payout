import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { EXPLORER } from './chain/config';
import { ACTIONS, type Hash, type Transaction } from './chain/transaction-journal';
import { transactions } from './chain/transactions';
import { moment, short } from './format';
import { useSession } from './session';

const SHOWN = 6;
const waits = (t: Transaction) => t.status === 'pending' || t.status === 'unknown';

function useMine() {
  const owner = useSession().wallet?.address;
  const { transactions: all, active, persistent } = useSyncExternalStore(transactions.subscribe, transactions.getSnapshot);
  return { owner, active, persistent, mine: all.filter((t) => t.account.toLowerCase() === owner?.toLowerCase()) };
}

/** At the top of the page, and only when something that was sent has no answer. While it is being sent, the page says so itself. */
export function UnansweredNotice() {
  const { mine, active } = useMine();
  if (active || !mine.some(waits)) return null;
  return (
    <div className="after">
      <div className="notice">
        <p>A transaction you sent has no answer yet. It may still go through, so check it before you send another.</p>
        <button type="button" className="link" onClick={() => document.getElementById('transactions')?.scrollIntoView()}>See submitted transactions</button>
      </div>
    </div>
  );
}

/** What this account sent from this browser. It is still there after a reload, so nobody sends twice out of doubt. */
export function TransactionHistory() {
  const { owner, mine, persistent } = useMine();
  const [checking, setChecking] = useState(false);
  const [everything, setEverything] = useState(false);
  const check = useCallback(async () => {
    if (!owner) return;
    setChecking(true);
    const before = transactions.getSnapshot().transactions;
    try {
      await transactions.reconcile(owner);
      if (transactions.getSnapshot().transactions.some((t) => before.find((old) => old.hash === t.hash)?.status !== t.status)) {
        window.dispatchEvent(new Event('q2p:transactions-checked'));
      }
    } finally { setChecking(false); }
  }, [owner]);
  useEffect(() => {
    void check();
    const visible = () => { if (document.visibilityState === 'visible') void check(); };
    const timer = setInterval(visible, 12_000);
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [check]);
  if (!mine.length) return null;
  const groups = new Map<string, Transaction[]>();
  for (const t of mine) groups.set(t.operation, [...(groups.get(t.operation) ?? []), t]);
  // Newest first. What is not answered or not finished is never left out.
  const all = [...groups.entries()].reverse();
  const rows = everything ? all : all.filter(([, sent], i) => i < SHOWN || sent.some(waits));
  return (
    <aside className="after">
      <section className="ruled transaction-history" id="transactions" aria-labelledby="transactions-heading">
        <h2 id="transactions-heading">Submitted transactions</h2>
        <div>
          <p>What this account sent from this browser. Confirmed means that the transaction went through. What arrived is on the run.</p>
          {!persistent && <p className="warning">This browser cannot save this list. Keep the links before you close the page.</p>}
          <ul className="sent" aria-live="polite">
            {rows.map(([id, sent]) => <Sent key={id} sent={sent} />)}
          </ul>
          {(mine.some(waits) || rows.length < all.length) && (
            <p className="actions">
              {mine.some(waits) && <button type="button" className="quiet" disabled={checking} onClick={() => void check()}>Check transaction statuses</button>}
              {rows.length < all.length && <button type="button" className="link" onClick={() => setEverything(true)}>Show all {all.length}</button>}
            </p>
          )}
        </div>
      </section>
    </aside>
  );
}

/** One thing somebody did, with the one or more transactions it took. */
function Sent({ sent }: { sent: Transaction[] }) {
  const stopped = sent.some((t) => t.flow === 'stopped');
  return (
    <li>
      {stopped && <p><strong>{sent.some((t) => t.status === 'confirmed') ? 'Partially completed action' : 'Stopped action'}.</strong> What was left to do was not sent. Look at the run or your balance before you go on.</p>}
      {sent.map((t) => (
        <div className="step" key={t.hash}>
          <strong>{ACTIONS[t.action]}: {t.status}</strong>
          {t.target?.runId && <a href={`#/run/${t.target.runId}`}>run {t.target.runId}</a>}
          {t.target?.orderIds && <span>{t.target.orderIds.length === 1 ? 'line ID' : 'line IDs'} {t.target.orderIds.join(', ')}</span>}
          <time dateTime={new Date(t.submittedAt).toISOString()}>{moment(t.submittedAt / 1000)}</time>
          <Link hash={t.hash} />
          {t.replacementHash && <p>{t.replacementReason === 'repriced' ? 'Sped up in the wallet' : 'Replaced in the wallet, so this action did not happen'}: <Link hash={t.replacementHash} /></p>}
          {t.status === 'unknown' && <p>The network gave no answer in time. It may still go through. If this stays, look it up in the wallet or on the explorer.</p>}
        </div>
      ))}
    </li>
  );
}

const Link = ({ hash }: { hash: Hash }) =>
  EXPLORER ? <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer" aria-label={hash} title={hash}>{short(hash)}</a> : <code title={hash}>{short(hash)}</code>;
