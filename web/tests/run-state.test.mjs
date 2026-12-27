import test from 'node:test';
import assert from 'node:assert/strict';
import { liveSelection, mayAsk, publicAnswerLabel } from '../src/pages/run-state.ts';

const payer = `0x${'A'.repeat(40)}`;
const payee = `0x${'B'.repeat(40)}`;
const orders = [{ id: 1n, payee, cancelled: false }, { id: 2n, payee, cancelled: false }];

test('cancelling the selected payment or reader line selects the first remaining live line', () => {
  assert.equal(liveSelection(orders, '2'), '2');
  const cancelled = orders.map((o) => ({ ...o, cancelled: o.id === 2n }));
  assert.equal(liveSelection(cancelled, '2'), '1');
  assert.equal(liveSelection(cancelled, '999'), '1');
  assert.equal(liveSelection(cancelled.map((o) => ({ ...o, cancelled: true })), '1'), '');
});

test('only a payee with a live line can ask after the due date; payer keeps its right', () => {
  const run = { payer, dueAt: 1000, orders };
  assert.equal(mayAsk(run, payee.toLowerCase(), 999), false);
  assert.equal(mayAsk(run, payee, 1000), true);
  const cancelled = { ...run, orders: orders.map((o) => ({ ...o, cancelled: true })) };
  assert.equal(mayAsk(cancelled, payee, 2000), false);
  assert.equal(mayAsk(cancelled, payer.toLowerCase(), 1), true);
  assert.equal(mayAsk(run, undefined, 2000), false);
});

test('public run statuses distinguish published no, unpublished answers and no request', () => {
  assert.equal(publicAnswerLabel(false, null), 'Not asked yet');
  assert.equal(publicAnswerLabel(false, { published: false, paidInFull: false }), 'Asked, not published');
  assert.equal(publicAnswerLabel(false, { published: true, paidInFull: false }), 'No (published)');
  assert.equal(publicAnswerLabel(true, null), 'Yes');
  assert.equal(publicAnswerLabel(false, { published: true, paidInFull: true }), 'Yes');
});
