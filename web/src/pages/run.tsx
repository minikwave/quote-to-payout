import { useCallback, useEffect, useMemo, useState } from 'react';
import { zeroHash, type Address, type Hex } from 'viem';
import { accept, addViewer, askPublicly, cancel, inWords, pay, payShortfalls, prove, publishAnswer, removeAgent, setAgent, shareTotals } from '../chain/actions';
import { CONTRACT, EXPLORER, MAX_PAID_AT_ONCE, MAX_VIEWERS } from '../chain/config';
import { fheFor } from '../chain/fhe';
import { readAgent, readExtras, readMoney, readRun, type Order, type Run } from '../chain/reads';
import type { Wallet } from '../chain/wallet';
import { address, amount, day, moment, money, nameOf, same, short } from '../format';
import { ConnectButtons, Field, Progress, ReadStatus, type Reading } from '../parts';
import { useLoad, useSession, useTask, type Task } from '../session';
import { Sheet, type Cell, type Copy, type SheetData } from '../sheet';
import { liveSelection, mayAsk } from './run-state';
import { runTotals } from '../totals';

type Opened = ReadonlyMap<Hex, bigint | boolean>;
type Extras = Awaited<ReturnType<typeof readExtras>>;
const chunks = <T,>(all: T[], n: number) => Array.from({ length: Math.ceil(all.length / n) }, (_, i) => all.slice(i * n, i * n + n));
const label = (o: Order) => nameOf(o.payee) ?? short(o.payee);

export function RunPage({ id }: { id: bigint }) {
  const { wallet } = useSession();
  const me = wallet?.address;
  const reading = useLoad(async () => {
    const run = await readRun(id);
    return { run, extras: me ? await readExtras(run, me) : null, for: me };
  }, [id, me]);
  const { value, error, reload, loading } = reading;

  // Other people act on the same run. Look again now and then while someone is looking.
  useEffect(() => {
    const refresh = () => { if (!loading && document.visibilityState === 'visible') reload(); };
    const t = setInterval(refresh, 12_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); };
  }, [reload, loading]);

  if (!value) return <main><p role="status">{error ?? 'Reading the run…'}</p>{error && <ReadStatus reading={reading} />}</main>;
  // Between two accounts, the old one's extras must not show.
  const extras = value.for === me ? value.extras : null;
  return <Loaded key={`${id}-${me}`} run={value.run} extras={extras} wallet={wallet} reload={reload} reading={reading} />;
}

