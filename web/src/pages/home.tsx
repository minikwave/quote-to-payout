import { useId, useState } from 'react';
import { CONTRACT, EXAMPLE_RUN, EXPLORER, NETWORK, REPOSITORY } from '../chain/config';
import recorded from '../example/recorded.json';
import { day, moment, short } from '../format';
import { Sheet, type Cell, type Copy, type SheetData } from '../sheet';
import { sumVisibleAmounts } from '../totals';

type Reader = 'public' | 'payer' | 'payee' | 'agent' | 'auditor';
type Step = (typeof recorded.steps)[number];
type StepId = 'opened' | 'accepted' | 'paid' | 'answered-no' | 'agent-set' | 'agent-paid' | 'answered-yes';

const READERS: Array<{ id: Reader; tab: string; copy: string; note: string }> = [
  { id: 'public', tab: 'Anyone', copy: 'Public copy.', note: 'What the chain shows to everybody.' },
  { id: 'payer', tab: 'Studio, who pays', copy: 'Payer’s copy.', note: 'The studio can open every line of its own run.' },
  { id: 'payee', tab: 'Ines, who is paid', copy: 'Payee’s copy.', note: 'Ines can open her own line and nobody else’s.' },
  { id: 'agent', tab: 'Paying agent', copy: 'Agent’s copy.', note: 'It may pay these lines. It can open none of them.' },
  { id: 'auditor', tab: 'Auditor', copy: 'Auditor’s copy.', note: 'Two totals once the studio shares them, and no single line.' },
];

const STEPS: Record<StepId, string> = {
  opened: 'The studio opens a run of four payments. The amounts are encrypted on its own computer.',
  accepted: 'All four people open their quote and accept it.',
  paid: 'The studio pays all four. Every transaction goes through.',
  'answered-no': 'The studio publishes the one public answer. It is no.',
  'agent-set': 'The studio adds money and gives a paying agent an encrypted budget.',
  'agent-paid': 'The agent pays whatever is still short.',
  'answered-yes': 'The public answer is yes. An auditor gets the totals.',
};

const LOOK: Partial<Record<StepId, Partial<Record<Reader, string>>>> = {
  opened: {
    public: 'Everybody can see who is paid by whom, and by when. Not how much.',
    agent: 'Nobody has given the agent anything yet.',
  },
  accepted: { payee: 'Ines agreed to 860.00. Her neighbours’ quotes stay closed to her.' },
  paid: {
    public: 'Four payments, four successes. Two of them moved nothing, and the chain does not show it.',
    payer: 'The balance ran out after Teo. The payments to Ines and Jun went through and moved zero.',
    payee: 'A payment to Ines went through, and nothing arrived. Her copy says so.',
    agent: 'The agent has no budget yet, so it cannot pay.',
    auditor: 'Nothing has been shared with the auditor yet.',
  },
  'answered-no': {
    public: 'One word is public now. It does not say who is short, or by how much.',
    payee: 'After the due date Ines could have asked for this answer herself.',
  },
  'agent-set': {
    public: 'That the agent may pay is public. How much it may pay is not.',
    payer: 'Only the studio can open the budget. It is the most the agent can move.',
    agent: 'The agent has a budget now and cannot read how big it is.',
  },
  'agent-paid': {
    public: 'Four more payments. Which of them moved money stays between the people involved.',
    payer: 'Nothing is short any more, and 640.00 of the budget is left.',
    payee: 'The 860.00 is there. Ines did not have to ask anybody.',
    agent: 'It paid two lines in full and the other two nothing, and it cannot tell which.',
  },
  'answered-yes': {
    public: 'Everybody can check that the run was paid in full. No amount was ever shown.',
    auditor: 'The two totals match. The auditor still cannot open a single line.',
  },
};

const cell = <T,>(v: T | null): Cell<T> => (v === null ? { kind: 'hidden' } : { kind: 'open', value: v });
const units = (v: string | null) => cell(v === null ? null : BigInt(v));

function sheetFor(step: Step, reader: Reader): SheetData {
  const r = READERS.find((x) => x.id === reader)!;
  const seen = step.seen[reader];
  const total = seen.total;
  const summed = { quoted: sumVisibleAmounts(seen.lines.map((line) => units(line.quoted))), paid: sumVisibleAmounts(seen.lines.map((line) => units(line.paid))) };
  const sum = (k: 'quoted' | 'paid') => reader === 'payer' ? summed[k].shared : units(total[k]);
  return {
    copy: reader as Copy,
    copyName: r.copy,
    copyNote: LOOK[step.id as StepId]?.[reader] ?? r.note,
    number: String(recorded.runId),
    from: `Studio, ${short(recorded.payer)}`,
    due: day(recorded.dueAt, true),
    reference: short(recorded.referenceHash),
    lines: recorded.payees.map((p, i) => {
      const l = seen.lines[i]!;
      return {
        key: p.address,
        who: `${p.name}, ${p.job}`,
        detail: short(p.address),
        mine: reader === 'payee' && p.name === 'Ines',
        accepted: step.accepted[i]!,
        cancelled: false,
        payments: step.payments[i]!,
        quoted: units(l.quoted),
        paid: units(l.paid),
        short: units(l.short),
        complete: cell(l.complete),
      };
    }),
    total: { quoted: sum('quoted'), paid: sum('paid') },
    displayedLineTotals: reader === 'payer' && (summed.quoted.exceedsLimit || summed.paid.exceedsLimit) ? { quoted: summed.quoted.lineSum, paid: summed.paid.lineSum } : undefined,
    budget: step.agentUntil > 0 ? units(seen.budget) : undefined,
    answer: step.answer
      ? { word: step.answer.paidInFull ? 'Yes' : 'No', note: `As of ${moment(step.answer.askedAt, true)} UTC, signed by the network that decrypted it.`, tone: step.answer.paidInFull ? 'yes' : 'no' }
      : { word: 'Not asked yet', note: 'Only this one word can become public.', tone: 'none' },
  };
}

