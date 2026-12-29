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
| A real wallet | MetaMask 13.61 with a new wallet that had never seen the network, on the local twin: 13 confirmations from connecting to the published answer. This found a refusal no test wallet had shown; `npm run e2e` now covers it |
| The testnet's own service, from a browser | encrypting two amounts, and getting a public yes or no with a proof that the testnet's verifier accepts: see `web/e2e/relayer.live.ts` |
| BNB Smart Chain testnet deployment | deployed on 26 December 2026; the recorded run and transaction receipts are in `deployments/bsc-testnet.json` |
| Still outstanding | additional wallet/mobile coverage and an independent audit. The recorded deployment run is not a claim that every check has been rerun for the latest frontend |

The local twin has the chain id of the testnet, and Zama's contracts at the addresses and in the version they have there. They are the cleartext edition Zama publishes for tests: it stores plain values, and checks every signature, permission and limit like the real one. The page and the scripts run the same code on both.

## Run it

Needs Node 22.

```bash
npm ci && npm test                 # contract tests
npm run testnet:local              # deploy and walk one run from start to finish, on the local twin
npm run rehearse                   # the same contract on a copy of BNB Smart Chain testnet

cd web && npm ci && npx playwright install chromium && cd ..
npm run e2e                        # the page, with seven people, in a real browser
npm run local                      # the twin alone. Then: cd web && npx vite --mode local-chain
npm run film                       # two and a half minutes of video with captions. Needs ffmpeg
```

The front page needs no wallet. It shows a run recorded from the contract: `test/example.test.ts` plays it, lets five readers ask for every value after every step, and fails when the page would show anything else.

Frontend recovery checks are separate from the chain integration suite:

```bash
cd web
npm run test:unit                  # transaction lifecycle, recovery and run-state rules; no network
npm run test:frontend              # offline browser fixtures; requires Playwright Chromium
npm run build                     # complete frontend typecheck and production bundle
```

`test:frontend` intercepts the RPC locally and uses an unsigned, synthetic wallet response. It covers run labels, cancelled selections, duplicate readers, individual agent removal, refresh recovery, stale polling and partial batches. It neither sends to a chain nor exercises the encryption service. The original `e2e` suite keeps its own local-chain configuration and excludes these fixtures.

## Existing testnet deployment

