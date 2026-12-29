type Scope = { provider: object; address: string };

export function sameWallet(a: Scope | undefined, b: Scope | undefined): boolean {
  return !!a && !!b && a.provider === b.provider && a.address.toLowerCase() === b.address.toLowerCase();
}

/** Rechecked before every unsigned step; a previous hash remains valid after this scope changes. */
export function activeScope<T extends Scope>() {
  let current: T | undefined;
  return {
    get: () => current,
    set(wallet: T | undefined) { current = wallet; },
    assert(wallet: T) {
      if (current !== wallet || !sameWallet(current, wallet)) throw new Error('The connected wallet changed. Earlier submitted transactions remain tracked; review this account before starting the next step.');
    },
  };
}

/** Account events are optional; check the selected shared account without opening a prompt. */
export async function checkSelectedAccount<T extends Scope>(wallet: T, active: { assert(wallet: T): void }, read: () => Promise<readonly string[]>) {
  active.assert(wallet);
  const [account] = await read();
  active.assert(wallet);
  if (account?.toLowerCase() !== wallet.address.toLowerCase()) throw new Error('The wallet now shares a different account or no account. Reconnect or reload before starting the next step. Earlier submitted transactions remain tracked.');
}

/** A client is bound to its provider and account; never lend it to another connection. */
export function scopedClient<T>() {
  const providers = new WeakMap<object, Map<string, Promise<T>>>();
  const publicScope = {};
  return (wallet: Scope | undefined, load: () => Promise<T>): Promise<T> => {
    const provider = wallet?.provider ?? publicScope;
    let accounts = providers.get(provider);
    if (!accounts) { accounts = new Map(); providers.set(provider, accounts); }
    const account = wallet?.address.toLowerCase() ?? 'public';
    let client = accounts.get(account);
    if (!client) {
      client = load();
      accounts.set(account, client);
      const pending = client;
      client.catch(() => { if (accounts.get(account) === pending) accounts.delete(account); });
    }
    return client;
  };
}
