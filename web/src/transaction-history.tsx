import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { EXPLORER } from './chain/config';
import { ACTIONS, operationSummary, type Transaction } from './chain/transaction-journal';
import { transactions } from './chain/transactions';
import { useSession } from './session';

export function TransactionHistory() {
  const { wallet } = useSession();
  const { transactions: all, persistent } = useSyncExternalStore(transactions.subscribe, transactions.getSnapshot);
  const [checking, setChecking] = useState(false);
  const owner = wallet?.address;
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
  const mine = all.filter((t) => t.account.toLowerCase() === owner?.toLowerCase());
  if (!mine.length) return null;
  const groups = new Map<string, Transaction[]>();
  for (const t of mine) groups.set(t.operation, [...(groups.get(t.operation) ?? []), t]);
  return (
    <section className="transaction-history narrow" aria-labelledby="transactions-heading">
      <h2 id="transactions-heading">Submitted transactions</h2>
      <p>Hashes stay here after a refresh. Confirmed means the transaction succeeded; check the run for what money arrived. A pending or unknown result must be checked before another transaction is sent.</p>
      {!persistent && <p className="warning">This browser cannot save this history. Keep the transaction links before closing the page.</p>}
      <button type="button" className="quiet" disabled={checking} onClick={() => void check()}>{checking ? 'Checking statuses…' : 'Check transaction statuses'}</button>
      <div aria-live="polite">
        {[...groups.entries()].reverse().map(([id, entries]) => {
          const stopped = entries.some((t) => t.flow === 'stopped');
          const unresolved = entries.some((t) => t.status === 'pending' || t.status === 'unknown');
          const title = stopped ? entries.some((t) => t.status === 'confirmed') ? 'Partially completed action' : 'Stopped action' : entries.every((t) => t.flow === 'completed') ? 'Finished action' : 'Action in progress';
          return <details key={id} open={unresolved || stopped}>
            <summary>{title} · {operationSummary(entries)}</summary>
            <ol>
              {entries.map((t) => <li key={t.hash}>
                <strong>{ACTIONS[t.action]}: {t.status}</strong>{' '}
                {t.target?.runId && <span> · Run <a href={`#/run/${t.target.runId}`}>{t.target.runId}</a></span>}
                {t.target?.orderIds && <span> · Line IDs {t.target.orderIds.join(', ')}</span>}
                {!t.target && <span> · Run / line not recorded</span>}{' '}
                <time dateTime={new Date(t.submittedAt).toISOString()}>{new Date(t.submittedAt).toLocaleString()}</time>
                {EXPLORER ? <a className="transaction-hash" href={`${EXPLORER}/tx/${t.hash}`} target="_blank" rel="noreferrer">{t.hash}</a> : <code className="transaction-hash">{t.hash}</code>}
                {t.replacementHash && <p>{t.replacementReason === 'repriced' ? 'Sped up in the wallet' : 'Original action replaced in the wallet'}: {EXPLORER ? <a className="transaction-hash" href={`${EXPLORER}/tx/${t.replacementHash}`} target="_blank" rel="noreferrer">{t.replacementHash}</a> : <code className="transaction-hash">{t.replacementHash}</code>}</p>}
                {t.status === 'unknown' && <p>The node has not confirmed the outcome. The transaction may still complete. Check the wallet and explorer if this persists.</p>}
              </li>)}
            </ol>
            {stopped && <p>The remaining steps were not automatically resumed. Check the current run or balance before choosing the next action.</p>}
          </details>;
        })}
      </div>
    </section>
  );
}