function Loaded({ run, extras, wallet, reload, reading }: { run: Run; extras: Extras | null; wallet: Wallet | undefined; reload(): void; reading: Reading }) {
  const me = wallet?.address;
  const work = useTask();
  const task = { ...work, busy: work.busy || reading.stale || reading.loading };
  const [opened, setOpened] = useState<Opened>(new Map());
  const [wantsOpen, setWantsOpen] = useState(false);
  const now = Date.now() / 1000;

  const isPayer = same(run.payer, me);
  const mine = run.orders.filter((o) => same(o.payee, me));
  const live = run.orders.filter((o) => !o.cancelled);
  const may = useCallback((o: Order) => isPayer || same(o.payee, me) || o.viewers.some((v) => same(v, me)), [isPayer, me]);
  const isAgent = !!extras && extras.agentUntil > now && !isPayer;
  const copy: Copy = isPayer ? 'payer' : mine.length ? 'payee' : run.orders.some(may) ? 'reader' : extras?.total ? 'auditor' : isAgent ? 'agent' : 'public';

  /** What this account may open and has not. A payment makes new values, so the list fills up again. */
  const sealed = useMemo(() => {
    const out: Array<{ handle: Hex; contract: Address }> = [];
    const want = (handle: Hex) => handle !== zeroHash && !opened.has(handle) && out.push({ handle, contract: CONTRACT! });
    for (const o of run.orders) {
      if (!may(o)) continue;
      want(o.quoted);
      if (o.payments > 0) want(o.paid);
    }
    if (extras?.total) [extras.total.quoted, extras.total.paid].forEach(want);
    return out;
  }, [run, extras, opened, may]);

  const open = useCallback(
    async (items: typeof sealed) => {
      const values = await (await fheFor(wallet)).open(items);
      setOpened((old) => new Map([...old, ...values]));
    },
    [wallet, me],
  );
  // After the first signature, new values open by themselves.
  const [openError, setOpenError] = useState<string>();
  useEffect(() => {
    if (!wantsOpen || sealed.length === 0 || task.busy || openError) return;
    let current = true;
    open(sealed).catch((e) => current && setOpenError(inWords(e)));
    return () => {
      current = false;
    };
  }, [wantsOpen, sealed, open, task.busy, openError]);

  const act = (doing: string, work: () => Promise<unknown>, done: string) =>
    void task.run(doing, async () => {
      await work();
      setOpenError(undefined);
      reload();
      return done;
    });

  const cellOf = (handle: Hex, allowed: boolean): Cell<bigint> => (opened.has(handle) ? { kind: 'open', value: opened.get(handle) as bigint } : { kind: allowed ? 'sealed' : 'hidden' });
  const lines: SheetData['lines'] = run.orders.map((o) => {
    const allowed = may(o);
    const quoted = cellOf(o.quoted, allowed);
    const paid: Cell<bigint> = o.payments === 0 ? { kind: 'open', value: 0n } : cellOf(o.paid, allowed);
    // The contract keeps `short` and `complete` too. With both amounts open they follow, so two values are enough to ask for.
    const both = quoted.kind === 'open' && paid.kind === 'open' ? { q: quoted.value, p: paid.value } : null;
    const closed = { kind: allowed ? 'sealed' : 'hidden' } as const;
    return {
      key: String(o.id),
      who: nameOf(o.payee) ?? short(o.payee),
      detail: `${nameOf(o.payee) ? short(o.payee) : `line ${o.id - run.orders[0]!.id + 1n}`}${same(o.payee, me) ? ', you' : ''}`,
      mine: !isPayer && same(o.payee, me),
      accepted: o.accepted,
      cancelled: o.cancelled,
      payments: o.payments,
      quoted,
      paid,
      short: both ? { kind: 'open', value: both.p >= both.q ? 0n : both.q - both.p } : closed,
      complete: both ? { kind: 'open', value: both.p >= both.q } : closed,
      actions:
        same(o.payee, me) && !o.accepted && !o.cancelled ? (
          <button type="button" className="small" disabled={task.busy} onClick={() => act('Accepting the quote…', () => accept(wallet!, o.id), 'You accepted the quote.')}>
            Accept this quote
          </button>
        ) : undefined,
    };
  });
  const summed = runTotals(lines);
  const totalOf = (k: 'quoted' | 'paid'): Cell<bigint> => {
    if (isPayer) return summed[k].shared;
    return extras?.total ? cellOf(extras.total[k], true) : { kind: 'hidden' };
  };

  const answer = run.answer;
  const names: Record<Copy, [string, string]> = {
    payer: ['Payer’s copy.', 'You can open every line.'],
    payee: ['Payee’s copy.', 'You can open your own line and nobody else’s.'],
    reader: ['Reader’s copy.', 'You were added to at least one line and can open it.'],
    auditor: ['Auditor’s copy.', `The payer showed you the totals on ${extras?.total ? moment(extras.total.sharedAt) : 'this run'}. No single line.`],
    agent: ['Agent’s copy.', 'You may pay these lines and can open none of them.'],
    public: ['Public copy.', me ? 'This account was not given access to any amount.' : 'What the chain shows to everybody.'],
  };
  const canAsk = mayAsk(run, me, now);
  const data: SheetData = {
    copy,
    copyName: names[copy][0],
    copyNote: names[copy][1],
    number: String(run.id),
    from: `${nameOf(run.payer) ? `${nameOf(run.payer)}, ` : ''}${short(run.payer)}${isPayer ? ', you' : ''}`,
    due: day(run.dueAt),
    reference: run.referenceHash === zeroHash ? 'none' : short(run.referenceHash),
    lines,
    total: { quoted: totalOf('quoted'), paid: totalOf('paid') },
    displayedLineTotals: isPayer && (summed.quoted.exceedsLimit || summed.paid.exceedsLimit) ? { quoted: summed.quoted.lineSum, paid: summed.paid.lineSum } : undefined,
    answer: run.settled
      ? { word: 'Yes', note: answer?.published && answer.paidInFull ? `As of ${moment(answer.askedAt)}. It stays true: a payment cannot be undone here.` : 'It stays true: a payment cannot be undone here.', tone: 'yes' }
      : answer?.published
        ? { word: 'No', note: `As of ${moment(answer.askedAt)}. It can be asked again.`, tone: 'no' }
        : answer
          ? { word: 'Asked, not published', note: `Asked on ${moment(answer.askedAt)}. Anybody can publish it.`, tone: 'none' }
          : { word: 'Not asked yet', note: isPayer ? 'You can ask at any time.' : `The payer can ask at any time, a payee after ${day(run.dueAt)}.`, tone: 'none' },
    answerActions:
      wallet && !run.settled && (answer && !answer.published ? true : canAsk) ? (
        <button
          type="button"
          disabled={task.busy}
          onClick={() =>
            void task.run('Asking the network to open the answer. That can take a minute…', async () => {
              const asked = !answer || answer.published ? await askPublicly(wallet, run.id) : answer.id;
              const yes = await publishAnswer(wallet, asked);
              reload();
              return yes ? 'Published: every line was paid in full.' : 'Published: not every line was paid in full. It does not say which.';
            })
          }
        >
          {answer && !answer.published ? 'Publish the answer' : 'Ask and publish'}
        </button>
      ) : undefined,
  };

  return (
    <main>
      <div className="run-head">
        <h1>Run {String(run.id)}</h1>
        <p>
          Opened {moment(run.openedAt)}.{' '}
          {EXPLORER && (
            <a href={`${EXPLORER}/address/${CONTRACT}`} target="_blank" rel="noreferrer">
              See the contract on BscScan
            </a>
          )}
        </p>
      </div>
      <ReadStatus reading={reading} />
      {!wallet ? (
        <div className="notice">
          <p>This is the public copy. Connect the account you are paid with, or pay with, to open your part.</p>
          <ConnectButtons />
        </div>
      ) : (
        sealed.length > 0 &&
        (!wantsOpen || openError) && (
          <div className="notice">
            <p>{openError ?? 'This account can open more than you see. The wallet asks for a signature, not a payment.'}</p>
            <button
              type="button"
              disabled={task.busy}
              onClick={() => {
                setOpenError(undefined);
                setWantsOpen(true);
                void task.run('Opening your part of the run…', () => open(sealed));
              }}
            >
              {openError ? 'Try again' : 'Open what I can read'}
            </button>
          </div>
        )
      )}
      <Progress task={task} />
      <Sheet data={data} busy={task.busy} />
      {wallet && isPayer && <PayerDesk run={run} live={live} lines={lines} wallet={wallet} task={task} act={act} opened={opened} open={open} />}
      {wallet && mine.length > 0 && <PayeeDesk mine={mine.filter((o) => !o.cancelled)} wallet={wallet} task={task} act={act} />}
      {wallet && isAgent && (
        <section className="ruled">
          <h2>Pay what is short</h2>
          <div>
            <p>
              You may do this until {moment(extras!.agentUntil)}. The contract works out what each line still needs and pays it from the payer’s money, inside a budget you cannot see. A line that is paid already gets nothing.
            </p>
            <PayShort orders={live.filter((o) => !same(o.payee, me))} wallet={wallet} task={task} act={act} />
          </div>
        </section>
      )}
    </main>
  );
}

