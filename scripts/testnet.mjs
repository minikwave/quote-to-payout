/**
 * Puts Quote to Payout on BNB Smart Chain testnet and takes one run all the way through it, with real encryption.
 *
 *   npm run testnet:local     the same steps on the twin on this computer. Needs no account. Do this first.
 *   npm run testnet:account   makes an account for this test only, keeps its key in .env and prints the address.
 *   npm run testnet           the testnet itself. Needs 0.01 test BNB on that account.
 *
 * It writes deployments/bsc-testnet.json: the addresses, every transaction, what each person could open and what was
 * refused. There is no key in it. If a step fails, run it again: it keeps the contract and starts a new run on it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cleartext, ZamaError, ZamaErrorCode, ZamaSDK } from '@zama-fhe/sdk';
import { bscTestnet as zama } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { concat, createPublicClient, createWalletClient, formatEther, formatUnits, getAddress, http, isAddressEqual, keccak256, nonceManager, parseAbi, parseEventLogs, toHex, zeroHash } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { bsc, bscTestnet } from 'viem/chains';
import { artifact, compile, EXECUTOR, LOCAL_RPC_URL, people, root, startLocalChain } from './local-chain.mjs';

const LOCAL = process.argv.includes('--local');
const ENV = `${root}.env`;
const RECORD = `${root}deployments/${LOCAL ? 'local' : 'bsc-testnet'}.json`;
/** Zama's confidential version of a USDC mock on the testnet. Anybody can mint the mock. */
const TOKEN = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const TOKEN_ABI = parseAbi(['function underlying() view returns (address)', 'function symbol() view returns (string)', 'function confidentialBalanceOf(address) view returns (bytes32)', 'function wrap(address to, uint256 amount) returns (bytes32)', 'function setOperator(address operator, uint48 until)']);
const MONEY_ABI = parseAbi(['function mint(address to, uint256 amount)', 'function approve(address spender, uint256 amount) returns (bool)']);
const DAY = 86_400;
/** What a deployment and one run took on a copy of the testnet, with room to spare. */
const GAS = { everything: 20_000_000n, ines: 1_200_000n, agent: 3_000_000n };

const usdc = (n) => BigInt(Math.round(n * 1e6));
const shown = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : formatUnits(v, 6));
const wait = (seconds) => new Promise((r) => setTimeout(r, seconds * 1_000));
const seconds = (since) => Math.round((Date.now() - since) / 100) / 10;

if (existsSync(ENV)) process.loadEnvFile(ENV);
if (process.argv.includes('--account')) {
  makeAccount();
  process.exit(0);
}

function makeAccount() {
  if (process.env.DEPLOYER_KEY) return console.log(`.env has an account already: ${privateKeyToAccount(process.env.DEPLOYER_KEY).address}`);
  const key = generatePrivateKey();
  writeFileSync(ENV, `${existsSync(ENV) ? `${readFileSync(ENV, 'utf8').trimEnd()}\n` : ''}DEPLOYER_KEY=${key}\n`, { mode: 0o600 });
  console.log(`A new account for this test: ${privateKeyToAccount(key).address}`);
  console.log('Its key is in .env, which git ignores. Send it 0.01 test BNB. Never send it anything of value.');
}

const local = LOCAL ? await startLocalChain() : undefined;
process.on('SIGINT', () => (local?.stop(), process.exit(130)));
try {
  await main();
  local?.stop();
  process.exit(0);
} catch (e) {
  local?.stop();
  console.error(`\nstopped: ${e.shortMessage ?? e.message}`);
  if (e.cause) console.error(`because: ${e.cause.shortMessage ?? e.cause.message}`);
  if (!LOCAL) console.error('Nothing has to be undone. Run the same command again: it keeps what is deployed.');
  process.exit(1);
}

