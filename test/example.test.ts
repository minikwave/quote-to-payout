/**
 * The run the front page shows, played on the real contract.
 *
 * After every step, every reader asks to decrypt every value of the run. What the page shows as open was
 * decrypted by that reader here, and what it shows as hidden is a request that was refused here. The names, jobs
 * and amounts are made up; the behaviour is not. This test fails when the page would show anything else.
 *
 *   npm run record      writes web/src/example/recorded.json again
 */
import { expect } from 'chai';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ethers, fhevm, network } from 'hardhat';
import type { HardhatEthersSigner } from '@nomicfoundation/hardhat-ethers/signers';
import { DAY, setup, usdc } from './helpers';

const START = Date.parse('2027-01-11T09:00:00Z') / 1000;
const PEOPLE = [
  { name: 'Mara', job: 'translation', amount: 1_200 },
  { name: 'Teo', job: 'animation', amount: 2_450 },
  { name: 'Ines', job: 'sound', amount: 860 },
  { name: 'Jun', job: 'testing', amount: 1_500 },
] as const;

async function play() {
  // The story starts at START. The clock of the test network may already be past it, so times are told relative to it.
  const latest = (await ethers.provider.getBlock('latest'))!.timestamp;
  const base = Math.ceil(Math.max(START, latest + 60) / 60) * 60;
  /** Blocks also move with the wall clock, by a few seconds. */
  const minute = (t: bigint | number) => Math.floor((Number(t) - base) / 60) * 60 + START;
  await network.provider.send('evm_setNextBlockTimestamp', [base]);
  const e = await setup();
  const all = await ethers.getSigners();
  const studio = e.payer;
  const payees = [e.alice, e.bob, all[7], all[8]];
  const agent = e.agent;
  const auditor = e.viewer;
  const anyone = e.outsider;
  const readers: Array<{ id: string; who: HardhatEthersSigner }> = [
    { id: 'public', who: anyone },
    { id: 'payer', who: studio },
    { id: 'payee', who: payees[2] },
    { id: 'agent', who: agent },
    { id: 'auditor', who: auditor },
  ];
  const at = async (minutes: number) => network.provider.send('evm_setNextBlockTimestamp', [base + minutes * 60]);
  const open64 = async (handle: string, who: HardhatEthersSigner) => {
    if (handle === ethers.ZeroHash) return null;
    try { return (await e.read64(handle, who)).toString(); } catch { return null; }
  };
  const openBool = async (handle: string, who: HardhatEthersSigner) => {
    if (handle === ethers.ZeroHash) return null;
    try { return await e.readBool(handle, who); } catch { return null; }
  };

  await e.fund(studio, usdc(4_000));
  await e.operator(studio);

  const steps: unknown[] = [];
  let sent = 0;
  let succeeded = 0;
  const tx = async (p: Promise<{ wait(): Promise<{ status: number | null } | null> }>) => {
    const r = await (await p).wait();
    sent += 1;
    if (r?.status === 1) succeeded += 1;
  };
  let refusals = 0;
  let runId = 0n;
  const record = async (id: string) => {
    const run = await e.q2p.getRun(runId);
    const first = Number(run.firstOrder);
    const orders = await Promise.all(PEOPLE.map((_, i) => e.q2p.getOrder(first + i)));
    const answerId = await e.q2p.latestAnswer(runId);
    const answer = answerId === 0n ? null : await e.q2p.getAnswer(answerId);
    const [until, budget] = await e.q2p.getAgent(studio.address, agent.address);
    const seen: Record<string, unknown> = {};
    for (const r of readers) {
      const lines = [];
      for (const o of orders) {
        // Before the first payment `paid` is the encrypted constant zero. The whole network shares that one
        // ciphertext, and the public payment count says the same, so there is nothing to ask for.
        const paid = o.payments === 0n ? '0' : await open64(o.paid, r.who);
        lines.push({ quoted: await open64(o.quoted, r.who), paid, short: await open64(o.short, r.who), complete: await openBool(o.complete, r.who) });
      }
      const total = await e.q2p.getTotal(runId, r.who.address);
      const row = { lines, total: { quoted: await open64(total.quoted, r.who), paid: await open64(total.paid, r.who) }, budget: await open64(budget, r.who) };
      refusals += lines.flatMap((l) => Object.values(l)).filter((v) => v === null).length;
      seen[r.id] = row;
    }
    steps.push({
      id,
      time: minute((await ethers.provider.getBlock('latest'))!.timestamp),
      sent,
      succeeded,
      accepted: orders.map((o) => o.accepted),
      payments: orders.map((o) => Number(o.payments)),
      agentUntil: until === 0n ? 0 : minute(until),
      answer: answer && answer.published ? { paidInFull: answer.paidInFull, askedAt: minute(answer.askedAt) } : null,
      settled: run.settled,
      seen,
    });
  };
  const publish = async () => {
    await tx(e.q2p.connect(studio).requestAnswer(runId));
    const id = await e.q2p.answerCount();
    const a = await e.q2p.getAnswer(id);
    const d = await fhevm.publicDecrypt([a.value]);
    await tx(e.q2p.connect(studio).publishAnswer(id, d.clearValues[a.value as `0x${string}`] as boolean, d.decryptionProof));
  };

  await at(20);
  const opened = await e.openRun(studio, PEOPLE.map((p, i) => ({ to: payees[i].address, amount: usdc(p.amount) })), base + 14 * DAY);
  sent += 1;
  succeeded += 1;
  runId = opened.runId;
  await record('opened');

  await at(180);
  for (let i = 0; i < payees.length; i++) await tx(e.q2p.connect(payees[i]).accept(opened.first + BigInt(i)));
  await record('accepted');

  await at(1_500);
  for (let i = 0; i < PEOPLE.length; i++) await tx(e.pay(studio, opened.first + BigInt(i), usdc(PEOPLE[i].amount)));
  await record('paid');

  await at(1_530);
  await publish();
  await record('answered-no');

  await at(2_900);
  await e.fund(studio, usdc(3_000));
  await tx(e.setAgent(studio, agent.address, usdc(3_000), base + 30 * DAY));
  await record('agent-set');

  await at(2_960);
  await tx(e.q2p.connect(agent).payShortfalls(PEOPLE.map((_, i) => opened.first + BigInt(i))));
  await record('agent-paid');

  await at(3_000);
  await publish();
  await tx(e.q2p.connect(studio).shareRunTotal(runId, auditor.address));
  await record('answered-yes');

  const run = await e.q2p.getRun(runId);
  return {
    source: 'test/example.test.ts, on the local FHEVM network of the Zama Hardhat plugin',
    refusals,
    runId: Number(runId),
    dueAt: minute(run.dueAt),
    openedAt: minute(run.openedAt),
    referenceHash: run.referenceHash,
    payer: studio.address,
    agent: agent.address,
    auditor: auditor.address,
    payees: PEOPLE.map((p, i) => ({ name: p.name, job: p.job, address: payees[i].address })),
    steps,
  };
}

describe('the example on the front page', () => {
  it('is what the contract does, for every reader and after every step', async () => {
    const file = join(__dirname, '../web/src/example/recorded.json');
    const played = await play();
    if (process.env.WRITE_EXAMPLE) writeFileSync(file, `${JSON.stringify(played, null, 1)}\n`);
    expect(JSON.parse(readFileSync(file, 'utf8'))).to.deep.equal(JSON.parse(JSON.stringify(played)));
    expect(played.refusals).to.be.greaterThan(300);
  });
});