type Act = (doing: string, work: () => Promise<unknown>, done: string) => void;

function PayShort({ orders, wallet, task, act }: { orders: Order[]; wallet: Wallet; task: Task; act: Act }) {
  const parts = chunks(orders.map((o) => o.id), MAX_PAID_AT_ONCE);
  if (parts.length === 0) return null;
  return (
    <button
      type="button"
      disabled={task.busy}
      onClick={() =>
        act(parts.length === 1 ? 'Paying what is short…' : `Paying what is short, in ${parts.length} transactions…`, async () => {
          for (const ids of parts) await payShortfalls(wallet, ids);
        }, 'Done. Whether everything arrived is in the encrypted part.')
      }
    >
      Pay what is short on {orders.length === 1 ? 'this line' : orders.length === 2 ? 'both lines' : `all ${orders.length} lines`}
    </button>
  );
}

function LinePicker({ orders, value, onChange, id }: { orders: Order[]; value: string; onChange(v: string): void; id: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {orders.map((o) => (
        <option key={String(o.id)} value={String(o.id)}>
          {label(o)}
        </option>
      ))}
    </select>
  );
}

function PayerDesk({ run, live, lines, wallet, task, act, opened, open }: { run: Run; live: Order[]; lines: SheetData['lines']; wallet: Wallet; task: Task; act: Act; opened: Opened; open(items: Array<{ handle: Hex; contract: Address }>): Promise<void> }) {
  const [chosenLine, setLine] = useState(String(live[0]?.id ?? ''));
  const line = liveSelection(live, chosenLine);
  const [text, setText] = useState('');
  const [agent, setAgentText] = useState('');
  const [budget, setBudget] = useState('');
  const [auditor, setAuditor] = useState('');
  const [reader, setReader] = useState('');
  const [chosenReaderLine, setReaderLine] = useState(String(live[0]?.id ?? ''));
  const readerLine = liveSelection(live, chosenReaderLine);
  const sameLine = line === chosenLine;
  const sameReaderLine = readerLine === chosenReaderLine;
  useEffect(() => { if (!sameLine) { setLine(line); setText(''); } }, [sameLine, line]);
  useEffect(() => { if (!sameReaderLine) { setReaderLine(readerLine); setReader(''); } }, [sameReaderLine, readerLine]);
  const agentAt = address(agent);
  // Read again with the run: the agent's payments leave a new, smaller budget behind.
  const agentReading = useLoad(async () => (agentAt ? readAgent(wallet.address, agentAt) : null), [agentAt, wallet.address, run]);
  const { value: agentNow, reload: reloadAgent } = agentReading;
  const { value: allowed } = useLoad(async () => (await readMoney(wallet.address)).allowed, [wallet.address]);
  const sum = sameLine ? amount(text) : null;
  const limit = amount(budget);
  const droppable = live.filter((o) => !o.accepted && o.payments === 0);
  const current = lines.find((l) => l.key === line);
  const active = agentNow && agentNow.until > Date.now() / 1000 ? agentNow : null;
  return (
    <>
      {allowed === false && (
        <p className="warning">
          The contract may not move your private money yet, so a payment would be refused. <a href="#/money">Allow it</a>
        </p>
      )}
      {live.length > 0 && <section className="ruled">
        <h2>Pay</h2>
        <div>
          <p>The contract can work out what is still short and pay exactly that. If your private balance is too low, the transaction goes through and nothing moves. The “Arrived” column tells you.</p>
          <PayShort orders={live} wallet={wallet} task={task} act={act} />
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (sum && line) act('Encrypting the amount, then paying…', () => pay(wallet, BigInt(line), sum), 'The payment went through. See “Arrived” for what moved.');
            }}
          >
            <Field label="Or pay one line">{(p) => <LinePicker id={p.id} orders={live} value={line} onChange={setLine} />}</Field>
            <Field label="Amount" hint={current?.short.kind === 'open' ? `Short by ${money(current.short.value)}` : undefined} error={text && !sum ? 'Enter an amount, such as 300.' : undefined}>
              {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={sameLine ? text : ''} onChange={(e) => setText(e.target.value)} />}
            </Field>
            <button type="submit" className="quiet" disabled={task.busy || !sum || !line}>
              Pay this amount
            </button>
          </form>
        </div>
      </section>}
      <section className="ruled">
        <h2>Let an agent pay</h2>
        <div>
          <p>Give another account, a person’s or a program’s, a budget for 30 days. It can pay what is short on your runs and never learns an amount, or how big the budget is.</p>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (agentAt && limit) act('Encrypting the budget, then giving it to the agent…', async () => {
                await setAgent(wallet, agentAt, limit, Math.floor(Date.now() / 1000) + 30 * 86_400);
                reloadAgent();
              }, 'The agent can pay now.');
            }}
          >
            <Field label="Agent’s address" error={agent && !agentAt ? 'This is not an address.' : undefined} hint={active ? `May pay until ${moment(active.until)}` : undefined}>
              {(p) => <input {...p} spellCheck={false} autoComplete="off" placeholder="0x…" value={agent} onChange={(e) => setAgentText(e.target.value)} />}
            </Field>
            <Field label="Budget" error={budget && !limit ? 'Enter an amount, such as 5,000.' : undefined} hint={active && opened.has(active.budget) ? `${money(opened.get(active.budget) as bigint)} left` : undefined}>
              {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={budget} onChange={(e) => setBudget(e.target.value)} />}
            </Field>
            <button type="submit" className="quiet" disabled={task.busy || !agentAt || !limit}>
              Give this budget
            </button>
            {active && <button type="button" className="quiet" disabled={task.busy || agentReading.loading || agentReading.stale} onClick={() => {
              if (agentAt) act('Removing this agent…', async () => { await removeAgent(wallet, agentAt); reloadAgent(); }, 'This agent can no longer pay from your account. Other agents keep their permissions.');
            }}>Remove this agent</button>}
            {active && !opened.has(active.budget) && (
              <button type="button" className="link" disabled={task.busy || agentReading.loading || agentReading.stale} onClick={() =>
                  void task.run('Opening the budget…', async () => {
                    // The agent may have paid since this page last looked.
                    const { budget: handle } = await readAgent(wallet.address, agentAt!);
                    await open([{ handle, contract: CONTRACT! }]);
                    reloadAgent();
                  })
                }>
                Open what is left of the budget
              </button>
            )}
          </form>
          {agentAt && agentReading.error && <ReadStatus reading={agentReading} />}
        </div>
      </section>
      {live.length > 0 && <section className="ruled">
        <h2>Show someone</h2>
        <div>
          {live.length > 1 && (
            <form
              className="inline"
              onSubmit={(e) => {
                e.preventDefault();
                const to = address(auditor);
                if (to) act('Sharing the totals…', () => shareTotals(wallet, run.id, to), 'The auditor can open the two totals now, as they are at this moment.');
              }}
            >
              <Field label="Totals only, to an auditor" hint="They see the sums of this moment. Sharing again after one payment shows the difference." error={auditor && !address(auditor) ? 'This is not an address.' : undefined}>
                {(p) => <input {...p} spellCheck={false} autoComplete="off" placeholder="0x…" value={auditor} onChange={(e) => setAuditor(e.target.value)} />}
              </Field>
              <button type="submit" className="quiet" disabled={task.busy || !address(auditor)}>
                Share the totals
              </button>
            </form>
          )}
          <AddReader orders={live} line={readerLine} setLine={setReaderLine} reader={sameReaderLine ? reader : ''} setReader={setReader} wallet={wallet} task={task} act={act} />
        </div>
      </section>}
      {droppable.length > 0 && (
        <section className="ruled">
          <h2>Cancel a line</h2>
          <div>
            <p>Possible until the person accepts it or a payment was made.</p>
            <p className="actions">
              {droppable.map((o) => (
                <button key={String(o.id)} type="button" className="quiet" disabled={task.busy} onClick={() => act('Cancelling the line…', () => cancel(wallet, o.id), 'The line is cancelled.')}>
                  Cancel {label(o)}
                </button>
              ))}
            </p>
          </div>
        </section>
      )}
    </>
  );
}

