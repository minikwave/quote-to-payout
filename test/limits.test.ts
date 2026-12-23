import { expect } from 'chai';
import { ethers, fhevm } from 'hardhat';
import { setup, usdc } from './helpers';

/** The network's limits on encrypted work in one transaction: in total, and along the longest chain of steps. */
const TOTAL = 20_000_000;
const DEPTH = 5_000_000;

describe('the heaviest calls stay inside the network limits', () => {
  it('open, pay, prove, share and ask with full lists', async () => {
    const e = await setup();
    await e.fund(e.payer, usdc(100_000));
    await e.operator(e.payer);
    const rows: Record<string, { gas: number; total: number; depth: number }> = {};
    const measure = async (name: string, tx: Promise<{ wait(): Promise<unknown> }>) => {
      const receipt = (await (await tx).wait()) as import('ethers').TransactionReceipt;
      const h = fhevm.computeTransactionHCU(receipt);
      rows[name] = { gas: Number(receipt.gasUsed), total: h.globalHCU, depth: h.maxHCUDepth };
    };
    const twenty = Array.from({ length: 20 }, (_, i) => ({ to: e.alice.address, amount: usdc(i + 1) }));
    const run = await e.openRun(e.payer, twenty);
    await measure('openRun, 20 orders', Promise.resolve(run.tx));
    const ids = twenty.map((_, i) => run.first + BigInt(i));
    await e.setAgent(e.payer, e.agent.address, usdc(1_000));
    for (const v of [e.viewer, e.bob, e.outsider]) await e.q2p.connect(e.payer).addViewer(run.first, v.address);
    await measure('pay, 3 viewers', e.pay(e.payer, run.first, usdc(0.5)));
    await measure('payShortfall by agent, 3 viewers', e.q2p.connect(e.agent).payShortfall(run.first));
    await measure('payShortfalls by agent, 6 orders', e.q2p.connect(e.agent).payShortfalls(ids.slice(1, 7)));
    await measure('proveAtLeast, 20 orders', e.q2p.connect(e.alice).proveAtLeast(ids, usdc(5), e.viewer.address));
    await measure('shareRunTotal, 20 orders', e.q2p.connect(e.payer).shareRunTotal(run.runId, e.viewer.address));
    await measure('requestAnswer, 20 orders', e.q2p.connect(e.payer).requestAnswer(run.runId));
    if (process.env.SHOW) console.table(rows);
    for (const [name, r] of Object.entries(rows)) {
      expect(r.total, `${name} total`).to.be.lessThan(TOTAL);
      expect(r.depth, `${name} depth`).to.be.lessThan(DEPTH);
      expect(r.gas, `${name} gas`).to.be.lessThan(16_000_000);
    }
    expect(ethers.isAddress(e.at)).to.equal(true);
  });
});
