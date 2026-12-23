/**
 * A twin of BNB Smart Chain testnet on this computer, for the page, the browser tests and the testnet script.
 *
 *   npm run local
 *
 * It has the chain id of the testnet, and Zama's contracts at the addresses and in the version they have there. They
 * are the cleartext edition that Zama publishes for tests: it stores plain values, and checks every signature,
 * permission and limit like the real one. So the same contract, page and script run on both. Only the service that
 * encrypts and decrypts differs. Never for real values.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deploy } from '@fhevm/host-contracts-cleartext';
import { bscTestnet as zama } from '@zama-fhe/sdk/chains';
import { createTestClient, encodeAbiParameters, encodeFunctionData, getContractAddress, getCreate2Address, http, keccak256, pad, publicActions, walletActions } from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const LOCAL_RPC_URL = 'http://127.0.0.1:8545';
export const EXECUTOR = '0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08';
const HARDHAT = ['hardhat', '--config', 'hardhat.local.config.ts'];

/** The accounts of a Hardhat node. Everybody knows their keys. */
export const people = Array.from({ length: 12 }, (_, i) => mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: i }));
const localChain = { ...bscTestnet, rpcUrls: { default: { http: [LOCAL_RPC_URL] } } };
const clientFor = (account) => createTestClient({ account, chain: localChain, mode: 'hardhat', transport: http(LOCAL_RPC_URL) }).extend(publicActions).extend(walletActions);

/** What the compiler made of one of our contracts. */
export const artifact = (name, file = name) => JSON.parse(readFileSync(`${root}artifacts-bsc/contracts/${file}.sol/${name}.json`, 'utf8'));
export const compile = () => execFileSync('npx', [...HARDHAT, 'compile', '--quiet'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });

/** Starts a program and waits until it prints `ready`. `stop` ends it with everything it started. */
export function start(command, args, ready, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    const stop = () => {
      child.removeAllListeners('exit');
      try {
        process.kill(-child.pid);
      } catch {
        /* gone already */
      }
    };
    let log = '';
    const fail = (why) => {
      stop();
      reject(new Error(`${[command, ...args].join(' ')} ${why}:\n${log.slice(-2_000)}`));
    };
    const timer = setTimeout(() => fail('did not get ready'), 120_000);
    const read = (chunk) => {
      log += chunk;
      if (!log.includes(ready)) return;
      clearTimeout(timer);
      resolve({ log, stop });
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', (code) => fail(`stopped with ${code}`));
  });
}

/** Where the testnet has them. The addresses after the first five are ours: nothing here asks for those contracts. */
const HOST = {
  aclAddress: zama.aclContractAddress,
  fhevmExecutorAddress: EXECUTOR,
  kmsVerifierAddress: zama.kmsContractAddress,
  inputVerifierAddress: zama.inputVerifierContractAddress,
  hcuLimitAddress: '0x7bDfa66E82659de3e47C6bc69E97B82f7142441E',
  protocolConfigAddress: '0x00000000000000000000000000000000000c0f01',
  kmsGenerationAddress: '0x00000000000000000000000000000000000c0f02',
};
const PLAIN = { cleartextArithmeticAddress: '0x00000000000000000000000000000000000c0f03', cleartextDbAddress: '0x00000000000000000000000000000000000c0f04' };
const PAUSER_SET = '0x00000000000000000000000000000000000c0f05';
const IMPLEMENTATION_SLOT = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
/** The key holders of the test edition. Published by Zama and worth nothing anywhere. */
const keyHolders = (role) => Array.from({ length: 4 }, (_, i) => mnemonicToAccount('test test test test test test test future home engine virtual motion', { path: `m/44'/60'/0'/${role}/${i}` }).address);

