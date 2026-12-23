import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { inWords } from './chain/actions';
import { asWallet, connect, known, wallets, watchWallets, type Wallet, type WalletChoice } from './chain/wallet';

type Session = {
  wallet: Wallet | undefined;
  choices: WalletChoice[];
  connectTo(choice: WalletChoice): Promise<void>;
  error: string | undefined;
};
const Context = createContext<Session | undefined>(undefined);
const LAST = 'q2p.wallet';

export function SessionProvider({ children }: { children: ReactNode }) {
  const choices = useSyncExternalStore(watchWallets, wallets);
  const [wallet, setWallet] = useState<Wallet>();
  const [error, setError] = useState<string>();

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
    if (choice) known(choice).then((w) => w && setWallet((old) => old ?? w), () => undefined);
  }, [choices, wallet]);

  useEffect(() => {
    if (!wallet) return;
    const changed = (accounts: readonly string[]) => {
      // A wallet also says this when the account stayed the same. Then nothing on the page should start over.
      if (accounts[0]?.toLowerCase() !== wallet.address.toLowerCase()) setWallet(accounts[0] ? asWallet(wallet.provider, accounts[0]) : undefined);
    };
    wallet.provider.on?.('accountsChanged', changed);
    return () => wallet.provider.removeListener?.('accountsChanged', changed);
  }, [wallet]);

  const connectTo = useCallback(async (choice: WalletChoice) => {
    setError(undefined);
    try {
      setWallet(await connect(choice));
      try {
        localStorage.setItem(LAST, choice.name);
      } catch {
        /* private window */
      }
    } catch (e) {
      setError(inWords(e));
    }
  }, []);

  const value = useMemo(() => ({ wallet, choices, connectTo, error }), [wallet, choices, connectTo, error]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): Session {
  const s = useContext(Context);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

/** One thing at a time: what is running, what went wrong, what was done. */
export function useTask() {
  const [state, setState] = useState<{ doing?: string; error?: string; done?: string }>({});
  const run = useCallback(async (doing: string, work: () => Promise<string | void>) => {
    setState({ doing });
    try {
      const done = await work();
      setState(done ? { done } : {});
      return true;
    } catch (e) {
      setState({ error: inWords(e) });
      return false;
    }
  }, []);
  return { ...state, busy: state.doing !== undefined, run };
}
export type Task = ReturnType<typeof useTask>;

/** Load something for a page and load it again on request. */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (value) => current && setState({ value }),
      (e) => current && setState((old) => ({ ...old, error: inWords(e) })),
    );
    return () => {
      current = false;
    };
    // The caller lists what `load` depends on.
  }, [...deps, round]);
  return { ...state, reload: useCallback(() => setRound((r) => r + 1), []) };
}
