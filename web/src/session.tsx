import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { declined, inWords } from './chain/actions';
import { activeWallet, asWallet, connect, known, wallets, watchWallets, type Wallet, type WalletChoice } from './chain/wallet';
import { transactions } from './chain/transactions';
import { sentSoFar } from './chain/transaction-journal';

type Session = {
  wallet: Wallet | undefined;
  choices: WalletChoice[];
  connectTo(choice: WalletChoice): Promise<void>;
  error: string | undefined;
  connecting: boolean;
};
const Context = createContext<Session | undefined>(undefined);
const LAST = 'q2p.wallet';

export function SessionProvider({ children }: { children: ReactNode }) {
  const choices = useSyncExternalStore(watchWallets, wallets);
  const [wallet, setWallet] = useState<Wallet>();
  const [error, setError] = useState<string>();
  const [connecting, setConnecting] = useState(false);
  const connection = useRef(0);
  const connected = useRef<Wallet | undefined>(undefined);
  const adopt = useCallback((next: Wallet | undefined) => {
    connected.current = next;
    activeWallet.set(next);
    setWallet(next);
  }, []);

  // Come back to the wallet used last time, if it still shares an account. Nothing pops up.
  useEffect(() => {
    if (wallet) return;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST);
    } catch {
      /* private window */
    }
    const choice = choices.find((c) => c.name === last);
    const generation = connection.current;
    let current = true;
    if (choice) known(choice).then((w) => { if (current && generation === connection.current && w && !connected.current) adopt(w); }, () => undefined);
    return () => { current = false; };
  }, [choices, wallet, adopt]);

  useEffect(() => {
    if (!wallet) return;
    const changed = (accounts: readonly string[]) => {
      // A wallet also says this when the account stayed the same. Then nothing on the page should start over.
      if (accounts[0]?.toLowerCase() !== wallet.address.toLowerCase()) {
        connection.current++;
        setConnecting(false);
        adopt(accounts[0] ? asWallet(wallet.provider, accounts[0]) : undefined);
      }
    };
    wallet.provider.on?.('accountsChanged', changed);
    return () => wallet.provider.removeListener?.('accountsChanged', changed);
  }, [wallet, adopt]);

  const connectTo = useCallback(async (choice: WalletChoice) => {
    const generation = ++connection.current;
    activeWallet.set(undefined);
    setConnecting(true);
    setError(undefined);
    try {
      const next = await connect(choice);
      if (generation !== connection.current) return;
      adopt(next);
      try {
        localStorage.setItem(LAST, choice.name);
      } catch {
        /* private window */
      }
    } catch (e) {
      if (generation === connection.current) { activeWallet.set(connected.current); setError(inWords(e)); }
    } finally { if (generation === connection.current) setConnecting(false); }
  }, [adopt]);

  const value = useMemo(() => ({ wallet, choices, connectTo, error, connecting }), [wallet, choices, connectTo, error, connecting]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): Session {
  const s = useContext(Context);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

/** One thing at a time: what is running, what went wrong, what was done. */
export function useTask() {
  const { connecting } = useSession();
  const [state, setState] = useState<{ doing?: string; error?: string; done?: string }>({});
  const [sentAt, setSentAt] = useState(0);
  const journal = useSyncExternalStore(transactions.subscribe, transactions.getSnapshot);
  const run = useCallback(async (doing: string, work: () => Promise<string | void>) => {
    let operation: string | undefined;
    try {
      operation = transactions.begin();
      setState({ doing });
      const done = await work();
      transactions.finish(operation, true);
      setState(done ? { done } : {});
      return true;
    } catch (e) {
      if (operation) transactions.finish(operation, false);
      const sent = transactions.getSnapshot().transactions.filter((t) => t.operation === operation);
      setState({ error: sent.length || declined(e) ? `${inWords(e)} ${sentSoFar(sent)}` : inWords(e) });
      return false;
    } finally {
      if (transactions.getSnapshot().transactions.some((t) => t.operation === operation)) setSentAt(Date.now());
      if (operation) window.dispatchEvent(new Event('q2p:transactions-checked'));
    }
  }, []);
  return { ...state, busy: state.doing !== undefined || journal.active !== undefined || connecting, sentAt, run };
}
export type Task = ReturnType<typeof useTask>;

/** The same for a page that shows a reading. It also waits while the reading is old, or does not know yet what was just sent. */
export function useTaskOn(reading: { stale: boolean; lastSuccess?: number }): Task {
  const task = useTask();
  return { ...task, busy: task.busy || reading.stale || task.sentAt > (reading.lastSuccess ?? 0) };
}

/** Others act on the same runs and accounts. Reads again now and then while someone is looking. */
export function useRefresh({ loading, reload }: { loading: boolean; reload(): void }) {
  useEffect(() => {
    const refresh = () => { if (!loading && document.visibilityState === 'visible') reload(); };
    const t = setInterval(refresh, 12_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); };
  }, [reload, loading]);
}

/** Load something for a page and load it again on request. */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<{ deps: readonly unknown[]; value?: T; error?: string; loading: boolean; lastSuccess?: number }>({ deps, loading: true });
  const [round, setRound] = useState(0);
  const [now, setNow] = useState(Date.now);
  const matches = (other: readonly unknown[]) => deps.length === other.length && deps.every((d, i) => Object.is(d, other[i]));
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 15_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, []);
  useEffect(() => {
    const refresh = () => setRound((r) => r + 1);
    window.addEventListener('q2p:transactions-checked', refresh);
    return () => window.removeEventListener('q2p:transactions-checked', refresh);
  }, []);
  useEffect(() => {
    let current = true;
    setState((old) => matches(old.deps) ? { ...old, loading: true } : { deps, loading: true });
    Promise.resolve().then(load).then(
      (value) => current && setState({ deps, value, loading: false, lastSuccess: Date.now() }),
      (e) => current && setState((old) => ({ ...old, loading: false, error: inWords(e) })),
    );
    return () => {
      current = false;
    };
    // The caller lists what `load` depends on.
  }, [...deps, round]);
  const visible = matches(state.deps) ? state : { loading: true, value: undefined, error: undefined, lastSuccess: undefined };
  return { ...visible, stale: visible.value !== undefined && (!!visible.error || now - (visible.lastSuccess ?? 0) > 30_000), reload: useCallback(() => setRound((r) => r + 1), []) };
}
