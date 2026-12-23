import { ZamaError, ZamaErrorCode, ZamaSDK, cleartext } from '@zama-fhe/sdk';
import { bscTestnet } from '@zama-fhe/sdk/chains';
import { createConfig } from '@zama-fhe/sdk/viem';
import { web } from '@zama-fhe/sdk/web';
import { createWalletClient, http, type Hex } from 'viem';
import { CHAIN, CONTRACT, LOCAL, RPC_URL } from './config';
import type { Fhe } from './fhe';
import { publicClient } from './reads';
import type { Wallet } from './wallet';

const SECOND = 1_000;
const SOON: readonly string[] = [ZamaErrorCode.NoCiphertext, ZamaErrorCode.RelayerRequestFailed, ZamaErrorCode.RpcRateLimited];

/**
 * A value that was just written takes a moment: the network computes it, and every node has to hear of the new
 * permission. The page only asks for what this account may open, so it asks again for a while before it gives up.
 */
async function patiently<T>(ask: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch (e) {
      const code = e instanceof ZamaError ? e.code : '';
      if (!(SOON.includes(code) && tries < 12) && !(code === ZamaErrorCode.NotEntitled && tries < 4)) throw e;
      await new Promise((r) => setTimeout(r, 5 * SECOND));
    }
  }
}

/** Zama's testnet: encryption in this browser, decryption through its relayer and key network. */
export function connect(wallet: Wallet | undefined): Fhe {
  const chain = { ...bscTestnet, network: RPC_URL };
  const sdk = new ZamaSDK(
    createConfig({
      // The twin keeps plain values in its executor. The library reads them there, after the same checks.
      chains: [LOCAL ? { ...chain, executorAddress: '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08' } : chain],
      publicClient,
      // Reading the public answer needs no account; the library still asks for a client.
      walletClient: wallet?.client ?? createWalletClient({ chain: CHAIN, transport: http(RPC_URL) }),
      ethereum: wallet?.provider,
      relayers: { [bscTestnet.id]: LOCAL ? cleartext() : web() },
    }),
  );
  return {
    async encrypt(user, amounts) {
      const { encryptedValues, inputProof } = await sdk.encrypt({ values: amounts.map((value) => ({ type: 'euint64' as const, value })), contractAddress: CONTRACT!, userAddress: user });
      return { handles: [...encryptedValues], proof: inputProof };
    },
    async open(items) {
      const values = await patiently(() => sdk.decryption.decryptValues(items.map((x) => ({ encryptedValue: x.handle, contractAddress: x.contract }))));
      return new Map(Object.entries(values) as Array<[Hex, bigint | boolean]>);
    },
    async openPublic(handle) {
      const { clearValues, decryptionProof } = await patiently(() => sdk.decryption.decryptPublicValues([handle]));
      return { value: clearValues[handle] as boolean, proof: decryptionProof };
    },
  };
}
