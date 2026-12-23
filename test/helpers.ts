import { ethers, fhevm } from 'hardhat';
import { FhevmType } from '@fhevm/hardhat-plugin';
import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers';

export const usdc = (n: number): bigint => BigInt(Math.round(n * 1e6));
export const DAY = 86_400;
export const REF = ethers.id('invoices-2027-01');

export async function setup() {
  const [deployer, payer, alice, bob, agent, viewer, outsider] = await ethers.getSigners();
  const underlying = await (await ethers.getContractFactory('TestUSDC')).deploy();
  const token = await (await ethers.getContractFactory('TestConfidentialUSDC')).deploy(await underlying.getAddress());
  const q2p = await (await ethers.getContractFactory('QuoteToPayout')).deploy(await token.getAddress());
  const at = await q2p.getAddress();
  const now = async () => (await ethers.provider.getBlock('latest'))!.timestamp;

  const fund = async (who: HardhatEthersSigner, amount: bigint) => {
    await underlying.mint(who.address, amount);
    await underlying.connect(who).approve(await token.getAddress(), amount);
    await token.connect(who).wrap(who.address, amount);
  };
  const operator = async (who: HardhatEthersSigner, until?: number) => token.connect(who).setOperator(at, until ?? (await now()) + 30 * DAY);
  const openRun = async (from: HardhatEthersSigner, rows: Array<{ to: string; amount: bigint }>, due?: number) => {
    const input = fhevm.createEncryptedInput(at, from.address);
    for (const r of rows) input.add64(r.amount);
    const enc = await input.encrypt();
    const tx = await q2p.connect(from).openRun(rows.map((r) => r.to), enc.handles, enc.inputProof, due ?? (await now()) + 7 * DAY, REF);
    await tx.wait();
    const runId = await q2p.runCount();
    const run = await q2p.getRun(runId);
    return { runId, first: BigInt(run.firstOrder), tx };
  };
  const enc64 = async (from: HardhatEthersSigner, amount: bigint) => {
    const e = await fhevm.createEncryptedInput(at, from.address).add64(amount).encrypt();
    return { handle: e.handles[0], proof: e.inputProof };
  };
  const pay = async (from: HardhatEthersSigner, orderId: bigint, amount: bigint) => {
    const e = await enc64(from, amount);
    return q2p.connect(from).pay(orderId, e.handle, e.proof);
  };
  const setAgent = async (from: HardhatEthersSigner, who: string, budget: bigint, until?: number) => {
    const e = await enc64(from, budget);
    return q2p.connect(from).setAgent(who, e.handle, e.proof, until ?? (await now()) + 30 * DAY);
  };
  const read64 = (handle: string, who: HardhatEthersSigner) => fhevm.userDecryptEuint(FhevmType.euint64, handle, at, who);
  const readBool = (handle: string, who: HardhatEthersSigner) => fhevm.userDecryptEbool(handle, at, who);
  /** What one party sees when it opens an order. */
  const view = async (orderId: bigint, who: HardhatEthersSigner) => {
    const o = await q2p.getOrder(orderId);
    return { quoted: await read64(o.quoted, who), paid: await read64(o.paid, who), short: await read64(o.short, who), complete: await readBool(o.complete, who), payments: Number(o.payments) };
  };
  const balance = async (who: HardhatEthersSigner) => {
    const h = await token.confidentialBalanceOf(who.address);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, await token.getAddress(), who);
  };
  return { deployer, payer, alice, bob, agent, viewer, outsider, underlying, token, q2p, at, now, fund, operator, openRun, enc64, pay, setAgent, read64, readBool, view, balance };
}
