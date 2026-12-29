import { useState } from 'react';
import { CONTRACT } from '../chain/config';
import { fheFor } from '../chain/fhe';
import { readProof } from '../chain/reads';
import type { Wallet } from '../chain/wallet';
import { sameWallet } from '../chain/wallet-scope';
import { moment, money, nameOf, same, short } from '../format';
import { ConnectButtons, FirstReading, Progress } from '../parts';
import { useLoad, useSession, useTask } from '../session';

export function ProofPage({ id }: { id: bigint }) {
  const { wallet } = useSession();
  const reading = useLoad(() => readProof(id), [id]);
  const p = reading.value;
  const [opened, setOpened] = useState<{ wallet: Wallet; proof: bigint; value: boolean }>();
  const task = useTask();
  if (p === undefined) return <main className="narrow"><FirstReading reading={reading} doing="Reading the proof…" /></main>;
  if (p === null) return <main className="narrow"><h1>There is no proof {String(id)}</h1></main>;
  const mayOpen = same(wallet?.address, p.verifier) || same(wallet?.address, p.payee);
  const answer = mayOpen && opened?.proof === id && sameWallet(opened.wallet, wallet) ? opened.value : undefined;
  return (
    <main className="narrow">
      <h1>
        “I was paid at least {money(p.threshold)}”
      </h1>
      <p className="lead">
        Said by {nameOf(p.payee) ?? short(p.payee)}, about {p.lines} {p.lines === 1 ? 'payment line' : 'payment lines'}, on {moment(p.provedAt)}. Only they and {short(p.verifier)} can open the answer.
      </p>
      <section className="stub alone" data-tone={answer === undefined ? 'none' : answer ? 'yes' : 'no'}>
        <div>
          <p className="label">Is it true?</p>
          <p className="word">{answer === undefined ? <span className="tint" role="img" aria-label="sealed" /> : answer ? 'Yes' : 'No'}</p>
        </div>
        {!wallet ? (
          <ConnectButtons />
        ) : mayOpen ? (
          answer === undefined && (
            <button
              type="button"
              disabled={task.busy}
              onClick={() =>
                void task.run('Opening the answer. The wallet asks for a signature, not a payment…', async () => {
                  const values = await (await fheFor(wallet)).open([{ handle: p.handle, contract: CONTRACT! }]);
                  setOpened({ wallet, proof: id, value: values.get(p.handle) as boolean });
                })
              }
            >
              Open the answer
            </button>
          )
        ) : (
          <p className="when">This account cannot open it. Connect {short(p.verifier)}.</p>
        )}
      </section>
      <Progress task={task} />
      <section className="ruled">
        <h2>Who paid</h2>
        <div>
          <ul>
            {p.paidBy.map((x) => (
              <li key={String(x.run)}>
                {nameOf(x.payer) ?? short(x.payer)}, {x.lines === 1 ? 'one line' : `${x.lines} lines`} on <a href={`#/run/${x.run}`}>run {String(x.run)}</a>
              </li>
            ))}
          </ul>
          <p>Check that you know who is behind {p.paidBy.length === 1 ? 'this account' : 'these accounts'}. The answer says how much arrived from there, and anybody can pay themselves from a second account.</p>
        </div>
      </section>
    </main>
  );
}