async function main() {
  const url = LOCAL ? LOCAL_RPC_URL : process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
  const chain = { ...bscTestnet, rpcUrls: { default: { http: [url] } } };
  const pub = createPublicClient({ chain, transport: http(url, { retryCount: 5 }), pollingInterval: LOCAL ? 50 : 1_000 });

  // ---- the account
  const key = LOCAL ? toHex(people[0].getHdKey().privateKey) : process.env.DEPLOYER_KEY;
  if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? '')) throw new Error('there is no account in .env. Make one: npm run testnet:account');
  if ((await pub.getChainId()) !== 97) throw new Error(`${url} is not BNB Smart Chain testnet`);
  const as = (name, k) => {
    const account = privateKeyToAccount(k, { nonceManager });
    const wallet = createWalletClient({ account, chain, transport: http(url, { retryCount: 5 }) });
    // One thread for the encryption on the testnet: the network is fast either way, and a small machine has no room to start a worker thread for every core.
    const sdk = new ZamaSDK(createConfig({ chains: [{ ...zama, network: url, executorAddress: LOCAL ? EXECUTOR : undefined }], publicClient: pub, walletClient: wallet, relayers: { [zama.id]: LOCAL ? cleartext() : node() }, ...(LOCAL ? {} : { runtime: { singleThread: true } }) }));
    return { name, address: account.address, account, wallet, sdk };
  };
  // The others come from the same key, so a second try finds them again. They sign for themselves like anybody else.
  const other = (name) => as(name, keccak256(concat([key, toHex(`quote to payout, ${name}`)])));
  const studio = as('studio', key);
  const [mara, ines, agent, auditor, landlord] = ['mara', 'ines', 'agent', 'auditor', 'landlord'].map(other);
  if (!LOCAL) await onlyForTests(studio.address);

  const gasPrice = await pub.getGasPrice();
  const has = await pub.getBalance({ address: studio.address });
  const needs = GAS.everything * gasPrice * 2n;
  console.log(`${LOCAL ? 'local copy of ' : ''}BNB Smart Chain testnet, block ${await pub.getBlockNumber()}, gas ${formatUnits(gasPrice, 9)} gwei`);
  console.log(`account ${studio.address} has ${formatEther(has)} test BNB and needs ${formatEther(needs)}`);
  if (has < needs) throw new Error(`send ${formatEther(needs - has)} test BNB to ${studio.address} and run this again`);

  // ---- the contract
  compile();
  const { abi, bytecode } = artifact('QuoteToPayout');
  const token = local?.token ?? TOKEN;
  const record = existsSync(RECORD) && !LOCAL ? JSON.parse(readFileSync(RECORD, 'utf8')) : { network: `${LOCAL ? 'a local copy of ' : ''}BNB Smart Chain testnet`, chainId: 97, contract: null, token: getAddress(token), underlying: null, deployed: null, runs: [] };
  const save = () => {
    mkdirSync(`${root}deployments`, { recursive: true });
    writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
  };
  if (record.contract && !(await pub.getCode({ address: record.contract }))) throw new Error(`${RECORD} names ${record.contract}, but nothing is there`);
  if (!record.contract) {
    const hash = await studio.wallet.deployContract({ abi, bytecode, args: [token] });
    const r = await mined(hash);
    record.contract = getAddress(r.contractAddress);
    record.underlying = await pub.readContract({ address: token, abi: TOKEN_ABI, functionName: 'underlying' });
    record.deployed = { by: studio.address, tx: hash, block: Number(r.blockNumber), gas: Number(r.gasUsed), at: await timeOf(r.blockNumber), source: source() };
    save();
  }
  const contract = record.contract;
  const read = (functionName, ...args) => pub.readContract({ address: contract, abi, functionName, args });
  if (!isAddressEqual(await read('token'), token)) throw new Error('the contract pays with another token');
  if ((await read('confidentialProtocolId')) !== 10_001n) throw new Error('the contract is not set up for the encryption network of this chain');
  console.log(`contract ${contract}, deployed in block ${record.deployed.block}\n`);

  // ---- how a step is sent, and how a value is opened
  const run = { run: null, startedAt: new Date().toISOString(), people: Object.fromEntries([studio, mara, ines, agent, auditor, landlord].map((p) => [p.name, p.address])), steps: [], opened: [], refused: [], answers: [], proof: null };
  async function mined(hash) {
    const r = await pub.waitForTransactionReceipt({ hash, confirmations: LOCAL ? 1 : 3 });
    if (r.status !== 'success') throw new Error(`transaction ${hash} was refused`);
    return r;
  }
  async function timeOf(blockNumber) {
    return new Date(Number((await pub.getBlock({ blockNumber })).timestamp) * 1_000).toISOString();
  }
  const send = async (who, what, call) => {
    const { request } = await pub.simulateContract({ ...call, account: who.account });
    const r = await mined(await who.wallet.writeContract(request));
    run.steps.push({ what, by: who.name, tx: r.transactionHash, block: Number(r.blockNumber), gas: Number(r.gasUsed) });
    console.log(`ok       ${who.name.padEnd(9)} ${what}`);
    return r;
  };
  const q2p = (who, what, functionName, ...args) => send(who, what, { address: contract, abi, functionName, args });
  const numberFrom = (r, eventName, field) => parseEventLogs({ abi, logs: r.logs.filter((l) => isAddressEqual(l.address, contract)), eventName })[0].args[field];
  const encrypt = async (amounts) => {
    const started = Date.now();
    const e = await studio.sdk.encrypt({ values: amounts.map((n) => ({ type: 'euint64', value: usdc(n) })), contractAddress: contract, userAddress: studio.address });
    console.log(`encrypted ${amounts.length === 1 ? 'one amount' : `${amounts.length} amounts`} in ${seconds(started)} s`);
    return [e.encryptedValues, e.inputProof];
  };
  /** A value that was just written takes a moment to reach the whole network. Ask again for up to three minutes. */
  const patiently = async (ask) => {
    for (let tries = 1; ; tries++) {
      try {
        return await ask();
      } catch (e) {
        const soon = e instanceof ZamaError && [ZamaErrorCode.NoCiphertext, ZamaErrorCode.RelayerRequestFailed, ZamaErrorCode.RpcRateLimited, ZamaErrorCode.NotEntitled, ZamaErrorCode.DecryptionFailed].includes(e.code);
        if (!soon || tries === 36) throw e;
        await wait(5);
      }
    }
  };
  const open = async (who, what, handle, expected, contractAddress = contract) => {
    const started = Date.now();
    const value = (await patiently(() => who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }])))[handle];
    if (value !== expected) throw new Error(`${who.name} opened "${what}" and read ${shown(value)}. It should be ${shown(expected)}`);
    run.opened.push({ who: who.name, what, value: shown(value), seconds: seconds(started) });
    console.log(`opened   ${who.name.padEnd(9)} ${what}: ${shown(value)} (${seconds(started)} s)`);
  };
  /** Only for a value that somebody else opened before, so that a slow node cannot be taken for a refusal. */
  const refuse = async (who, what, handle) => {
    try {
      await who.sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
    } catch (e) {
      if (!(e instanceof ZamaError) || e.code !== ZamaErrorCode.NotEntitled) throw e;
      run.refused.push({ who: who.name, what });
      return console.log(`refused  ${who.name.padEnd(9)} ${what}`);
    }
    throw new Error(`${who.name} could open "${what}", which must stay closed`);
  };
  const answer = async (runId, expected) => {
    const id = numberFrom(await q2p(studio, 'asks for the public answer', 'requestAnswer', runId), 'AnswerRequested', 'answerId');
    const { value: handle } = await read('getAnswer', id);
    const started = Date.now();
    const { clearValues, decryptionProof } = await patiently(() => studio.sdk.decryption.decryptPublicValues([handle]));
    const paidInFull = clearValues[handle];
    if (paidInFull !== expected) throw new Error(`the public answer is ${shown(paidInFull)}. It should be ${shown(expected)}`);
    await q2p(studio, `publishes it: ${shown(paidInFull)} (decrypted in ${seconds(started)} s)`, 'publishAnswer', id, paidInFull, decryptionProof);
    run.answers.push({ id: Number(id), paidInFull });
  };

  // ---- the run: 1,300 private, two quotes of 1,200 and 860
  for (const [who, gas] of [[ines, GAS.ines], [agent, GAS.agent]]) {
    const target = gas * gasPrice * 2n;
    if ((await pub.getBalance({ address: who.address })) < target) await mined(await studio.wallet.sendTransaction({ to: who.address, value: target }));
  }
  const money = { address: record.underlying, abi: MONEY_ABI };
  const secret = { address: token, abi: TOKEN_ABI };
  const balance = () => pub.readContract({ ...secret, functionName: 'confidentialBalanceOf', args: [studio.address] });
  // On a second try something may be left from the first. Then the amounts below would not come out.
  const before = await balance();
  const left = before === zeroHash ? 0n : (await patiently(() => studio.sdk.decryption.decryptValues([{ encryptedValue: before, contractAddress: token }])))[before];
  if (left > usdc(1_300)) throw new Error(`the account still has ${shown(left)} private from an earlier try. Use a new one: move .env away and run npm run testnet:account`);
  await send(studio, 'gets 10,000 test USDC', { ...money, functionName: 'mint', args: [studio.address, usdc(10_000)] });
  await send(studio, 'lets the wrapper take it', { ...money, functionName: 'approve', args: [token, usdc(10_000)] });
  if (left < usdc(1_300)) await send(studio, `makes ${shown(usdc(1_300) - left)} private`, { ...secret, functionName: 'wrap', args: [studio.address, usdc(1_300) - left] });
  await open(studio, 'its private balance', await balance(), usdc(1_300), token);
  const now = Number((await pub.getBlock()).timestamp);
  await send(studio, 'lets the contract move it for 30 days', { ...secret, functionName: 'setOperator', args: [contract, now + 30 * DAY] });

  const opened = await q2p(studio, 'opens a run of two encrypted quotes', 'openRun', [mara.address, ines.address], ...(await encrypt([1_200, 860])), now + 7 * DAY, keccak256(toHex('Quote to Payout, example run')));
  const runId = numberFrom(opened, 'RunOpened', 'runId');
  run.run = Number(runId);
  record.runs.push(run);
  const first = BigInt((await read('getRun', runId)).firstOrder);
  const [marasLine, inesLine] = [first, first + 1n];
  await open(mara, 'her quote', (await read('getOrder', marasLine)).quoted, usdc(1_200));
  await open(ines, 'her quote', (await read('getOrder', inesLine)).quoted, usdc(860));
  await refuse(ines, 'the quote of mara', (await read('getOrder', marasLine)).quoted);
  await q2p(ines, 'accepts her quote', 'accept', inesLine);

  const pay = async (line, n, what) => {
    const [[handle], proof] = await encrypt([n]);
    await q2p(studio, what, 'pay', line, handle, proof);
  };
  await pay(marasLine, 1_200, 'pays mara 1,200');
  await pay(inesLine, 860, 'pays ines 860 with 100 left. It goes through');
  await open(mara, 'what arrived', (await read('getOrder', marasLine)).paid, usdc(1_200));
  await open(ines, 'what arrived', (await read('getOrder', inesLine)).paid, 0n);
  await open(ines, 'what is short', (await read('getOrder', inesLine)).short, usdc(860));
  await answer(runId, false);

  await send(studio, 'makes 2,000 more private', { ...secret, functionName: 'wrap', args: [studio.address, usdc(2_000)] });
  const [[budget], proof] = await encrypt([1_000]);
  await q2p(studio, 'gives an agent an encrypted budget', 'setAgent', agent.address, budget, proof, now + 30 * DAY);
  await q2p(agent, 'pays what is short on both lines', 'payShortfalls', [marasLine, inesLine]);
  const paid = (await read('getOrder', inesLine)).paid;
  await open(ines, 'what arrived', paid, usdc(860));
  await open(ines, 'paid in full', (await read('getOrder', inesLine)).complete, true);
  await refuse(agent, 'what it paid ines', paid);
  const rest = (await read('getAgent', studio.address, agent.address))[1];
  await open(studio, 'what is left of the budget', rest, usdc(140));
  await refuse(agent, 'its own budget', rest);

  await q2p(studio, 'shows an auditor two totals', 'shareRunTotal', runId, auditor.address);
  const total = await read('getTotal', runId, auditor.address);
  await open(auditor, 'the total quoted', total.quoted, usdc(2_060));
  await open(auditor, 'the total that arrived', total.paid, usdc(2_060));
  await refuse(auditor, 'what arrived at ines', paid);
  run.proof = Number(numberFrom(await q2p(ines, 'proves "at least 800" to her landlord', 'proveAtLeast', [inesLine], usdc(800), landlord.address), 'AtLeastProved', 'proofId'));
  await open(landlord, 'ines was paid at least 800', (await read('getProof', BigInt(run.proof))).value, true);
  await refuse(landlord, 'what arrived at ines', paid);
  await answer(runId, true);
  if (!(await read('getRun', runId)).settled) throw new Error('the run should count as settled now');

  save();
  if (!LOCAL) writeFileSync(`${root}web/src/deployment.json`, `${JSON.stringify({ contract, exampleRun: run.run })}\n`);
  const gas = run.steps.reduce((a, s) => a + s.gas, 0);
  console.log(`\nrun ${run.run}: ${run.steps.length} transactions, ${gas.toLocaleString('en')} gas, ${run.opened.length} values opened, ${run.refused.length} refused`);
  console.log(`written to ${RECORD.slice(root.length)}`);
  if (!LOCAL) console.log(`contract  https://testnet.bscscan.com/address/${contract}\nnext      npm run testnet:source`);
}

/** The commit the contract was built from, or a note that it was not a clean one. */
function source() {
  try {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--', 'contracts', 'hardhat.bsc.config.ts', 'package-lock.json') ? ' with changes' : '');
  } catch {
    return 'unknown';
  }
}

/** This key ends up in a file and in scripts. It must never be one that is used for anything else. */
async function onlyForTests(address) {
  const main = createPublicClient({ chain: bsc, transport: http('https://bsc-rpc.publicnode.com', { retryCount: 2 }) });
  const used = await Promise.all([main.getBalance({ address }), main.getTransactionCount({ address })]).then(([b, n]) => b > 0n || n > 0, () => undefined);
  if (used) throw new Error(`${address} is in use on BNB Smart Chain mainnet. Take a new account: npm run testnet:account`);
  if (used === undefined) console.log('could not check whether this account is used on mainnet. It must not be.');
}
