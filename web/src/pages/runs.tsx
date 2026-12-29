import { useEffect, useState, useSyncExternalStore } from 'react';
import { readRunPage } from '../chain/reads';
import { createRunList } from '../chain/run-list';
import { day, nameOf, same, short } from '../format';
import { Field } from '../parts';
import { useSession } from '../session';
import { publicAnswerLabel } from './run-state';

export function RunsPage() {
  const { wallet } = useSession();
  const [text, setText] = useState('');
  const [list] = useState(() => createRunList(readRunPage));
  const reading = useSyncExternalStore(list.subscribe, list.getSnapshot, list.getSnapshot);
  const { entries: runs, snapshot, nextCursor, loading, error, needsRefresh } = reading;
  useEffect(() => { void list.refresh(); }, [list]);
  const wanted = /^\d+$/.test(text.trim()) ? text.trim() : null;
  return (
    <main className="narrow">
      <h1>Runs</h1>
      <p className="lead">Who pays, how many lines and when are public. The amounts are not.</p>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (wanted) location.hash = `#/run/${wanted}`;
        }}
      >
        <Field label="Run number">{(p) => <input {...p} inputMode="numeric" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <button type="submit" disabled={!wanted}>
          Open this run
        </button>
      </form>
      {error && <p className="warning" role="status">{error}</p>}
      <div className="read-status list-status" aria-live="polite">
        {snapshot && runs.length > 0 && <p>{nextCursor ? `The newest ${runs.length} of ${snapshot.totalRuns} runs` : runs.length === 1 ? 'The only run' : `All ${runs.length} runs`}, as of block {String(snapshot.blockNumber)}.</p>}
        {!snapshot && loading && <p role="status">Reading the newest runs…</p>}
        {(snapshot || error) && <button type="button" className="link" disabled={!!loading} onClick={() => void list.refresh()}>Refresh now</button>}
      </div>
      {!snapshot ? null : runs.length === 0 ? (
        <p>
          No run has been opened yet. <a href="#/new">Open the first one</a>
        </p>
      ) : (
        <div className="wide">
          <table className="plain">
            <thead>
              <tr>
                <th scope="col">No.</th>
                <th scope="col">From</th>
                <th scope="col">Lines</th>
                <th scope="col">Due</th>
                <th scope="col">Paid in full</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={String(r.id)}>
                  <th scope="row">
                    <a href={`#/run/${r.id}`}>{String(r.id)}</a>
                  </th>
                  <td>
                    {nameOf(r.payer) ?? short(r.payer)}
                    {same(r.payer, wallet?.address) ? ', you' : ''}
                  </td>
                  <td>{r.orders}</td>
                  <td>{day(r.dueAt)}</td>
                  <td>{publicAnswerLabel(r.settled, r.answer)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {snapshot && nextCursor && <p className="actions">
        <button type="button" className="quiet" disabled={!!loading || needsRefresh} onClick={() => void list.more()}>
          {loading === 'more' ? 'Reading older runs…' : error && !needsRefresh ? 'Try older runs again' : 'Load up to 20 older runs'}
        </button>
      </p>}
    </main>
  );
}
