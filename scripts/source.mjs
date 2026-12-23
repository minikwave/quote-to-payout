/**
 * Publishes the source of the deployed contract, so that anybody can read what runs there: npm run testnet:source
 *
 * It sends the source to Sourcify, which compiles it again and compares the result with the chain. No account or key
 * is needed. It also writes deployments/source.json, the file BscScan asks for: open the contract there, choose
 * "Verify and Publish", "Solidity (Standard-Json-Input)" and compiler v0.8.28+commit.7893614a, and upload it.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { compile, root } from './local-chain.mjs';

const NAME = 'contracts/QuoteToPayout.sol:QuoteToPayout';
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

compile();
const folder = `${root}artifacts-bsc/contracts/QuoteToPayout.sol/`;
const build = json(new URL(json(`${folder}QuoteToPayout.dbg.json`).buildInfo, `file://${folder}`));
const [file, contract] = NAME.split(':');
const { sources } = JSON.parse(build.output.contracts[file][contract].metadata);
/** Only the files this contract is made of. The test contracts were compiled in the same go. */
const input = { language: build.input.language, sources: Object.fromEntries(Object.keys(sources).map((s) => [s, build.input.sources[s]])), settings: build.input.settings };
writeFileSync(`${root}deployments/source.json`, JSON.stringify(input));
console.log(`deployments/source.json: ${Object.keys(sources).length} files, compiler ${build.solcLongVersion}`);
if (process.argv.includes('--file-only')) process.exit(0);

const path = `${root}deployments/bsc-testnet.json`;
if (!existsSync(path)) {
  console.error('nothing is deployed on the testnet yet: npm run testnet');
  process.exit(1);
}
const record = json(path);
const api = async (route, init) => {
  const r = await fetch(`https://sourcify.dev/server/v2/${route}`, init);
  const body = await r.json();
  if (!r.ok) throw new Error(`${body.customCode}: ${body.message}`);
  return body;
};
const { verificationId } = await api(`verify/97/${record.contract}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ stdJsonInput: input, compilerVersion: build.solcLongVersion, contractIdentifier: NAME, creationTransactionHash: record.deployed.tx }),
}).catch((e) => {
  // Someone may have done it before, and that is just as good.
  if (/already_verified/.test(e.message)) return { verificationId: null };
  throw e;
});
let job = { isJobCompleted: verificationId === null };
while (!job.isJobCompleted) {
  await new Promise((r) => setTimeout(r, 3_000));
  job = await api(`verify/${verificationId}`);
}
if (job.error) throw new Error(`Sourcify: ${job.error.customCode}: ${job.error.message}`);
record.source = { sourcify: `https://repo.sourcify.dev/97/${record.contract}`, match: job.contract?.match ?? 'already there' };
writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
console.log(`published: ${record.source.match}, ${record.source.sourcify}`);
