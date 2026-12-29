import '@fontsource-variable/archivo/standard.css';
import './styles.css';
import { StrictMode, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { CONTRACT, NETWORK, REPOSITORY } from './chain/config';
import { short } from './format';
import { Home } from './pages/home';
import { MoneyPage } from './pages/money';
import { NewRunPage } from './pages/new-run';
import { ProofPage } from './pages/proof';
import { RunPage } from './pages/run';
import { RunsPage } from './pages/runs';
import { SessionProvider, useSession } from './session';
import { TransactionHistory, UnansweredNotice } from './transaction-history';

const onHash = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

function page(hash: string): ReactNode {
  const [, name, id] = hash.replace(/^#/, '').split('/');
  if (!name || !CONTRACT) return <Home />;
  if (name === 'money') return <MoneyPage />;
  if (name === 'new') return <NewRunPage />;
  if (name === 'runs') return <RunsPage />;
  if (id && /^\d{1,9}$/.test(id)) {
    if (name === 'run') return <RunPage id={BigInt(id)} key={id} />;
    if (name === 'proof') return <ProofPage id={BigInt(id)} key={id} />;
  }
  return (
    <main className="narrow">
      <h1>There is nothing here</h1>
      <p>
        <a href="#/">Go to the start</a>
      </p>
    </main>
  );
}

function App() {
  const hash = useSyncExternalStore(onHash, () => location.hash);
  const { wallet } = useSession();
  useEffect(() => {
    // Newer browsers return a promise here, which must not become the cleanup.
    void window.scrollTo(0, 0);
  }, [hash]);
  const link = (to: string, text: string) => (
    <a href={to} aria-current={hash === to ? 'page' : undefined}>
      {text}
    </a>
  );
  return (
    <>
      <header className="top">
        <a className="brand" href="#/">
          Quote to Payout
        </a>
        {CONTRACT ? (
          <nav aria-label="Main">
            {link('#/runs', 'Runs')}
            {link('#/new', 'Open a run')}
            {link('#/money', 'Test money')}
          </nav>
        ) : (
          <p className="net">Recorded example</p>
        )}
        {CONTRACT && <p className="net">{wallet ? `${short(wallet.address)} on ${NETWORK}` : NETWORK.replace(/^a l/, 'L')}</p>}
      </header>
      <UnansweredNotice />
      {page(hash)}
      {/^#\/./.test(hash) && <TransactionHistory />}
      <footer className="bottom">
        <p>Test network only. The contract holds no money, has no owner and takes no fee. It has not been audited.</p>
        <p>
          Made by the NXTN Engine team, which also runs NEXTON. <a href={REPOSITORY}>Source code</a>, <a href={`${REPOSITORY}/blob/main/docs/PRIVACY.md`}>what stays encrypted</a>, <a href={`${REPOSITORY}/blob/main/docs/MAINNET.md`}>what is missing before real money</a>.
        </p>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionProvider>
      <App />
    </SessionProvider>
  </StrictMode>,
);
