import test from 'node:test';
import assert from 'node:assert/strict';
import { activeScope, checkSelectedAccount, sameWallet, scopedClient } from '../src/chain/wallet-scope.ts';

test('the same account through another provider gets another client', async () => {
  const cache = scopedClient();
  const first = { provider: {}, address: '0xABC' };
  const second = { provider: {}, address: '0xABC' };
  let calls = 0;
  const load = async () => ({ number: ++calls });
  assert.equal(await cache(first, load), await cache({ ...first, address: '0xabc' }, load));
  assert.notEqual(await cache(first, load), await cache(second, load));
  assert.equal(calls, 2);
});

test('account, provider and disconnected scopes are distinct for opened values', () => {
  const wallet = { provider: {}, address: '0xABC' };
  assert.equal(sameWallet(wallet, { ...wallet, address: '0xabc' }), true);
  assert.equal(sameWallet(wallet, { ...wallet, address: '0xDEF' }), false);
  assert.equal(sameWallet(wallet, { provider: {}, address: wallet.address }), false);
  assert.equal(sameWallet(wallet, undefined), false);
});

test('a failed client initialization is retried only in its own scope', async () => {
  const cache = scopedClient();
  const first = { provider: {}, address: '0xABC' };
  const second = { provider: {}, address: '0xABC' };
  const ready = await cache(second, async () => ({ ready: true }));
  await assert.rejects(cache(first, async () => { throw new Error('not ready'); }));
  const retried = await cache(first, async () => ({ ready: true }));
  assert.notEqual(retried, ready);
  assert.equal(await cache(second, async () => { throw new Error('should stay cached'); }), ready);
});

test('changing account or provider stops the next unsigned step, including a connection in progress', () => {
  const scope = activeScope();
  const first = { provider: {}, address: '0xABC' };
  scope.set(first);
  assert.doesNotThrow(() => scope.assert(first));
  scope.set(undefined);
  assert.throws(() => scope.assert(first), /wallet changed/);
  const replacement = { provider: {}, address: first.address };
  scope.set(replacement);
  assert.throws(() => scope.assert(first), /wallet changed/);
  assert.doesNotThrow(() => scope.assert(replacement));
  const reconnected = { ...replacement };
  scope.set(reconnected);
  assert.throws(() => scope.assert(replacement), /wallet changed/);
  assert.doesNotThrow(() => scope.assert(reconnected));
  scope.set({ ...replacement, address: '0xDEF' });
  assert.throws(() => scope.assert(replacement), /wallet changed/);
});

test('a missing account-change event cannot authorize a step for the old selected account', async () => {
  const scope = activeScope();
  const wallet = { provider: {}, address: '0xABC' };
  scope.set(wallet);
  await checkSelectedAccount(wallet, scope, async () => ['0xabc']);
  await assert.rejects(checkSelectedAccount(wallet, scope, async () => ['0xDEF']), /different account/);
  await assert.rejects(checkSelectedAccount(wallet, scope, async () => []), /no account/);
  await assert.rejects(checkSelectedAccount(wallet, scope, async () => { scope.set(undefined); return ['0xABC']; }), /wallet changed/);
});