function AddReader({ orders, line, setLine, reader, setReader, wallet, task, act }: { orders: Order[]; line: string; setLine(v: string): void; reader: string; setReader(v: string): void; wallet: Wallet; task: Task; act: Act }) {
  const to = address(reader);
  const selected = orders.find((o) => !o.cancelled && String(o.id) === line);
  const full = (selected?.viewers.length ?? 0) >= MAX_VIEWERS;
  const duplicate = !!to && !!selected && (same(to, selected.payee) || same(to, wallet.address) || selected.viewers.some((v) => same(v, to)));
  return (
    <form
      className="inline"
      onSubmit={(e) => {
        e.preventDefault();
        if (to && selected && !full && !duplicate) act('Adding the reader…', () => addViewer(wallet, selected.id, to), 'They can open that line now, and after later payments.');
      }}
    >
      {orders.length > 1 && <Field label="One line">{(p) => <LinePicker id={p.id} orders={orders} value={line} onChange={setLine} />}</Field>}
      <Field label={orders.length > 1 ? 'to this reader' : 'Your line, to this reader'} hint={duplicate ? 'This account can already read this line.' : full ? 'This line has as many readers as it can have.' : 'This cannot be taken back.'} error={reader && !to ? 'This is not an address.' : undefined}>
        {(p) => <input {...p} spellCheck={false} autoComplete="off" placeholder="0x…" value={reader} onChange={(e) => setReader(e.target.value)} />}
      </Field>
      <button type="submit" className="quiet" disabled={task.busy || !to || !selected || full || duplicate}>
        Add the reader
      </button>
    </form>
  );
}

