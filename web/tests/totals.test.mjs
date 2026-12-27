import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_AMOUNT_UNITS as MAX, checkNewRunAmounts, requireNewRunAmounts, runTotals, sumAmounts, sumVisibleAmounts } from '../src/totals.ts';

const open = (value) => ({ kind: 'open', value });
const hidden = { kind: 'hidden' };
const sealed = { kind: 'sealed' };

test('ordinary quoted units and an empty accounting sum remain exact', () => {
  assert.deepEqual(sumAmounts([1_250_500_000n, 750_000_000n]), { lineSum: 2_000_500_000n, shared: 2_000_500_000n, exceedsLimit: false });
  assert.deepEqual(sumAmounts([]), { lineSum: 0n, shared: 0n, exceedsLimit: false });
});

test('the exact supported aggregate limit remains representable', () => {
  const values = [MAX - 1n, 1n];
  assert.deepEqual(sumAmounts(values), { lineSum: MAX, shared: MAX, exceedsLimit: false });
  assert.equal(checkNewRunAmounts(values).reason, null);
  assert.doesNotThrow(() => requireNewRunAmounts(values));
});

test('larger displayed-line sums are preserved beside a limited shared total', () => {
  const values = [MAX - 1n, 2n];
  assert.deepEqual(sumAmounts(values), { lineSum: MAX + 1n, shared: MAX, exceedsLimit: true });
  assert.deepEqual(sumVisibleAmounts(values.map(open)), { lineSum: open(MAX + 1n), shared: open(MAX), exceedsLimit: true });
  assert.equal(checkNewRunAmounts(values).reason, 'total-limit');
  assert.throws(() => requireNewRunAmounts(values), /run total exceeds the supported limit/);
});

test('new runs require at least one positive valid amount', () => {
  assert.equal(checkNewRunAmounts([]).reason, 'empty');
  for (const values of [[0n], [-1n], [MAX + 1n], [10n, null]]) assert.equal(checkNewRunAmounts(values).reason, 'invalid-amount');
  for (const values of [[], [0n], [-1n], [MAX + 1n]]) assert.throws(() => requireNewRunAmounts(values), /positive amount/);
  assert.equal(checkNewRunAmounts([1n, 10n]).reason, null);
});

test('the entered subtotal includes only valid line amounts while invalid lines keep submission unavailable', () => {
  assert.deepEqual(checkNewRunAmounts([1_000_000n, null, -1n, MAX + 1n]), { lineSum: 1_000_000n, shared: 1_000_000n, exceedsLimit: false, reason: 'invalid-amount' });
});

test('totals wait for every visible line to be opened', () => {
  assert.deepEqual(sumVisibleAmounts([open(1n), sealed]), { lineSum: sealed, shared: sealed, exceedsLimit: false });
  assert.deepEqual(sumVisibleAmounts([open(1n), sealed, hidden]), { lineSum: hidden, shared: hidden, exceedsLimit: false });
});

test('quoted and paid totals exclude cancelled lines and apply the same shared limit', () => {
  const result = runTotals([
    { cancelled: false, quoted: open(MAX - 1n), paid: open(20n) },
    { cancelled: false, quoted: open(2n), paid: open(30n) },
    { cancelled: true, quoted: open(MAX), paid: open(MAX) },
  ]);
  assert.deepEqual(result.quoted, { lineSum: open(MAX + 1n), shared: open(MAX), exceedsLimit: true });
  assert.deepEqual(result.paid, { lineSum: open(50n), shared: open(50n), exceedsLimit: false });
});

test('a run with no live lines has zero totals', () => {
  const zero = { lineSum: open(0n), shared: open(0n), exceedsLimit: false };
  assert.deepEqual(runTotals([{ cancelled: true, quoted: hidden, paid: hidden }]), { quoted: zero, paid: zero });
});
