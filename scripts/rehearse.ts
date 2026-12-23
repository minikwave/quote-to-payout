/**
 * Runs the whole flow on a local copy of BNB Smart Chain testnet, against the Zama contracts and the confidential
 * USDC mock that are deployed there, with encrypted inputs signed by the real testnet coprocessors.
 *
 *   npm run rehearse
 *
 * No key and no testnet coin is needed, and nothing is sent to the testnet. What it cannot show: decrypted
 * values, because the network only computes ciphertexts of transactions that are on the real chain.
 */
import { ethers } from 'hardhat';

const TOKEN = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const usdc = (n: number) => BigInt(Math.round(n * 1e6));
const load = new Function('name', 'return import(name)') as (name: string) => Promise<any>;

async function encryptor() {
  const { createPublicClient, createWalletClient, http } = await load('viem');
  const { bscTestnet: chain } = await load('viem/chains');
  const { ZamaSDK } = await load('@zama-fhe/sdk');
  const { node, bscTestnet } = await load('@zama-fhe/sdk/node');
  const { createConfig } = await load('@zama-fhe/sdk/viem');
  const transport = http(bscTestnet.network);
  const sdk = new ZamaSDK(createConfig({
    chains: [bscTestnet],
    publicClient: createPublicClient({ chain, transport }),
    walletClient: createWalletClient({ chain, transport }),
    relayers: { [bscTestnet.id]: node() },
  }));
  return (contractAddress: string, userAddress: string, amounts: bigint[]) =>
    sdk.encrypt({ values: amounts.map((value) => ({ type: 'euint64', value })), contractAddress, userAddress }) as Promise<{ encryptedValues: string[]; inputProof: string }>;
}

async function main() {
  await ethers.provider.send('hardhat_mine', ['0x1']); // calls run on a local block from here on
  const block = await ethers.provider.getBlock('latest');
  const { chainId } = await ethers.provider.getNetwork();
  if (chainId !== 97n) throw new Error(`expected a copy of chain 97, got ${chainId}`);
  console.log(`copy of BNB Smart Chain testnet at block ${block!.number}`);
  const [deployer, payer, alice, bob, agent, verifier] = await ethers.getSigners();
  const encrypt = await encryptor();
  const step = async (name: string, tx: Promise<{ wait(): Promise<{ gasUsed: bigint; status: number | null } | null> }>) => {
    const r = await (await tx).wait();
    if (r?.status !== 1) throw new Error(`${name} failed`);
    console.log(`ok  ${name.padEnd(46)} gas ${r.gasUsed}`);
  };

  const token = new ethers.Contract(TOKEN, [
    'function underlying() view returns (address)', 'function wrap(address,uint256) returns (bytes32)', 'function setOperator(address,uint48)', 'function symbol() view returns (string)',
    'function confidentialBalanceOf(address) view returns (bytes32)',
  ], payer);
  const underlying = new ethers.Contract(await token.underlying(), ['function mint(address,uint256)', 'function approve(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)'], payer);
  const q2p = await (await ethers.getContractFactory('QuoteToPayout', deployer)).deploy(TOKEN);
  await q2p.waitForDeployment();
  const at = await q2p.getAddress();
  console.log(`ok  deployed, ${((await ethers.provider.getCode(at)).length - 2) / 2} bytes, protocol id ${await q2p.confidentialProtocolId()}`);

  await step('payer gets 10,000 test USDC', underlying.mint(payer.address, usdc(10_000)));
  await step('payer approves the wrapper', underlying.approve(TOKEN, usdc(10_000)));
  await step(`payer turns it into ${await token.symbol()}`, token.wrap(payer.address, usdc(10_000)));
  const until = block!.timestamp + 30 * 86_400;
  await step('payer lets the contract move it for 30 days', token.setOperator(at, until));

  const quotes = await encrypt(at, payer.address, [usdc(1_000), usdc(2_500)]);
  await step('payer opens a run of two encrypted quotes', q2p.connect(payer).openRun([alice.address, bob.address], quotes.encryptedValues, quotes.inputProof, block!.timestamp + 7 * 86_400, ethers.id('rehearsal')));
  await step('alice accepts her quote', q2p.connect(alice).accept(1));
  const part = await encrypt(at, payer.address, [usdc(700)]);
  await step('payer pays part of the first order', q2p.connect(payer).pay(1, part.encryptedValues[0], part.inputProof));
  const budget = await encrypt(at, payer.address, [usdc(5_000)]);
  await step('payer gives an agent an encrypted budget', q2p.connect(payer).setAgent(agent.address, budget.encryptedValues[0], budget.inputProof, until));
  await step('agent pays both shortfalls in one transaction', q2p.connect(agent).payShortfalls([1, 2]));
  await step('alice proves at least 900 to a verifier', q2p.connect(alice).proveAtLeast([1], usdc(900), verifier.address));
  await step('payer shares the run total with an auditor', q2p.connect(payer).shareRunTotal(1, verifier.address));
  await step('payer asks for the public answer', q2p.connect(payer).requestAnswer(1));

  // The longest lists the contract takes, against the limits the testnet sets for the work of one transaction.
  const lines = Array.from({ length: 20 }, (_, i) => i + 3); // the orders of the run below
  const many = await encrypt(at, payer.address, lines.map((n) => usdc(n)));
  await step('payer opens a run of twenty lines', q2p.connect(payer).openRun(lines.map(() => alice.address), many.encryptedValues, many.inputProof, block!.timestamp + 7 * 86_400, ethers.id('rehearsal, long')));
  await step('agent pays six lines in one transaction', q2p.connect(agent).payShortfalls(lines.slice(0, 6)));
  for (const reader of [verifier, bob, deployer]) await (await q2p.connect(payer).addViewer(9, reader.address)).wait();
  await step('payer pays a line with three readers', q2p.connect(payer).payShortfall(9));
  await step('alice proves "at least" over twenty lines', q2p.connect(alice).proveAtLeast(lines, usdc(30), verifier.address));
  await step('payer shares the totals of twenty lines', q2p.connect(payer).shareRunTotal(2, verifier.address));
  await step('payer asks about twenty lines', q2p.connect(payer).requestAnswer(2));

  const o = await q2p.getOrder(1);
  const a = await q2p.getAnswer(1);
  console.log(`order 1: ${o.payments} payments recorded, paid handle ${o.paid}`);
  console.log(`answer 1: ${a.orders} orders, handle ${a.value}`);
  // An input made for one payer must not work for another.
  const stolen = await encrypt(at, bob.address, [usdc(1)]);
  let refused = false;
  try { await (await q2p.connect(payer).pay(1, stolen.encryptedValues[0], stolen.inputProof)).wait(); } catch { refused = true; }
  if (!refused) throw new Error('an input bound to another address was accepted');
  console.log('ok  an encrypted amount made for another address is refused');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
