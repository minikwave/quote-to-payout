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

export function asWallet(provider: EIP1193Provider, address: string): Wallet {
  const account = getAddress(address);
  return { address: account, provider, client: createWalletClient({ account, chain: CHAIN, transport: custom(provider) }) };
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
    if ((e as { code?: number }).code !== 4902) throw e;
    await provider.request({
      method: 'wallet_addEthereumChain',
      params: [{ chainId, chainName: CHAIN.name, nativeCurrency: CHAIN.nativeCurrency, rpcUrls: [...CHAIN.rpcUrls.default.http], blockExplorerUrls: EXPLORER ? [EXPLORER] : undefined }],
    });
  }
}
