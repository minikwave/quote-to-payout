import type { ReactNode } from 'react';
import { money } from './format';
import { MAX_AMOUNT_UNITS } from './totals';

/** What one reader can see of one value. `sealed`: this reader may open it and has not yet. */
export type Cell<T> = { kind: 'open'; value: T } | { kind: 'hidden' } | { kind: 'sealed' };
/** Each reader gets a copy in its own colour, the way the plies of a carbonless form go to different people. */
export type Copy = 'public' | 'payer' | 'payee' | 'agent' | 'auditor' | 'reader';

export type SheetLine = {
  key: string;
  who: string;
  detail: string;
  mine?: boolean;
  accepted: boolean;
  cancelled: boolean;
  /** Payments the chain shows. Whether one of them moved anything is not public. */
  payments: number;
  quoted: Cell<bigint>;
  paid: Cell<bigint>;
  short: Cell<bigint>;
  complete: Cell<boolean>;
  actions?: ReactNode;
};
export type SheetData = {
  copy: Copy;
  copyName: string;
  copyNote: string;
  number: string;
  from: string;
  due: string;
  reference: string;
  lines: SheetLine[];
  total: { quoted: Cell<bigint>; paid: Cell<bigint> };
  /** Payer-only sum of opened line values when it exceeds the shared-total limit. */
  displayedLineTotals?: { quoted: Cell<bigint>; paid: Cell<bigint> };
  budget?: Cell<bigint>;
  answer: { word: string; note: string; tone: 'none' | 'no' | 'yes' };
  answerActions?: ReactNode;
};

/** A hidden value is always the same width, so its length says nothing about the amount. */
function Value({ cell, children, name }: { cell: Cell<unknown>; children?: ReactNode; name: string }) {
  const open = cell.kind === 'open';
  return (
    <span className="value" data-open={open}>
      <span className="figure">{open ? children : null}</span>
      <span className="tint" {...(open ? { 'aria-hidden': true } : { role: 'img', 'aria-label': `${name}: ${cell.kind === 'sealed' ? 'sealed, this account can open it' : 'hidden from this reader'}` })} />
    </span>
  );
}
const Amount = ({ cell, name }: { cell: Cell<bigint>; name: string }) => (
  <Value cell={cell} name={name}>
    {cell.kind === 'open' ? money(cell.value) : null}
  </Value>
);

const wentThrough = (n: number) => (n === 0 ? 'none' : `${n} went through`);

export function Sheet({ data, busy, live }: { data: SheetData; busy?: boolean; live?: boolean }) {
  const atLimit = [data.total.quoted, data.total.paid].some((cell) => cell.kind === 'open' && cell.value === MAX_AMOUNT_UNITS);
  return (
    <article className="sheet" data-copy={data.copy} aria-busy={busy}>
      <header>
        <h2>Payment run</h2>
        <p className="number">No. {data.number}</p>
      </header>
      <dl className="meta">
        <div>
          <dt>From</dt>
          <dd>{data.from}</dd>
        </div>
        <div>
          <dt>Due</dt>
          <dd>{data.due}</dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>{data.reference}</dd>
        </div>
        {data.budget && (
          <div>
            <dt>Agent’s budget</dt>
            <dd>
              <Amount cell={data.budget} name="Budget of the agent" />
            </dd>
          </div>
        )}
      </dl>
      <table>
        <thead>
          <tr>
            <th scope="col">To</th>
            <th scope="col">Payments</th>
            <th scope="col" className="num">
              Quoted
            </th>
            <th scope="col" className="num">
              Arrived
            </th>
            <th scope="col" className="num">
              Short
            </th>
            <th scope="col" className="num">
              In full
            </th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((l) => (
            <tr key={l.key} data-mine={l.mine} data-cancelled={l.cancelled}>
              <th scope="row">
                <span className="who">{l.who}</span>
                <span className="detail">
                  {l.detail}
                  {l.cancelled ? ', cancelled' : l.accepted ? ', accepted' : ''}
                </span>
                {l.actions}
              </th>
              <td data-label="Payments">
                <span className="none">{wentThrough(l.payments)}</span>
              </td>
              <td data-label="Quoted" className="num">
                <Amount cell={l.quoted} name="Quoted" />
              </td>
              <td data-label="Arrived" className="num">
                {l.payments === 0 ? <span className="none">nothing sent</span> : <Amount cell={l.paid} name="Arrived" />}
              </td>
              <td data-label="Short" className="num" data-short={l.short.kind === 'open' && l.short.value > 0n}>
                <Amount cell={l.short} name="Short" />
              </td>
              <td data-label="In full" className="num yes-no">
                <Value cell={l.complete} name="Paid in full">
                  {l.complete.kind === 'open' ? (l.complete.value ? 'yes' : 'no') : null}
                </Value>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2}>
              Run total
            </th>
            <td data-label="Quoted" className="num">
              <Amount cell={data.total.quoted} name="Total quoted" />
            </td>
            <td data-label="Arrived" className="num">
              <Amount cell={data.total.paid} name="Total arrived" />
            </td>
            <td colSpan={2} />
          </tr>
          {data.displayedLineTotals && <tr>
            <th scope="row" colSpan={2}>Sum of displayed lines</th>
            <td data-label="Quoted" className="num"><Amount cell={data.displayedLineTotals.quoted} name="Sum of displayed quotes" /></td>
            <td data-label="Arrived" className="num"><Amount cell={data.displayedLineTotals.paid} name="Sum of displayed arrived amounts" /></td>
            <td colSpan={2} />
          </tr>}
        </tfoot>
      </table>
      {atLimit && <p className="copy total-note">
        Run totals stop at {money(MAX_AMOUNT_UNITS)} in each column. A shared total at this limit can represent a larger sum.
        {data.displayedLineTotals && <> The separate row preserves the sum of the line values you opened.</>}
        {' '}Each stored line amount has the same limit. Use the individual lines and the public answer to check payment status.
      </p>}
      <p className="copy" aria-live={live ? 'polite' : undefined}>
        <strong>{data.copyName}</strong> {data.copyNote}
      </p>
      <footer className="stub" data-tone={data.answer.tone}>
        <div>
          <p className="label">Public answer: was every line paid in full?</p>
          <p className="word">{data.answer.word}</p>
        </div>
        <p className="when">{data.answer.note}</p>
        {data.answerActions}
      </footer>
    </article>
  );
}
