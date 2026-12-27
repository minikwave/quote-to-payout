import { useState } from 'react';
import { readLatestRuns } from '../chain/reads';
import { day, nameOf, same, short } from '../format';
import { Field, ReadStatus } from '../parts';
import { useLoad, useSession } from '../session';
import { publicAnswerLabel } from './run-state';

export function RunsPage() {
  const { wallet } = useSession();
  const [text, setText] = useState('');
  const reading = useLoad(() => readLatestRuns(20), []);
  const { value: runs, error } = reading;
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
      <ReadStatus reading={reading} />
      {!runs ? (
        <p role="status">{error ?? 'Reading the newest runs…'}</p>
      ) : runs.length === 0 ? (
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
    </main>
  );
}
