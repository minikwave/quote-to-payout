/**
 * The browser tests, on a twin of BNB Smart Chain testnet that starts empty: npm run e2e
 *
 * Arguments go to Playwright. With --keep the network stays up afterwards.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { root, startLocalChain } from './local-chain.mjs';

const args = process.argv.slice(2);
const chain = await startLocalChain();
process.on('SIGINT', () => (chain.stop(), process.exit(130)));
let code = 1;
try {
  const contract = await chain.make('QuoteToPayout', [chain.token]);
  writeFileSync(`${root}web/.env.local-chain`, `VITE_NETWORK=local\nVITE_CONTRACT=${contract}\n`);
  code = await new Promise((resolve) => spawn('npx', ['playwright', 'test', ...args.filter((a) => a !== '--keep')], { cwd: `${root}web`, stdio: 'inherit' }).on('exit', (c) => resolve(c ?? 1)));
  if (args.includes('--keep')) {
    console.log('The network stays up. Stop it with Ctrl+C.');
    await new Promise(() => undefined);
  }
} finally {
  chain.stop();
}
process.exit(code);