function PayeeDesk({ mine, wallet, task, act }: { mine: Order[]; wallet: Wallet; task: Task; act: Act }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [link, setLink] = useState<string>();
  const [reader, setReader] = useState('');
  const [chosenLine, setLine] = useState(String(mine[0]?.id ?? ''));
  const line = liveSelection(mine, chosenLine);
  const sameLine = line === chosenLine;
  useEffect(() => { if (!sameLine) { setLine(line); setReader(''); } }, [sameLine, line]);
  if (mine.length === 0) return null;
  const sum = amount(text);
  const verifier = address(to);
  return (
    <>
      <section className="ruled">
        <h2>Prove you were paid at least this much</h2>
        <div>
          <p>One account you choose gets a yes or no. Your amount stays closed. The figure you name here is public, so round it down. Who paid you is public too, so they can check that.</p>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (sum && verifier)
                void task.run('Making the proof…', async () => {
                  setLink(`#/proof/${await prove(wallet, mine.map((o) => o.id), sum, verifier)}`);
                  return 'The proof is ready.';
                });
            }}
          >
            <Field label="At least" error={text && !sum ? 'Enter an amount, such as 500.' : undefined}>
              {(p) => <input {...p} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
            <Field label="To this account" error={to && !verifier ? 'This is not an address.' : undefined}>
              {(p) => <input {...p} spellCheck={false} autoComplete="off" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} />}
            </Field>
            <button type="submit" className="quiet" disabled={task.busy || !sum || !verifier}>
              Prove it
            </button>
          </form>
          {link && (
            <p>
              Send them this page: <a href={link}>{new URL(link, location.href).href}</a>
            </p>
          )}
        </div>
      </section>
      <section className="ruled">
        <h2>Show someone your line</h2>
        <div>
          <AddReader orders={mine} line={line} setLine={setLine} reader={sameLine ? reader : ''} setReader={setReader} wallet={wallet} task={task} act={act} />
        </div>
      </section>
    </>
  );
}