export function Home() {
  const [at, setAt] = useState(2);
  const [reader, setReader] = useState<Reader>('public');
  const id = useId();
  const step = recorded.steps[at]!;
  const readerAt = READERS.findIndex((r) => r.id === reader);
  const go = (i: number) => setAt(Math.min(recorded.steps.length - 1, Math.max(0, i)));
  const move = (d: number) => {
    const next = READERS[(readerAt + d + READERS.length) % READERS.length]!;
    setReader(next.id);
    document.getElementById(`${id}-${next.id}`)?.focus();
  };

  return (
    <main>
      <section className="hero">
        <div className="story">
          <h1>
            The payment went through. <span>Did the money?</span>
          </h1>
          <p className="lead">On a confidential token, a transfer bigger than the balance does not fail. It goes through and moves zero, and the chain does not show it. Quote to Payout keeps an encrypted record of what was agreed and what arrived, and gives each person only their part.</p>
          <div className="follow">
            <h2>Follow one run</h2>
            <ol className="steps">
              {recorded.steps.map((s, i) => (
                <li key={s.id} aria-current={i === at ? 'step' : undefined} data-done={i < at}>
                  <button type="button" data-n={i + 1} onClick={() => go(i)}>
                    {STEPS[s.id as StepId]}
                  </button>
                </li>
              ))}
            </ol>
            <div className="stepper">
              <button type="button" className="quiet" onClick={() => go(at - 1)} disabled={at === 0}>
                Back
              </button>
              <button type="button" className="quiet" onClick={() => go(at + 1)} disabled={at === recorded.steps.length - 1}>
                Next step
              </button>
              <span className="count">
                {at + 1} of {recorded.steps.length}
              </span>
            </div>
          </div>
        </div>
        <div className="pack">
          <p className="tabs-label" id={`${id}-label`}>
            Whose copy do you want to see?
          </p>
          <div className="tabs" role="tablist" aria-labelledby={`${id}-label`} onKeyDown={(e) => (e.key === 'ArrowRight' ? move(1) : e.key === 'ArrowLeft' ? move(-1) : undefined)}>
            {READERS.map((r) => (
              <button key={r.id} id={`${id}-${r.id}`} type="button" role="tab" data-copy={r.id} aria-selected={r.id === reader} aria-controls={`${id}-panel`} tabIndex={r.id === reader ? 0 : -1} onClick={() => setReader(r.id)}>
                {r.tab}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${reader}`}>
            <Sheet data={sheetFor(step, reader)} live />
          </div>
          <p className="source">
            Recorded from the contract on a local test network. After every step, each reader asked to open every value. The scrambled ones are the {recorded.refusals} requests that were refused. Names and amounts are made up.
          </p>
        </div>
      </section>

      <section className="ruled">
        <h2>Who can open what</h2>
        <div className="wide">
          <table className="who-table">
            <thead>
              <tr>
                <th scope="col">Value</th>
                <th scope="col">Payer</th>
                <th scope="col">Payee</th>
                <th scope="col">Paying agent</th>
                <th scope="col">Someone they choose</th>
                <th scope="col">Everybody</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ['Quoted, arrived and short, line by line', 'every line', 'own line', 'no', 'a line they are added to', 'no'],
                  ['Totals of a run', 'yes', 'no', 'no', 'an auditor, if the payer shares them', 'no'],
                  ['Budget of a paying agent', 'yes', 'no', 'no', 'no', 'no'],
                  ['“I was paid at least this much”', 'no', 'yes', 'no', 'one verifier, if the payee proves it', 'no'],
                  ['“Every line was paid in full”', 'yes', 'yes, once asked', 'yes, once asked', 'yes, once asked', 'yes, once asked'],
                ] as const
              ).map(([what, ...cells]) => (
                <tr key={what}>
                  <th scope="row">{what}</th>
                  {cells.map((c, i) => (
                    <td key={i}>{c === 'no' ? <span className="tint small" role="img" aria-label="cannot open it" /> : c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ruled">
        <h2>What stays visible</h2>
        <div>
          <p>Encryption hides amounts, not that people deal with each other. Anybody can read:</p>
          <ul>
            <li>the addresses of the payer, the payees, an agent, and anyone who was given access</li>
            <li>how many lines a run has, when it is due, and how often each line was paid</li>
            <li>a fingerprint of the agreed document</li>
            <li>the figure in an “at least” proof, and which lines and payers it is about</li>
            <li>how much public money goes into or comes out of the confidential token</li>
          </ul>
        </div>
      </section>

      <section className="ruled">
        <h2>Try it with test money</h2>
        {CONTRACT ? (
          <div>
            <p>
              The contract is on {NETWORK}{EXPLORER && <>, at <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">{short(CONTRACT)}</a></>}. It pays with a test version of USDC that has no value. You need a browser wallet and a little test BNB for fees.
            </p>
            <p className="actions">
              <a className="button" href="#/money">
                Get test money
              </a>
              <a className="button quiet" href="#/new">
                Open a run
              </a>
              {EXAMPLE_RUN && (
                <a className="button quiet" href={`#/run/${EXAMPLE_RUN}`}>
                  Look at run {EXAMPLE_RUN} there
                </a>
              )}
            </p>
          </div>
        ) : (
          <p>
            The contract is not on the testnet yet. Until it is, this page shows the recorded run above. The contract, its tests and a rehearsal against the testnet’s own encryption service are <a href={REPOSITORY}>in the repository</a>.
          </p>
        )}
      </section>
    </main>
  );
}
