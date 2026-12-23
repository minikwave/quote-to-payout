# Before real money

What is ready for BNB Smart Chain mainnet, what is not, and how each point was checked.

| Point | State |
|---|---|
| Confidential network on BNB mainnet | Its three contracts are there: ACL `0xf54F39596A0CADd7b6f3611053e710CC334f5bc9`, coprocessor `0x2bD8708Aab9DE5D65f52E351893878e4D6a0db25`, key verifier `0x38956e8Cf7Fd93C1EC70740b14Ba81CB75cFa06F`. Checked by reading their code from two public nodes |
| Contract configuration | Done. The contract picks the addresses by chain id; `test/config.test.ts` compares them with the first library release that lists them |
| A confidential stablecoin on BNB mainnet | Open. Zama's public token list has a file for BNB testnet and none for mainnet that we could find. The contract takes any ERC-7984 token at deployment |
| Browser library | `@zama-fhe/sdk` 3.10.0 knows BNB testnet by name. For mainnet the page needs a chain entry with the addresses above and an API key for the relayer, kept on a server |
| Limits per transaction | Measured, see below |
| Fees | Open. Mainnet charges for encryption and decryption requests on top of gas; we have not measured what a run costs |
| Audit | Open, and required. The contract is 500 lines, holds no money and has no owner, which keeps it small. Slither 0.11.6 and a second reading by us found nothing to change; neither replaces an audit |
| Key handling for a paying agent | Open. The agent is an ordinary account. Its budget limits what it can move, not where: it can only pay people the payer put on a run |

## Limits

The network caps the encrypted work of one transaction at 20,000,000 units in total and 5,000,000 along the longest chain of steps. These are the longest lists the contract accepts. Gas is from `npm run rehearse`, on a copy of BNB Smart Chain testnet with its real contracts. The work is measured by `npm test`, on the local FHEVM network.

| Call | Gas | Work in total | Longest chain |
|---|---|---|---|
| open a run, 20 lines to one person | 7.79M | 1.66M | 0.08M |
| pay one line, 3 readers | 1.04M | 1.32M | 0.79M |
| agent pays 6 lines | 4.88M | 10.14M | 3.86M |
| prove "at least" over 20 lines | 1.60M | 7.13M | 1.96M |
| share the totals of 20 lines | 2.79M | 14.02M | 1.85M |
| ask for the public answer, 20 lines | 0.63M | 0.48M | 0.48M |

Twenty different people cost about 0.4M more to open. Six lines per payment call is the limit of the chain of steps: each transfer builds on the balance the last one left. `test/limits.test.ts` fails if a change crosses a limit. Deploying the contract takes 3.5M gas, and one whole run of two lines, from test money to the published answer, 12M.

## What we would change first

- Let a payer cap a single payment of an agent, next to the total budget.
- Pay from more than one token per deployment, so a run can mix currencies.
- Read runs from an indexer. The page reads them one by one, which is fine for a test network.
