import { useState } from 'react';
import { keccak256, stringToBytes, zeroHash, type Address, type Hex } from 'viem';
import { openRun } from '../chain/actions';
import { MAX_ORDERS } from '../chain/config';
import { readMoney } from '../chain/reads';
import type { Wallet } from '../chain/wallet';
import { address, amount, money, nameOf, remember, same } from '../format';
import { Field, NeedsWallet, Progress } from '../parts';
import { useLoad, useSession, useTask } from '../session';
import { checkNewRunAmounts, MAX_AMOUNT_UNITS } from '../totals';

type Row = { key: number; to: string; name: string; text: string };
let next = 1;
const blank = (): Row => ({ key: next++, to: '', name: '', text: '' });
const inTwoWeeks = () => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

export function NewRunPage() {
  const { wallet } = useSession();
  return (
    <main className="narrow">
      <h1>Open a run</h1>
      <p className="lead">Write down what each person has to receive. The amounts are encrypted here, before anything is sent, and only you and that person can open them.</p>
      <NeedsWallet>{wallet && <Form wallet={wallet} key={wallet.address} />}</NeedsWallet>
    </main>
  );
}

function Form({ wallet }: { wallet: Wallet }) {
  const [rows, setRows] = useState<Row[]>(() => [blank(), blank()]);
  const [due, setDue] = useState(inTwoWeeks);
  const [reference, setReference] = useState<{ label: string; hash: Hex }>({ label: '', hash: zeroHash });
  const [tried, setTried] = useState(false);
  const task = useTask();
  const { value: m } = useLoad(() => readMoney(wallet.address), [wallet.address]);

  const used = rows.filter((r) => r.to.trim() || r.text.trim());
  const checked = rows.map((r) => {
    const empty = !r.to.trim() && !r.text.trim();
    const to = address(r.to);
    return {
      to: empty ? undefined : !to ? 'This is not an address. It starts with 0x and has 42 characters.' : same(to, wallet.address) ? 'You cannot pay yourself.' : undefined,
      text: empty ? undefined : amount(r.text) ? undefined : 'Enter an amount, such as 1,250.50.',
    };
  });
  // Until the end of the chosen day, where the person is.
  const dueAt = Math.floor(new Date(`${due}T23:59:59`).getTime() / 1000);
  const dueError = !Number.isFinite(dueAt) || dueAt * 1000 <= Date.now() ? 'Choose a day that is still to come.' : undefined;
  const total = checkNewRunAmounts(used.map((r) => amount(r.text)));
  const totalError = total.exceedsLimit ? `A run can total up to ${money(MAX_AMOUNT_UNITS)}. Reduce the amounts or split them into separate runs.` : undefined;
  const ok = total.reason === null && checked.every((c) => !c.to && !c.text) && !dueError;
  const set = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (!ok) return;
        for (const r of used) remember(r.to.trim(), r.name);
        void task.run('Encrypting the amounts in this browser, then opening the run. The first time can take half a minute…', async () => {
          const id = await openRun(wallet, used.map((r) => ({ to: address(r.to) as Address, amount: amount(r.text)! })), dueAt, reference.hash);
          location.hash = `#/run/${id}`;
        });
      }}
      noValidate
    >
      {m && (!m.allowed || m.sealed === null) && (
        <p className="warning">
          You can open a run now, but not pay it yet. <a href="#/money">Set up test money first</a>
        </p>
      )}
      <section className="ruled">
        <h2>Who gets what</h2>
        <div>
          {rows.map((r, i) => (
            <fieldset key={r.key} className="row">
              <legend>Line {i + 1}</legend>
              <Field label="Address" error={tried ? checked[i]!.to : undefined}>
                {(p) => <input {...p} value={r.to} spellCheck={false} autoComplete="off" placeholder="0x…" onChange={(e) => set(r.key, { to: e.target.value, name: r.name || nameOf(e.target.value.trim()) || '' })} />}
              </Field>
              <Field label="Name, for you only">{(p) => <input {...p} value={r.name} autoComplete="off" onChange={(e) => set(r.key, { name: e.target.value })} />}</Field>
              <Field label="Amount" error={tried ? checked[i]!.text : undefined}>
                {(p) => <input {...p} inputMode="decimal" value={r.text} autoComplete="off" onChange={(e) => set(r.key, { text: e.target.value })} />}
              </Field>
              {rows.length > 1 && (
                <button type="button" className="link" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                  Remove line {i + 1}
                </button>
              )}
            </fieldset>
          ))}
          <p className="actions">
            <button type="button" className="quiet" disabled={rows.length >= MAX_ORDERS} onClick={() => setRows((all) => [...all, blank()])}>
              Add a line
            </button>
            <span>
              {used.length} {used.length === 1 ? 'line' : 'lines'}, {money(total.lineSum)} in valid amounts entered. Names stay in this browser.
            </span>
          </p>
          {totalError && <p id="run-total-error" className="warning" role="status">{totalError}</p>}
        </div>
      </section>
      <section className="ruled">
        <h2>Terms</h2>
        <div className="pair">
          <Field label="Due" hint="From the next day on, a payee can ask for the public answer." error={tried ? dueError : undefined}>
            {(p) => <input {...p} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
          </Field>
          <Field label="What this pays for" hint={reference.hash === zeroHash ? 'Optional. Only a fingerprint of the text goes on chain.' : `Fingerprint ${reference.hash.slice(0, 10)}…${reference.hash.slice(-6)}`}>
            {(p) => <input {...p} value={reference.label} autoComplete="off" placeholder="Invoices of January" onChange={(e) => setReference({ label: e.target.value, hash: e.target.value.trim() ? keccak256(stringToBytes(e.target.value.trim())) : zeroHash })} />}
          </Field>
        </div>
      </section>
      <Progress task={task} />
      {tried && used.length === 0 && (
        <p className="progress" data-kind="error" role="status">
          Fill in at least one line.
        </p>
      )}
      <p className="actions">
        <button type="submit" disabled={task.busy || !!totalError} aria-describedby={totalError ? 'run-total-error' : undefined}>
          Encrypt and open the run
        </button>
      </p>
    </form>
  );
}
