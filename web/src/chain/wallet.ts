import { createWalletClient, custom, getAddress, numberToHex, type Account, type Address, type Chain, type CustomTransport, type EIP1193Provider, type WalletClient } from 'viem';
import { CHAIN, EXPLORER } from './config';

export type Wallet = { address: Address; provider: EIP1193Provider; client: WalletClient<CustomTransport, Chain, Account> };
export type WalletChoice = { id: string; name: string; icon?: string; provider: EIP1193Provider };

const found = new Map<string, WalletChoice>();
const listeners = new Set<() => void>();
let snapshot: WalletChoice[] = [];

/** Wallet extensions announce themselves (EIP-6963). An older one may only set window.ethereum. */
export function watchWallets(onChange: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('eip6963:announceProvider', announced as EventListener);
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) window.removeEventListener('eip6963:announceProvider', announced as EventListener);
  };
}

function announced(e: CustomEvent<{ info: { uuid: string; name: string; icon?: string }; provider: EIP1193Provider }>) {
  const { info, provider } = e.detail;
  found.set(info.uuid, { id: info.uuid, name: info.name, icon: info.icon, provider });
  snapshot = [...found.values()];
  for (const l of listeners) l();
}

export function wallets(): WalletChoice[] {
  const injected = (window as { ethereum?: EIP1193Provider }).ethereum;
  if (snapshot.length === 0 && injected) snapshot = [{ id: 'injected', name: 'Browser wallet', provider: injected }];
  return snapshot;
}

export function asWallet(raw: EIP1193Provider, address: string): Wallet {
  const account = getAddress(address);
  const provider = askingAgain(raw);
  return { address: account, provider, client: createWalletClient({ account, chain: CHAIN, transport: custom(provider) }) };
}

/** The error code a wallet gave. Some mobile wallets put it one level down. */
function codeOf(e: unknown): number | undefined {
  const err = e as { code?: number; data?: { originalError?: { code?: number } } } | undefined;
  return err?.data?.originalError?.code ?? err?.code;
}

const wrapped = new WeakMap<EIP1193Provider, EIP1193Provider>();
const USES_THE_ACCOUNT = ['eth_sendTransaction', 'eth_signTypedData_v4', 'personal_sign'];

/**
 * MetaMask shares an account network by network. If this page had to add the network, the account is not shared there yet:
 * MetaMask still lists it, but refuses to use it with 4100 and opens no window. Asking for the account once more settles that.
 */
function askingAgain(provider: EIP1193Provider): EIP1193Provider {
  const existing = wrapped.get(provider);
  if (existing) return existing;
  const plain = provider as unknown as { request(call: { method: string; params?: unknown }): Promise<unknown> };
  const asking = {
    async request(call: { method: string; params?: unknown }) {
      try {
        return await plain.request(call);
      } catch (e) {
        if (codeOf(e) !== 4100 || !USES_THE_ACCOUNT.includes(call.method)) throw e;
        await plain.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
        return plain.request(call);
      }
    },
    on: provider.on?.bind(provider),
    removeListener: provider.removeListener?.bind(provider),
  } as unknown as EIP1193Provider;
  wrapped.set(provider, asking).set(asking, asking);
  return asking;
}

export async function connect(choice: WalletChoice): Promise<Wallet> {
  const [address] = await choice.provider.request({ method: 'eth_requestAccounts' });
  if (!address) throw new Error('The wallet shared no account.');
  await useOurChain(choice.provider);
  return asWallet(choice.provider, address);
}

/** The accounts a wallet already shares with this page, without asking. */
export async function known(choice: WalletChoice): Promise<Wallet | undefined> {
  const [address] = await choice.provider.request({ method: 'eth_accounts' });
  return address ? asWallet(choice.provider, address) : undefined;
}

export async function onOurChain(provider: EIP1193Provider): Promise<boolean> {
  return Number(await provider.request({ method: 'eth_chainId' })) === CHAIN.id;
}

export async function useOurChain(provider: EIP1193Provider): Promise<void> {
  if (await onOurChain(provider)) return;
  const chainId = numberToHex(CHAIN.id);
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  } catch (e) {
    // 4902: the wallet does not know this network yet.
    if (codeOf(e) !== 4902) throw e;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [{ chainId, chainName: CHAIN.name, nativeCurrency: CHAIN.nativeCurrency, rpcUrls: [...CHAIN.rpcUrls.default.http], blockExplorerUrls: EXPLORER ? [EXPLORER] : undefined }],
    });
    // A wallet may add a network and stay on the old one.
    if (!(await onOurChain(provider))) await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] });
  }
}
