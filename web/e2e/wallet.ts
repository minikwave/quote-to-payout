import type { Page } from '@playwright/test';

/** The public test accounts of a Hardhat node, in the order it prints them. */
export const PEOPLE = {
  payer: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
  mara: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
  ines: '0x90F79bf6EB2c4f870365E785982E1f101E93b906',
  agent: '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65',
  auditor: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
  outsider: '0x976EA74026E726554dB657fA54763abd0C3a0aa9',
} as const;
export type Person = keyof typeof PEOPLE;

/**
 * A browser wallet with one account, unlocked on the local node. It announces itself the way extensions do.
 * `newHere`: it has never seen the network. Like MetaMask 13.61, it adds it on request and then refuses to use the
 * account there until it is asked for the account again. `no` is someone who declines that.
 */
export async function actAs(page: Page, who: Person, newHere?: 'yes' | 'no') {
  await page.addInitScript(
    ({ account, newHere }) => {
      const refuse = (code: number, message: string) => Promise.reject(Object.assign(new Error(message), { code }));
      let onNetwork = !newHere;
      let shared = !newHere;
      const provider = {
        async request({ method, params }: { method: string; params?: unknown[] }) {
          if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
          if (method === 'eth_chainId' && !onNetwork) return '0x1';
          if (method === 'wallet_switchEthereumChain' && !onNetwork) return refuse(4902, 'Unrecognized chain ID');
          if (method === 'wallet_addEthereumChain') return (onNetwork = true), null;
          if (method === 'wallet_requestPermissions') return newHere === 'no' ? refuse(4001, 'User rejected the request.') : ((shared = true), [{ parentCapability: 'eth_accounts' }]);
          if (/^eth_(send|sign)/.test(method) && !shared) return refuse(4100, 'The requested account and/or method has not been authorized by the user.');
          const r = await fetch('http://127.0.0.1:8545', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params ?? [] }) });
          const out = await r.json();
          if (out.error) throw Object.assign(new Error(out.error.message), { code: out.error.code, data: out.error.data });
          return out.result;
        },
        on() {},
        removeListener() {},
      };
      const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info: { uuid: 'test', name: 'Test wallet', icon: '', rdns: 'test.wallet' }, provider }) }));
      window.addEventListener('eip6963:requestProvider', announce);
      announce();
    },
    { account: PEOPLE[who], newHere },
  );
}
