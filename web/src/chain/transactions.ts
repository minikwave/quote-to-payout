import { TransactionNotFoundError, TransactionReceiptNotFoundError } from 'viem';
import { CHAIN, CONTRACT, LOCAL } from './config';
import { publicClient } from './reads';
import { createTransactionJournal, type Status } from './transaction-journal';

let storage: Storage | undefined;
try { storage = window.localStorage; } catch { /* Memory-only history is still useful. */ }
// The local twin uses chain 97 too; it must not share testnet transaction history.
const key = `q2p.transactions.v1:${LOCAL ? 'local' : 'testnet'}:${CHAIN.id}:${CONTRACT?.toLowerCase() ?? 'none'}`;

export const transactions = createTransactionJournal({
  storage,
  key,
  requirePersistence: true,
  gate: (account, work) => {
    if (!navigator.locks) return Promise.reject(new Error('This browser cannot coordinate wallet requests safely. Open this page over HTTPS in a current browser and try again.'));
    return navigator.locks.request(`${key}:submit:${account.toLowerCase()}`, { mode: 'exclusive', ifAvailable: true }, (lock) => {
      if (!lock) throw new Error('Another tab is waiting for this wallet request. Finish or decline it there before trying again.');
      return work();
    });
  },
  async read(hash): Promise<Status> {
    try {
      const receipt = await publicClient.getTransactionReceipt({ hash });
      return receipt.status === 'success' ? 'confirmed' : 'failed';
    } catch (e) {
      if (!(e instanceof TransactionReceiptNotFoundError)) throw e;
    }
    try {
      const transaction = await publicClient.getTransaction({ hash });
      return transaction.blockNumber === null ? 'pending' : 'unknown';
    } catch (e) {
      if (e instanceof TransactionNotFoundError) return 'unknown';
      throw e;
    }
  },
});

window.addEventListener('storage', (event) => {
  if (event.key === key || event.key?.startsWith(`${key}:`)) transactions.sync();
});
