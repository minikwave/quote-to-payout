import { expect } from 'chai';
import { readFileSync } from 'node:fs';

/** The three addresses a config function returns, in order: ACL, coprocessor, KMS verifier. */
const triple = (source: string, from: string): string[] => {
  const body = source.slice(source.indexOf(from));
  expect(body.length, from).to.be.greaterThan(0);
  return [...body.matchAll(/(ACLAddress|CoprocessorAddress|KMSVerifierAddress): (0x[0-9a-fA-F]{40})/g)].slice(0, 3).map((m) => m[2]);
};

describe('Zama addresses on BNB Smart Chain', () => {
  const ours = readFileSync('contracts/ZamaConfigByChain.sol', 'utf8');
  const theirs = readFileSync(require.resolve('fhevm-solidity-bnb/config/ZamaConfig.sol'), 'utf8');

  it('match the first library release that lists them', () => {
    expect(triple(ours, 'if (block.chainid == 97) {\n            return')).to.deep.equal(triple(theirs, 'function _getBscTestnetConfig()'));
    expect(triple(ours, 'if (block.chainid == 56) {\n            return')).to.deep.equal(triple(theirs, 'function _getBscConfig()'));
  });
});
