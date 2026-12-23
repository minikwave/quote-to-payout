import { expect } from 'chai';
import { ethers, fhevm } from 'hardhat';
import { time } from '@nomicfoundation/hardhat-network-helpers';
import { DAY, setup, usdc } from './helpers';

type Env = Awaited<ReturnType<typeof setup>>;

describe('QuoteToPayout', () => {
  let e: Env;
  beforeEach(async () => {
    e = await setup();
  });

  /** Ask, and fetch the decrypted answer with its proof. */
  const ask = async (runId: bigint, who = e.payer) => {
    await e.q2p.connect(who).requestAnswer(runId);
    const id = await e.q2p.answerCount();
    return { id, ...(await decrypt(id)) };
  };
  const decrypt = async (id: bigint) => {
    const a = await e.q2p.getAnswer(id);
    const d = await fhevm.publicDecrypt([a.value]);
    return { answer: d.clearValues[a.value as `0x${string}`] as boolean, proof: d.decryptionProof };
  };

  describe('why it exists', () => {
    it('a confidential transfer over the balance succeeds and moves nothing', async () => {
      await e.fund(e.payer, usdc(100));
      const enc = await fhevm.createEncryptedInput(await e.token.getAddress(), e.payer.address).add64(usdc(500)).encrypt();
      const tx = await e.token.connect(e.payer)['confidentialTransfer(address,bytes32,bytes)'](e.alice.address, enc.handles[0], enc.inputProof);
      expect((await tx.wait())!.status).to.equal(1);
      expect(await e.balance(e.alice)).to.equal(0n);
      expect(await e.balance(e.payer)).to.equal(usdc(100));
    });

    it('the order says so: the payment is recorded, nothing arrived, all of it is short', async () => {
      await e.fund(e.payer, usdc(100));
      await e.operator(e.payer);
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(500) }]);
      const receipt = await (await e.pay(e.payer, first, usdc(500))).wait();
      expect(receipt!.status).to.equal(1);
      for (const who of [e.payer, e.alice]) {
        expect(await e.view(first, who)).to.deep.equal({ quoted: usdc(500), paid: 0n, short: usdc(500), complete: false, payments: 1 });
      }
    });
  });

  describe('paying an order', () => {
    beforeEach(async () => {
      await e.fund(e.payer, usdc(10_000));
      await e.operator(e.payer);
    });

    it('adds partial payments up and closes the order when the quote is covered', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(1_000) }]);
      expect(await e.view(first, e.alice)).to.deep.equal({ quoted: usdc(1_000), paid: 0n, short: usdc(1_000), complete: false, payments: 0 });
      await e.pay(e.payer, first, usdc(700));
      expect(await e.view(first, e.alice)).to.deep.equal({ quoted: usdc(1_000), paid: usdc(700), short: usdc(300), complete: false, payments: 1 });
      await e.pay(e.payer, first, usdc(300));
      expect(await e.view(first, e.payer)).to.deep.equal({ quoted: usdc(1_000), paid: usdc(1_000), short: 0n, complete: true, payments: 2 });
      expect(await e.balance(e.alice)).to.equal(usdc(1_000));
    });

    it('keeps an overpayment visible and the shortfall at zero', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }]);
      await e.pay(e.payer, first, usdc(130));
      expect(await e.view(first, e.alice)).to.deep.equal({ quoted: usdc(100), paid: usdc(130), short: 0n, complete: true, payments: 1 });
    });

    it('one unit short is short', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }]);
      await e.pay(e.payer, first, usdc(100) - 1n);
      expect(await e.view(first, e.alice)).to.deep.include({ short: 1n, complete: false });
    });

    it('pays exactly the shortfall without being told an amount', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(1_000) }]);
      await e.pay(e.payer, first, usdc(250));
      await e.q2p.connect(e.payer).payShortfall(first);
      expect(await e.view(first, e.alice)).to.deep.equal({ quoted: usdc(1_000), paid: usdc(1_000), short: 0n, complete: true, payments: 2 });
      // Once complete, running it again moves nothing.
      await e.q2p.connect(e.payer).payShortfall(first);
      expect(await e.balance(e.alice)).to.equal(usdc(1_000));
    });

    it('never holds tokens itself', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(10) }]);
      await e.pay(e.payer, first, usdc(10));
      expect(await e.token.confidentialBalanceOf(e.at)).to.equal(ethers.ZeroHash);
    });

    it('stops when the payer has not made it an operator, or the permission ran out', async () => {
      await e.fund(e.bob, usdc(10));
      const { first } = await e.openRun(e.bob, [{ to: e.alice.address, amount: usdc(10) }]);
      await expect(e.pay(e.bob, first, usdc(10))).to.be.revertedWithCustomError(e.token, 'ERC7984UnauthorizedSpender');
      await e.operator(e.bob, (await e.now()) + 100);
      await time.increase(200);
      await expect(e.pay(e.bob, first, usdc(10))).to.be.revertedWithCustomError(e.token, 'ERC7984UnauthorizedSpender');
    });

    it('only the payer can choose an amount', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(10) }]);
      await expect(e.pay(e.alice, first, usdc(10))).to.be.revertedWithCustomError(e.q2p, 'NotPayer');
      await expect(e.q2p.connect(e.outsider).payShortfall(first)).to.be.revertedWithCustomError(e.q2p, 'NotAllowedToPay');
    });

    it('refuses an encrypted amount made for someone else', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(10) }]);
      const stolen = await e.enc64(e.bob, usdc(10));
      await expect(e.q2p.connect(e.payer).pay(first, stolen.handle, stolen.proof)).to.be.reverted;
    });
  });

  describe('who can read what', () => {
    it('payer and payee only; not another payee, not an outsider, not the agent', async () => {
      await e.fund(e.payer, usdc(100));
      await e.operator(e.payer);
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(40) }, { to: e.bob.address, amount: usdc(60) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(100));
      await e.q2p.connect(e.agent).payShortfall(first);
      const o = await e.q2p.getOrder(first);
      expect(await e.read64(o.paid, e.payer)).to.equal(usdc(40));
      expect(await e.read64(o.paid, e.alice)).to.equal(usdc(40));
      for (const who of [e.bob, e.outsider, e.agent]) {
        for (const h of [o.quoted, o.paid, o.short]) await expect(e.read64(h, who)).to.be.rejected;
        await expect(e.readBool(o.complete, who)).to.be.rejected;
      }
    });

    it('a viewer reads the order before and after later payments', async () => {
      await e.fund(e.payer, usdc(100));
      await e.operator(e.payer);
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(50) }]);
      await expect(e.q2p.connect(e.outsider).addViewer(first, e.viewer.address)).to.be.revertedWithCustomError(e.q2p, 'NotParty');
      await e.q2p.connect(e.alice).addViewer(first, e.viewer.address);
      expect(await e.view(first, e.viewer)).to.deep.include({ quoted: usdc(50), paid: 0n });
      await e.pay(e.payer, first, usdc(20));
      expect(await e.view(first, e.viewer)).to.deep.include({ paid: usdc(20), short: usdc(30) });
      await e.q2p.connect(e.payer).addViewer(first, e.bob.address);
      await e.q2p.connect(e.payer).addViewer(first, e.outsider.address);
      await expect(e.q2p.connect(e.payer).addViewer(first, e.agent.address)).to.be.revertedWithCustomError(e.q2p, 'TooManyViewers');
    });
  });

  describe('an agent that runs payouts without seeing an amount', () => {
    beforeEach(async () => {
      await e.fund(e.payer, usdc(10_000));
      await e.operator(e.payer);
    });

    it('pays what is short, inside a budget only the payer can read', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(400) }, { to: e.bob.address, amount: usdc(500) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(1_000));
      await e.q2p.connect(e.agent).payShortfall(first);
      await e.q2p.connect(e.agent).payShortfall(first + 1n);
      expect(await e.view(first, e.alice)).to.deep.include({ paid: usdc(400), complete: true });
      expect(await e.view(first + 1n, e.bob)).to.deep.include({ paid: usdc(500), complete: true });
      const a = await e.q2p.getAgent(e.payer.address, e.agent.address);
      expect(await e.read64(a.budget, e.payer)).to.equal(usdc(100));
      await expect(e.read64(a.budget, e.agent)).to.be.rejected;
    });

    it('pays several orders in one transaction, each inside what is left of the budget', async () => {
      const { first } = await e.openRun(e.payer, [e.alice, e.bob, e.viewer].map((w, i) => ({ to: w.address, amount: usdc(100 * (i + 1)) })));
      await e.setAgent(e.payer, e.agent.address, usdc(450));
      await e.q2p.connect(e.agent).payShortfalls([first, first + 1n, first + 2n]);
      expect((await e.view(first, e.payer)).complete).to.equal(true);
      expect((await e.view(first + 1n, e.payer)).complete).to.equal(true);
      expect(await e.view(first + 2n, e.payer)).to.deep.include({ paid: 0n, short: usdc(300), complete: false });
      const a = await e.q2p.getAgent(e.payer.address, e.agent.address);
      expect(await e.read64(a.budget, e.payer)).to.equal(usdc(150));
      await expect(e.q2p.connect(e.payer).payShortfalls([])).to.be.revertedWithCustomError(e.q2p, 'BadCount');
      await expect(e.q2p.connect(e.payer).payShortfalls(Array(7).fill(first))).to.be.revertedWithCustomError(e.q2p, 'BadCount');
    });

    it('cannot be the payee of the order it pays', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.agent.address, amount: usdc(1) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(10));
      await expect(e.q2p.connect(e.agent).payShortfall(first)).to.be.revertedWithCustomError(e.q2p, 'NotAllowedToPay');
    });

    it('moves nothing when the budget does not cover the shortfall, and leaves the budget alone', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(400) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(399));
      const r = await (await e.q2p.connect(e.agent).payShortfall(first)).wait();
      expect(r!.status).to.equal(1);
      expect(await e.view(first, e.payer)).to.deep.include({ paid: 0n, short: usdc(400), complete: false });
      const a = await e.q2p.getAgent(e.payer.address, e.agent.address);
      expect(await e.read64(a.budget, e.payer)).to.equal(usdc(399));
    });

    it('does not spend the budget when the balance is too low', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(20_000) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(50_000));
      await e.q2p.connect(e.agent).payShortfall(first);
      const a = await e.q2p.getAgent(e.payer.address, e.agent.address);
      expect(await e.read64(a.budget, e.payer)).to.equal(usdc(50_000));
      expect(await e.view(first, e.alice)).to.deep.include({ paid: 0n, complete: false });
    });

    it('works only on orders of the payer who set it, until the date, and until it is removed', async () => {
      const mine = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(1) }]);
      await e.fund(e.bob, usdc(5));
      await e.operator(e.bob);
      const other = await e.openRun(e.bob, [{ to: e.alice.address, amount: usdc(1) }]);
      await e.setAgent(e.payer, e.agent.address, usdc(10), (await e.now()) + 1_000);
      await e.q2p.connect(e.agent).payShortfall(mine.first);
      await expect(e.q2p.connect(e.agent).payShortfall(other.first)).to.be.revertedWithCustomError(e.q2p, 'NotAllowedToPay');
      await time.increase(2_000);
      await expect(e.q2p.connect(e.agent).payShortfall(mine.first)).to.be.revertedWithCustomError(e.q2p, 'NotAllowedToPay');
      await e.setAgent(e.payer, e.agent.address, usdc(10));
      await e.q2p.connect(e.payer).removeAgent(e.agent.address);
      await expect(e.q2p.connect(e.agent).payShortfall(mine.first)).to.be.revertedWithCustomError(e.q2p, 'NotAllowedToPay');
    });
  });

  describe('one public yes or no for a run', () => {
    beforeEach(async () => {
      await e.fund(e.payer, usdc(1_000));
      await e.operator(e.payer);
    });

    it('publishes yes when every order is paid in full', async () => {
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }, { to: e.bob.address, amount: usdc(200) }]);
      await e.q2p.connect(e.payer).payShortfalls([first, first + 1n]);
      const { id, answer, proof } = await ask(runId);
      expect(answer).to.equal(true);
      const { askedAt } = await e.q2p.getAnswer(id);
      await expect(e.q2p.connect(e.outsider).publishAnswer(id, true, proof)).to.emit(e.q2p, 'AnswerPublished').withArgs(id, runId, true, askedAt, 2);
      expect((await e.q2p.getRun(runId)).settled).to.equal(true);
      await expect(e.q2p.publishAnswer(id, true, proof)).to.be.revertedWithCustomError(e.q2p, 'NoOpenRequest');
    });

    it('publishes no when one order is short, and the proof cannot carry the other answer', async () => {
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }, { to: e.bob.address, amount: usdc(200) }]);
      await e.q2p.connect(e.payer).payShortfall(first);
      await e.pay(e.payer, first + 1n, usdc(199));
      const { id, answer, proof } = await ask(runId);
      expect(answer).to.equal(false);
      await expect(e.q2p.publishAnswer(id, true, proof)).to.be.reverted;
      await e.q2p.publishAnswer(id, false, proof);
      const a = await e.q2p.getAnswer(id);
      expect([a.published, a.paidInFull, (await e.q2p.getRun(runId)).settled]).to.deep.equal([true, false, false]);
    });

    it('an answer is about the moment it was asked, and nobody can block or replace it', async () => {
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }], (await e.now()) + DAY);
      await time.increase(DAY + 1);
      const asked = await ask(runId, e.alice);
      expect(asked.answer).to.equal(false);
      // The payer sends empty payments and asks again. The payee's answer still goes on chain.
      await e.pay(e.payer, first, 0n);
      await e.q2p.connect(e.payer).payShortfall(first);
      expect(await e.q2p.latestAnswer(runId)).to.equal(asked.id);
      const again = await ask(runId);
      expect(again.answer).to.equal(true);
      expect(await e.q2p.latestAnswer(runId)).to.equal(again.id);
      await e.q2p.connect(e.alice).publishAnswer(asked.id, false, asked.proof);
      expect((await e.q2p.getRun(runId)).settled).to.equal(false);
      await e.q2p.publishAnswer(again.id, true, again.proof);
      expect((await e.q2p.getRun(runId)).settled).to.equal(true);
      expect((await e.q2p.getAnswer(asked.id)).askedAt).to.be.lessThan((await e.q2p.getAnswer(again.id)).askedAt);
    });

    it('lets a payee ask only after the due date, and an outsider never', async () => {
      const { runId } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }], (await e.now()) + 3 * DAY);
      await expect(e.q2p.connect(e.alice).requestAnswer(runId)).to.be.revertedWithCustomError(e.q2p, 'NotDueYet');
      await time.increase(3 * DAY + 1);
      await expect(e.q2p.connect(e.outsider).requestAnswer(runId)).to.be.revertedWithCustomError(e.q2p, 'NotParty');
      expect((await ask(runId, e.alice)).answer).to.equal(false);
    });

    it('makes only the answer public: the order handles stay closed', async () => {
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }]);
      await e.q2p.connect(e.payer).payShortfall(first);
      const { id } = await ask(runId);
      const o = await e.q2p.getOrder(first);
      expect((await e.q2p.getAnswer(id)).value).to.not.equal(o.complete);
      for (const h of [o.quoted, o.paid, o.short, o.complete]) await expect(fhevm.publicDecrypt([h])).to.be.rejected;
    });

    it('leaves cancelled orders out', async () => {
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(100) }, { to: e.bob.address, amount: usdc(200) }]);
      await e.q2p.connect(e.payer).cancel(first + 1n);
      await e.q2p.connect(e.payer).payShortfall(first);
      expect((await ask(runId)).answer).to.equal(true);
      await expect(e.pay(e.payer, first + 1n, 1n)).to.be.revertedWithCustomError(e.q2p, 'Cancelled');
    });
  });

  describe('showing only what is needed', () => {
    it('a payee proves at least X to one verifier, across runs', async () => {
      await e.fund(e.payer, usdc(10_000));
      await e.operator(e.payer);
      const jan = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(3_000) }, { to: e.bob.address, amount: usdc(1) }]);
      const feb = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(3_200) }]);
      await e.q2p.connect(e.payer).payShortfall(jan.first);
      await e.q2p.connect(e.payer).payShortfall(feb.first);
      const ids = [jan.first, feb.first];
      const prove = async (threshold: bigint) => {
        await (await e.q2p.connect(e.alice).proveAtLeast(ids, threshold, e.viewer.address)).wait();
        const p = await e.q2p.getProof(await e.q2p.proofCount());
        expect([p.payee, p.verifier, p.threshold, [...p.orderIds]]).to.deep.equal([e.alice.address, e.viewer.address, threshold, ids]);
        return p;
      };
      const yes = await prove(usdc(6_200));
      const no = await prove(usdc(6_200) + 1n);
      expect(await e.readBool(yes.value, e.viewer)).to.equal(true);
      expect(await e.readBool(no.value, e.viewer)).to.equal(false);
      await expect(e.readBool(yes.value, e.outsider)).to.be.rejected;
      // The verifier has to see who paid: Alice could have paid herself from another account.
      for (const id of yes.orderIds) expect((await e.q2p.getRun((await e.q2p.getOrder(id)).runId)).payer).to.equal(e.payer.address);
      const o = await e.q2p.getOrder(jan.first);
      await expect(e.read64(o.paid, e.viewer)).to.be.rejected;
      await expect(e.q2p.connect(e.alice).proveAtLeast([jan.first, jan.first], 1n, e.viewer.address)).to.be.revertedWithCustomError(e.q2p, 'BadCount');
      await expect(e.q2p.connect(e.bob).proveAtLeast([jan.first], 1n, e.viewer.address)).to.be.revertedWithCustomError(e.q2p, 'NotPayee');
    });

    it('a payer shows an auditor the total of a run and no single order', async () => {
      await e.fund(e.payer, usdc(1_000));
      await e.operator(e.payer);
      const { runId, first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(300) }, { to: e.bob.address, amount: usdc(450) }]);
      await e.q2p.connect(e.payer).payShortfall(first);
      await expect(e.q2p.connect(e.payer).shareRunTotal(runId, e.viewer.address)).to.emit(e.q2p, 'RunTotalShared').withArgs(runId, e.viewer.address, 2n);
      const total = await e.q2p.getTotal(runId, e.viewer.address);
      expect(total.orders).to.equal(2n);
      expect(await e.read64(total.quoted, e.viewer)).to.equal(usdc(750));
      expect(await e.read64(total.paid, e.viewer)).to.equal(usdc(300));
      await expect(e.read64(total.paid, e.alice)).to.be.rejected;
      expect((await e.q2p.getTotal(runId, e.bob.address)).sharedAt).to.equal(0n);
      const o = await e.q2p.getOrder(first);
      await expect(e.read64(o.paid, e.viewer)).to.be.rejected;
      await expect(e.q2p.connect(e.alice).shareRunTotal(runId, e.viewer.address)).to.be.revertedWithCustomError(e.q2p, 'NotPayer');
      const single = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(5) }]);
      await expect(e.q2p.connect(e.payer).shareRunTotal(single.runId, e.viewer.address)).to.be.revertedWithCustomError(e.q2p, 'BadCount');
    });
  });

  describe('opening and closing', () => {
    it('opens a full run of twenty orders with one proof', async () => {
      const rows = Array.from({ length: 20 }, (_, i) => ({ to: ethers.Wallet.createRandom().address, amount: usdc(i + 1) }));
      const { tx, first } = await e.openRun(e.payer, rows);
      const r = await tx.wait();
      expect(await e.q2p.orderCount()).to.equal(20n);
      expect(await e.view(first + 19n, e.payer)).to.deep.include({ quoted: usdc(20), short: usdc(20) });
      expect(r!.gasUsed).to.be.lessThan(16_000_000n);
    });

    it('checks the inputs', async () => {
      const due = (await e.now()) + DAY;
      const one = await fhevm.createEncryptedInput(e.at, e.payer.address).add64(1n).encrypt();
      const open = (payees: string[], handles: Uint8Array[], when = due) => e.q2p.connect(e.payer).openRun(payees, handles, one.inputProof, when, ethers.ZeroHash);
      await expect(open([], [])).to.be.revertedWithCustomError(e.q2p, 'BadCount');
      await expect(open([e.alice.address, e.bob.address], one.handles)).to.be.revertedWithCustomError(e.q2p, 'BadCount');
      await expect(open([e.payer.address], one.handles)).to.be.revertedWithCustomError(e.q2p, 'BadAddress');
      await expect(open([ethers.ZeroAddress], one.handles)).to.be.revertedWithCustomError(e.q2p, 'BadAddress');
      await expect(open([e.alice.address], one.handles, 1)).to.be.revertedWithCustomError(e.q2p, 'BadDueDate');
      await expect(e.q2p.getOrder(99)).to.be.revertedWithCustomError(e.q2p, 'UnknownOrder');
      await expect(e.q2p.getRun(99)).to.be.revertedWithCustomError(e.q2p, 'UnknownRun');
      await expect((await ethers.getContractFactory('QuoteToPayout')).deploy(ethers.ZeroAddress)).to.be.reverted;
    });

    it('records the payee accepting, and does not cancel after that', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: usdc(1) }, { to: e.bob.address, amount: usdc(1) }]);
      await expect(e.q2p.connect(e.bob).accept(first)).to.be.revertedWithCustomError(e.q2p, 'NotPayee');
      await expect(e.q2p.connect(e.alice).accept(first)).to.emit(e.q2p, 'OrderAccepted').withArgs(first, e.alice.address);
      await expect(e.q2p.connect(e.payer).cancel(first)).to.be.revertedWithCustomError(e.q2p, 'AlreadyStarted');
      await expect(e.q2p.connect(e.alice).cancel(first + 1n)).to.be.revertedWithCustomError(e.q2p, 'NotPayer');
      await expect(e.q2p.connect(e.payer).cancel(first + 1n)).to.emit(e.q2p, 'OrderCancelled').withArgs(first + 1n);
    });

    it('a zero quote is complete from the start', async () => {
      const { first } = await e.openRun(e.payer, [{ to: e.alice.address, amount: 0n }]);
      expect(await e.view(first, e.alice)).to.deep.include({ quoted: 0n, short: 0n, complete: true });
    });
  });
});
