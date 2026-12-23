import type { Address } from 'viem';
import { bscTestnet } from 'viem/chains';
import deployment from '../deployment.json';

/** `local` runs against scripts/local-chain.mjs, a twin of BNB Smart Chain testnet. Everything else is the testnet itself. */
export const LOCAL = import.meta.env.VITE_NETWORK === 'local';

/** scripts/testnet.mjs writes it down. Until then the page shows the recorded run and says so. */
export const CONTRACT = (import.meta.env.VITE_CONTRACT || deployment.contract || undefined) as Address | undefined;
/** A run on that contract that anybody can look at. */
export const EXAMPLE_RUN: number | null = LOCAL ? null : deployment.exampleRun;

export const RPC_URL: string = LOCAL ? 'http://127.0.0.1:8545' : import.meta.env.VITE_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
export const CHAIN = { ...bscTestnet, rpcUrls: { default: { http: [RPC_URL] } } };
export const NETWORK = LOCAL ? 'a local copy of BNB Smart Chain testnet' : 'BNB Smart Chain testnet';

export const EXPLORER = LOCAL ? undefined : 'https://testnet.bscscan.com';
export const FAUCET = 'https://www.bnbchain.org/en/testnet-faucet';
export const REPOSITORY = 'https://github.com/minikwave/quote-to-payout';

/** What the contract allows, so a form can say so before a wallet does. */
export const MAX_ORDERS = 20;
export const MAX_PAID_AT_ONCE = 6;
export const MAX_VIEWERS = 3;
