import type { Address, Hex } from 'viem';
import type { Wallet } from './wallet';
import { scopedClient } from './wallet-scope';

/** Everything the page needs from the confidential side of the network. */
export interface Fhe {
  /** Encrypt amounts so that only `user` can hand them to the contract. */
  encrypt(user: Address, amounts: bigint[]): Promise<{ handles: Hex[]; proof: Hex }>;
  /** Decrypt for the connected account. The wallet is asked for a signature the first time. */
  open(items: Array<{ handle: Hex; contract: Address }>): Promise<Map<Hex, bigint | boolean>>;
  /** Decrypt a yes or no the contract made public, with the proof the contract checks. */
  openPublic(handle: Hex): Promise<{ value: boolean; proof: Hex }>;
}

const cached = scopedClient<Fhe>();

/** The encryption library is several megabytes, so it is only fetched when someone is about to use it. */
export function fheFor(wallet: Wallet | undefined): Promise<Fhe> {
  return cached(wallet, () => import('./fhe-zama').then((m) => m.connect(wallet)));
}
