# Quote to Payout

![A payment run as the person who is paid sees it: the payment went through, 860.00 quoted, 0.00 arrived, 860.00 short. Every other line is scrambled.](web/public/cover.png)

**The payment went through. Did the money?** [Open the page](https://nexton-receipts-staging.up.railway.app/quote-to-payout/), no wallet needed.

A transfer of a confidential token hides its amount. It also hides its failure: a transfer bigger than the balance does not revert, it succeeds and moves zero, and nobody can see that from the chain. So on a confidential token a successful transaction is not proof of a payment.

Quote to Payout is a contract and a page for paying several people at once with an ERC-7984 token on BNB Smart Chain. It keeps, encrypted, what was agreed and what arrived, and gives each person only their part.

| Who | What they can open |
|---|---|
| Payer | every line of the run, and the budget it gave an agent |
| Payee | their own line: quoted, arrived, short, paid in full |
| Paying agent | nothing. It pays what is short, inside a budget it cannot read |
| Auditor | the two totals of a run, if the payer shares them |
| A verifier the payee chooses | a yes or no to "I was paid at least X", and who paid |
| Everybody | one word per run, once someone asks: was every line paid in full? |

## It runs on BNB Smart Chain testnet

| | |
|---|---|
| Contract | [`0x4d8d98E87234d8d17518C94F4895A36B9444b12a`](https://testnet.bscscan.com/address/0x4d8d98E87234d8d17518C94F4895A36B9444b12a), [source](https://repo.sourcify.dev/97/0x4d8d98E87234d8d17518C94F4895A36B9444b12a) with an exact match |
| [Run 1](https://nexton-receipts-staging.up.railway.app/quote-to-payout/#/run/1) | walked by a script. Every transaction is in `deployments/bsc-testnet.json` |
| [Run 4](https://nexton-receipts-staging.up.railway.app/quote-to-payout/#/run/4) | made on the page from six browsers, each with an account of its own. It is the one in the video |

## How it works

```mermaid
sequenceDiagram
  participant P as Payer
  participant Q as Quote to Payout
  participant T as Confidential token
  participant W as Payee
  participant A as Paying agent
  P->>Q: opens a run: encrypted quotes, one proof
  W->>Q: opens own quote, accepts it
  P->>Q: pays an encrypted amount
  Q->>T: move it from payer to payee
  T-->>Q: the encrypted amount that really moved
  Note over Q: arrived + moved, quoted - arrived, all encrypted
  A->>Q: pay what is short (names no amount)
  Q->>T: the shortfall if the budget covers it, else zero
  P->>Q: was every line paid in full?
  Q-->>P: one public yes or no, signed by the key network
```

1. The payer opens a run of up to 20 lines. The amounts are encrypted in the browser; one proof covers all of them.
2. Each payee opens their quote and accepts it.
3. The payer pays. The contract asks the token to move the amount and records **the amount the token says it moved**, not the amount that was asked for. If the balance was too low, that is an encrypted zero, and the line stays short.
4. Anyone the payer appoints can pay what is still short. The contract compares the encrypted shortfall with an encrypted budget and pays one or nothing. The agent learns neither.
5. The payer at any time, or a payee after the due date, can ask for one public answer: was every line paid in full? The key network decrypts that one bit and the contract checks its signatures.

The contract never holds money: tokens go straight from the payer to the payee. It has no owner, no fee and no upgrade path, and works with one token fixed at deployment.

## What has been checked

| | How |
|---|---|
| What the contract does, and who can read what | 33 tests: `npm test` |
| The contract against Zama's contracts on the testnet | the whole flow on a copy of BNB Smart Chain testnet, up to 20 lines and 6 payments at once, with inputs encrypted by the real service: `npm run rehearse` |
| The page | seven people with their own accounts in a real browser, on a local twin of the testnet: `npm run e2e` |
| A real wallet | MetaMask 13.61 with a new wallet that had never seen the network, on the testnet itself: 13 confirmations and less than two minutes from connecting to the published answer. It is run 5. The same on the local twin had found a refusal no test wallet showed; `npm run e2e` covers it now |
| The testnet's own service, from a browser | encrypting two amounts, and getting a public yes or no with a proof that the testnet's verifier accepts: see `web/e2e/relayer.live.ts` |
| The testnet itself, by a script | one run from the first quote to the public answer: 12 values opened by the people they belong to, 5 requests by others refused: `npm run testnet` |
| The testnet itself, on the page | six browsers, each with an account of its own and a wallet that signs without asking, from the first quote to the public answer. It is the video: `npm run film -- --testnet` |
| Not yet | wallets other than MetaMask, wallets on a phone, an audit |

The local twin has the chain id of the testnet, and Zama's contracts at the addresses and in the version they have there. They are the cleartext edition Zama publishes for tests: it stores plain values, and checks every signature, permission and limit like the real one. The page and the scripts run the same code on both.

## Run it

Needs Node 22.

```bash
npm ci && npm test                 # contract tests
npm run testnet:local              # deploy and walk one run from start to finish, on the local twin
npm run rehearse                   # the same contract on a copy of BNB Smart Chain testnet

cd web && npm ci && npx playwright install chromium && cd ..
npm run e2e                        # the page, with seven people, in a real browser
(cd web && npm run test:unit && npm run test:frontend)   # lost answers, old readings, declined steps
npm run local                      # the twin alone. Then: cd web && npx vite --mode local-chain
npm run film                       # two and a half minutes of video with captions. Needs ffmpeg
```

The front page needs no wallet. It shows a run recorded from the contract: `test/example.test.ts` plays it, lets five readers ask for every value after every step, and fails when the page would show anything else.

## Put it on the testnet yourself

```bash
npm run testnet:account            # an account for this only. Its key stays in .env, which git ignores
npm run testnet                    # deploys, then takes one run all the way through with real encryption
npm run testnet:source             # publishes the source on Sourcify, and writes the file BscScan asks for
```

`npm run testnet` needs 0.01 test BNB. It opens every amount as the person it belongs to, checks that the others are refused, and writes the addresses and transactions to `deployments/bsc-testnet.json`. If a step fails, run it again. As long as that file is there, it uses the contract named in it and only adds a run; move the file away to deploy your own. `npm run film -- --testnet` films the page there, with six more accounts, and needs another 0.01.

The page takes the address from `web/src/deployment.json`, which the script fills in. Build it with `cd web && npm run build` and put `web/dist` on any static host. Send these two headers with it and the encryption uses all cores of the visitor's computer: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`.

## What is where

| Path | What |
|---|---|
| `contracts/QuoteToPayout.sol` | the contract |
| `contracts/ZamaConfigByChain.sol` | the addresses of the confidential network on BNB Smart Chain, testnet and mainnet |
| `test/` | behaviour, who can read what, network limits, and the run on the front page |
| `scripts/local-chain.mjs`, `scripts/testnet.mjs` | the local twin, and the deployment with a full run |
| `scripts/rehearse.ts` | the rehearsal on a copy of the testnet |
| `scripts/film.mjs` | the video: six people in six browsers, filmed from the page itself |
| `web/` | the page: React, viem, the Zama SDK |
| `docs/PRIVACY.md` | what stays encrypted, who can decrypt it, what still leaks |
| `docs/PAGE.md` | what the page does with lost answers, old readings and big totals |
| `docs/MAINNET.md` | what is missing before real money |

## Addresses it is built against

| BNB Smart Chain testnet (97) | |
|---|---|
| Confidential token | cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| Its public side | USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`, anyone can mint |
| ACL | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |

## Who makes it

The NXTN Engine team, which also runs NEXTON. Written for the BNB Privacy Hackathon, Zama track.

## License

MIT