async function installZama() {
  const me = clientFor(privateKeyToAccount(keccak256('0x01')));
  await me.setBalance({ address: me.account.address, value: 10n ** 20n });
  const mined = async (hash) => {
    const receipt = await me.waitForTransactionReceipt({ hash });
    if (receipt.status !== 'success') throw new Error('a step of the local network failed');
    return receipt;
  };
  // The package gets its addresses from the nonce of the deployer. We want the ones of the testnet, so every proxy is
  // written to the next address of this list and started there, with the code and the first call it was made with.
  const proxies = [...Object.values(HOST), ...Object.values(PLAIN)];
  const others = [PAUSER_SET];
  const signer = {
    getAddress: async () => me.account.address,
    writeContract: async (call) => mined(await me.writeContract(call)),
    deploy: async ({ abi = [], bytecode, args = [] }) => {
      const made = (await mined(await me.deployContract({ abi, bytecode, args }))).contractAddress;
      const isProxy = proxies.length > 0 && args.length === 2;
      const address = isProxy ? proxies.shift() : proxies.length === 0 ? others.shift() : undefined;
      if (!address) return { contractAddress: made };
      await me.setCode({ address, bytecode: await me.getCode({ address: made }) });
      if (isProxy) {
        await me.setStorageAt({ address, index: IMPLEMENTATION_SLOT, value: pad(args[0]) });
        await mined(await me.sendTransaction({ to: address, data: args[1] }));
      }
      return { contractAddress: address };
    },
  };
  const [coprocessors, signers, senders] = [2, 3, 4].map(keyHolders);
  const gateway = BigInt(zama.gatewayChainId);
  await deploy({
    ethProvider: {
      setCodeAt: ({ address, bytecode }) => me.setCode({ address, bytecode }),
      getCodeAt: async ({ address }) => (await me.getCode({ address })) ?? '0x',
      readContract: (call) => me.readContract(call),
      getTransactionCount: ({ address }) => me.getTransactionCount({ address }),
    },
    ethUtils: {
      getContractAddress,
      encodeCall: async (call) => encodeFunctionData(call),
      keccak256: ({ bytes }) => keccak256(bytes),
      encodeAbiParameters: ({ types, values }) => encodeAbiParameters(types.map((type) => ({ type })), values),
      getCreate2Address: ({ from, salt, initCodeHash }) => getCreate2Address({ from, salt, bytecodeHash: initCodeHash }),
    },
    deployer: signer,
    admin: signer,
    precomputed: { fhevmAddresses: HOST, cleartextAddresses: PLAIN, pauserSetAddress: PAUSER_SET },
    config: {
      hcuLimit: { maxHCUPerTx: 20_000_000n, maxHCUDepthPerTx: 5_000_000n, hcuCapPerBlock: 2n ** 48n - 1n }, // as on the testnet
      inputVerifier: { chainIDSource: gateway, verifyingContractSource: zama.verifyingContractAddressInputVerification, initialSigners: coprocessors, initialThreshold: 4n },
      kmsVerifier: { chainIDSource: gateway, verifyingContractSource: zama.verifyingContractAddressDecryption },
      protocolConfig: {
        initialKmsNodes: signers.map((signerAddress, i) => ({ signerAddress, txSenderAddress: senders[i], ipAddress: '127.0.0.1', storageUrl: `local-${i}`, partyId: i + 1, mpcIdentity: `local-${i}`, caCert: '0x', storagePrefix: `local-${i}` })),
        initialThresholds: { publicDecryption: 4n, userDecryption: 4n, kmsGen: 4n, mpc: 4n },
        softwareVersion: 'local',
        pcrValues: [],
      },
    },
  });
}

/** An empty chain, Zama's contracts and a confidential test dollar. The first account deployed them. */
export async function startLocalChain() {
  compile();
  const node = await start('npx', [...HARDHAT, 'node'], 'Any funds sent to them on Mainnet');
  try {
    await installZama();
    const me = clientFor(people[0]);
    const make = async (name, args = [], file = name) => {
      const { abi, bytecode } = artifact(name, file);
      return (await me.waitForTransactionReceipt({ hash: await me.deployContract({ abi, bytecode, args }) })).contractAddress;
    };
    const underlying = await make('TestUSDC', [], 'test/TestUSDC');
    const token = await make('TestConfidentialUSDC', [underlying], 'test/TestUSDC');
    return { stop: node.stop, make, token, underlying };
  } catch (e) {
    node.stop();
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const chain = await startLocalChain();
  const contract = await chain.make('QuoteToPayout', [chain.token]);
  writeFileSync(`${root}web/.env.local-chain`, `VITE_NETWORK=local\nVITE_CONTRACT=${contract}\n`);
  console.log(`ready ${JSON.stringify({ contract, token: chain.token, underlying: chain.underlying })}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => (chain.stop(), process.exit(0)));
}