Quote to Payout is already deployed on BNB Smart Chain testnet (chain 97) at [`0x4d8d98E87234d8d17518C94F4895A36B9444b12a`](https://testnet.bscscan.com/address/0x4d8d98E87234d8d17518C94F4895A36B9444b12a). The deployment manifest records 26 December 2026 at 04:03:29 UTC, block 150659629 and [deployment transaction `0x820417dd34c29da4d240ef322f484947e9837783f57985f976243f94aeab7ba1`](https://testnet.bscscan.com/tx/0x820417dd34c29da4d240ef322f484947e9837783f57985f976243f94aeab7ba1). `web/src/deployment.json` points the page to this deployment and run 1.

The commands below are for an intentional deployment workflow; editing or building the frontend does not require running them. A frontend build also has to be released by its static host: the copy embedded in the Receipts site is a separate artifact.

```bash
npm run testnet:account            # an account for this only. Its key stays in .env, which git ignores
npm run testnet                    # deploys, then takes one run all the way through with real encryption
npm run testnet:source             # publishes the source on Sourcify, and writes the file BscScan asks for
```

`npm run testnet` needs 0.01 test BNB. It opens every amount as the person it belongs to, checks that the others are refused, and writes the addresses and transactions to `deployments/bsc-testnet.json`. If a step fails, run it again: it keeps the contract. `npm run film -- --testnet` then films the page there, with six more accounts, and needs another 0.01.

The page takes the address from `web/src/deployment.json`, which the script fills in. Build it with `cd web && npm run build` and put `web/dist` on any static host. Send these two headers with it and the encryption uses all cores of the visitor's computer: `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: require-corp`.

## Amounts and totals

The page uses six decimal places. Each stored line amount and each total shared with an auditor has an unsigned 64-bit unit limit: **18,446,744,073,709.551615** at this precision. The contract adds shared totals up to that limit. A shared value at the limit can mean either that exact amount or a larger sum.

The new-run form and the frontend action check the sum of the positive entered quotes before encryption. A new run must fit the supported aggregate limit; larger batches must be reduced or split into separate runs. This is a frontend entry rule and does not change the deployed contract or runs made elsewhere.

The live payer copy and recorded example use the same limited **Run total** convention as an auditor's shared snapshot, excluding cancelled lines. If the payer's opened line values sum to more, a separate **Sum of displayed lines** row preserves that sum. It sums the stored line values the payer can see, not a reconstruction of all historical transfers: an individual stored paid value also stops at the same limit. Auditor snapshots keep their original sharing time and reveal no line amount or uncapped sum. Payment completion continues to use each line and the public answer, independently of these display totals. Existing payment and recovery actions remain available under their existing conditions.

## Recovering interrupted actions

Once the wallet returns a transaction hash, the page displays it immediately under **Submitted transactions**. Pending, confirmed, failed and unknown are distinct states. A timeout leaves the outcome unknown; it does not mean the transaction failed. Reconnecting the same account or refreshing the page checks saved hashes without resending. If an earlier submission resolves during a new attempt, the attempt stops so the user can review the updated run or balance first.

Multi-transaction actions keep each submitted step. If a later wallet request is declined, earlier confirmations remain visible as a partially completed action. The remaining steps are never resumed automatically. A confirmed receipt says that the call succeeded, while the run's encrypted amounts still determine what actually arrived.

History is scoped to this browser, network, deployment and account. It stores only public transaction hashes, account addresses, fixed action labels, available run/line IDs, timestamps and statuses. Amounts, calldata, signatures, proofs and decrypted values are not stored in the journal. Older entries and actions without a run/line target remain explicitly unidentified; a run opened just before an interrupted receipt read may require finding its ID from the transaction or run list.

Before opening the wallet, the page merges current browser storage, rechecks unresolved submissions and uses a Web Lock for the account until the new hash is saved. Tabs receive storage updates, and hashes have separate storage records so an old aggregate index cannot erase another tab's transaction. Live synchronization preserves an in-progress flow; only a true page restart marks unfinished work as interrupted. These controls coordinate tabs on the same origin; they do not coordinate another device or site. Wallet submissions require available site storage and a browser context that supports Web Locks. If storage fails after a hash has already been returned, the page keeps it in memory and warns the user to keep its link.

Replacements detected during the receipt wait retain both links; an already-replaced hash that a node can no longer find after a refresh remains unknown and needs review in the wallet or explorer. There is no automatic override or resubmission of an unknown transaction. Changing accounts, wallet providers or reconnecting stops subsequent unsigned steps of an old action while existing hashes continue to be tracked. Opened proof results are attached to their proof, account and provider; SDK clients are cached separately for each provider/account without changing the encryption implementation.

The run shows its last successful reading and an explicit stale/error state when refresh fails. Write controls wait for a fresh reading. The run list distinguishes **No (published)**, **Asked, not published**, **Not asked yet** and **Yes**.

## Browsing older runs

The list first reads at most 20 public run summaries. **Load up to 20 older runs** reads the next page only when requested. A cursor records the network, deployment, block number and hash, run count and next ID boundary. Every contract read on those pages uses that same block number; the page checks the saved block hash before and after the reads. Refresh starts a new snapshot so later runs and answers can appear.

A failed older-page read keeps the successful rows and the same cursor for retry. If the saved block changes or cannot be verified, the old rows stay visible and the page asks for a refresh. A failed refresh also keeps the old rows. Repeated clicks share the in-progress request, duplicate IDs are kept once, and a late response from an older reading cannot replace a newer refresh.

Only public run identifiers, payer, line count, due date and public answer status enter this list. It does not open or store line amounts, encrypted handles or private values. The existing manual run-number entry and live run detail remain available. This is a paged contract list, not an account-wide payer/payee/agent indexer, event archive or history export. A provider must support reads at the saved block; otherwise use Refresh list. The separate Receipts-hosted bundle still needs its own release.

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
| `docs/MAINNET.md` | what is missing before real money |

## Addresses it is built against

| BNB Smart Chain testnet (97) | |
|---|---|
| Confidential token | cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| Its public side | USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`, anyone can mint |
| ACL | `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36` |
| Quote to Payout | `0x4d8d98E87234d8d17518C94F4895A36B9444b12a` |

## Who makes it

The NXTN Engine team, which also runs NEXTON. Written for the BNB Privacy Hackathon, Zama track.

## License

MIT
