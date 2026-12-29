import { useId, type ReactNode } from 'react';
import { NETWORK } from './chain/config';
import { useSession, type Task } from './session';

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="field" data-error={!!error}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {note && (
        <p className="note" id={`${id}-note`}>
          {note}
        </p>
      )}
    </div>
  );
}

/** What is happening, in one place, read out by a screen reader. */
export function Progress({ task }: { task: Task }) {
  return (
    <p className="progress" role="status" data-kind={task.error ? 'error' : task.doing ? 'doing' : 'done'}>
      {task.error ?? task.doing ?? task.done ?? ''}
    </p>
  );
}

export type Reading = { error?: string; loading: boolean; lastSuccess?: number; stale: boolean; reload(): void };
export function ReadStatus({ reading }: { reading: Reading }) {
  return <div className="read-status" data-stale={reading.stale} aria-live="polite">
    <p>{reading.error ? `Refresh failed: ${reading.error} ` : reading.loading ? 'Refreshing… ' : ''}
      {reading.lastSuccess && <>Last successful reading: <time dateTime={new Date(reading.lastSuccess).toISOString()}>{new Date(reading.lastSuccess).toLocaleTimeString()}</time>. </>}
      {reading.stale && 'This reading is stale. Refresh it before acting.'}</p>
    <button type="button" className="link" disabled={reading.loading} onClick={reading.reload}>Refresh now</button>
  </div>;
}

export function ConnectButtons() {
  const { choices, connectTo, error, connecting } = useSession();
  return (
    <div className="connect">
      {choices.length === 0 ? (
        <p>No browser wallet was found. Install one, such as MetaMask or Rabby, and reload this page.</p>
      ) : (
        choices.map((c) => (
          <button key={c.id} type="button" disabled={connecting} onClick={() => void connectTo(c)}>
            Connect {c.name}
          </button>
        ))
      )}
      {connecting && <p aria-live="polite">Waiting for the wallet connection…</p>}
      {error && (
        <p className="progress" role="status" data-kind="error">
          {error}
        </p>
      )}
    </div>
  );
}

export function NeedsWallet({ children }: { children: ReactNode }) {
  const { wallet } = useSession();
  if (wallet) return children;
  return (
    <section className="ruled">
      <h2>Connect a wallet</h2>
      <div>
        <p>This page works with your own account on {NETWORK}. Amounts are encrypted and opened in this browser.</p>
        <ConnectButtons />
      </div>
    </section>
  );
}
