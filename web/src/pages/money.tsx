import { useState } from 'react';
import { formatEther } from 'viem';
import { allow, makePrivate, mint } from '../chain/actions';
import { FAUCET, LOCAL } from '../chain/config';
import { fheFor } from '../chain/fhe';
import { readMoney } from '../chain/reads';
import type { Wallet } from '../chain/wallet';
import { amount, day, money } from '../format';
import { Field, NeedsWallet, Progress, ReadStatus } from '../parts';
import { useLoad, useSession, useTask } from '../session';

const DAYS = 30;

export function MoneyPage() {
  const { wallet } = useSession();
  return (
    <main className="narrow">
      <h1>Test money</h1>
      <p className="lead">Three steps to pay with. Nothing here has any value.</p>
      <NeedsWallet>{wallet && <Steps wallet={wallet} key={wallet.address} />}</NeedsWallet>
    </main>
  );
}

function Steps({ wallet }: { wallet: Wallet }) {
  const reading = useLoad(() => readMoney(wallet.address), [wallet.address]);
  const { value: m, error, reload } = reading;
  const work = useTask();
  const task = { ...work, busy: work.busy || reading.loading || reading.stale };
  const [text, setText] = useState('10,000');
  const [balance, setBalance] = useState<{ handle: string; units: bigint }>();
  const units = amount(text);
  const opened = m && balance && balance.handle === m.sealed ? balance.units : undefined;
  if (!m) return <><p role="status">{error ?? 'Looking at your account…'}</p>{error && <ReadStatus reading={reading} />}</>;
  const then = async (work: Promise<unknown>, done: string) => {
    await work;
    reload();
    return done;
  };
  return (
    <>
      {m.gas === 0n && (
        <p className="warning">
          This account has no test BNB, so it cannot pay fees.{' '}
          {!LOCAL && (
            <a href={FAUCET} target="_blank" rel="noreferrer">
              Get some from the BNB Chain faucet
            </a>
          )}
        </p>
      )}
      <Progress task={task} />
      <ReadStatus reading={reading} />
      <section className="ruled">
        <h2>1. Get test USDC</h2>
        <div>
          <p>
            You have <strong>{money(m.open)}</strong> in public test USDC and {Number(formatEther(m.gas)).toFixed(3)} test BNB for fees.
          </p>
          <button type="button" disabled={task.busy} onClick={() => void task.run('Waiting for 10,000 test USDC…', () => then(mint(wallet, 10_000_000_000n), 'You have 10,000 more test USDC.'))}>
            Get 10,000 test USDC
          </button>
        </div>
      </section>
      <section className="ruled">
        <h2>2. Make it private</h2>
        <div>
          <p>
            {m.sealed === null ? 'You have no private balance yet.' : opened === undefined ? 'You have a private balance. Only you can open it.' : <>Your private balance is <strong>{money(opened)}</strong>.</>}
            {m.sealed !== null && opened === undefined && (
              <>
                {' '}
                <button
                  type="button"
                  className="link"
                  disabled={task.busy}
                  onClick={() =>
                    void task.run('Opening your balance. The wallet asks for a signature, not a payment…', async () => {
                      const handle = m.sealed!;
                      const values = await (await fheFor(wallet)).open([{ handle, contract: m.token }]);
                      setBalance({ handle, units: values.get(handle) as bigint });
                    })
                  }
                >
                  Open it
                </button>
              </>
            )}
          </p>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (units) void task.run('Making it private. That can take two transactions…', () => then(makePrivate(wallet, units, m.allowance), `${money(units)} is private now.`));
            }}
          >
            <Field label="Amount" hint="This amount is public. What you do with it afterwards is not." error={units === null || units === 0n ? 'Enter an amount, such as 2,500.' : units > m.open ? 'That is more than your public test USDC.' : undefined}>
              {(p) => <input {...p} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} />}
            </Field>
            <button type="submit" disabled={task.busy || !units || units > m.open}>
              Make it private
            </button>
          </form>
        </div>
      </section>
      <section className="ruled">
        <h2>3. Let the contract pay from it</h2>
        <div>
          <p>{m.allowed ? 'Quote to Payout may move your private test USDC when you, or an agent with a budget from you, tell it to.' : 'Quote to Payout never holds your money. It moves it straight from you to the person you pay, and needs your permission for that.'}</p>
          {m.allowed ? (
            <button type="button" className="quiet" disabled={task.busy} onClick={() => void task.run('Taking the permission back…', () => then(allow(wallet, 0), 'The contract can no longer move your money.'))}>
              Take the permission back
            </button>
          ) : (
            <button
              type="button"
              disabled={task.busy}
              onClick={() => {
                const until = Math.floor(Date.now() / 1000) + DAYS * 86_400;
                void task.run('Giving the permission…', () => then(allow(wallet, until), `Allowed until ${day(until)}.`));
              }}
            >
              Allow it for {DAYS} days
            </button>
          )}
        </div>
      </section>
      {m.sealed !== null && m.allowed && (
        <p className="actions">
          <a className="button" href="#/new">
            Open a run
          </a>
        </p>
      )}
    </>
  );
}
