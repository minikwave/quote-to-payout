# What stays encrypted, and who can open it

Every amount in Quote to Payout is a ciphertext on the chain. The contract computes on ciphertexts and decides who may ask the key network to decrypt which one. This page lists every value, and then what the chain shows anyway.

## Encrypted values

| Value | Who can open it | When access is given |
|---|---|---|
| Quoted amount of a line | payer, its payee, readers added to the line | when the run is opened, or the reader is added |
| Arrived so far | the same | again after every payment, because every payment makes a new ciphertext |
| Still short | the same | again after every payment |
| Paid in full, per line | the same | again after every payment |
| Budget of a paying agent | payer only, not the agent | when it is given, and after every payment from it |
| Totals of a run (quoted, arrived) | payer and the auditor it names | when the payer shares them |
| "At least X" answer | the payee and one verifier | when the payee proves it |
| "Every line was paid in full" | everybody | when the payer, or after the due date a payee, asks |

`test/QuoteToPayout.test.ts` checks both sides of each row: the people listed can decrypt, and another payee, the agent, an outsider and the auditor cannot. `test/example.test.ts` does it again after each step of a whole run and counts 390 refused requests. `npm run testnet` asks once more on the testnet itself: it opens twelve values as the people they belong to, and checks that five others are refused.

Access cannot be taken back. A reader who was added keeps what they could open, and gets the values after later payments too.

## What the chain shows to everybody

- The addresses of the payer, the payees, agents, readers, auditors and verifiers, and when each of them was named.
- How many lines a run has, its due date, whether a line was accepted or cancelled, and how many payments were made into it. A payment that moved nothing looks like any other.
- A hash of whatever the parties agreed on. If the text can be guessed, the hash can be checked against the guess.
- The threshold of an "at least" proof and the lines it is about. They are public on purpose: the verifier has to know what was asked, and who paid. A payee should round the threshold down.
- Every amount that goes from public USDC into the confidential token, or back out. Someone who makes exactly 1,000 private and then pays one person has told everyone the amount.

## What can be worked out from what is shared

- **Totals shared twice.** An auditor who gets the totals before and after one payment knows that payment. The page says so where the payer shares them.
- **Small runs.** In a run of two, a payee who also sees the totals knows the other line. Totals need at least two lines; the contract refuses one.
- **The public "no".** In a run with one line, "not paid in full" is about that line.
- **Repeated proofs.** Someone who gets "at least" proofs with different thresholds closes in on the amount. Only the payee can make them.
- **An agent that is also paid.** It could read its budget off its own payments, so the contract refuses that. An agent and a payee who talk to each other still learn whether the budget covered that line. No contract can stop people from talking.

## What the answers do not say

- **"I was paid at least X" does not say who paid.** Anybody can pay themselves from a second account. The proof names the lines, so the verifier sees the paying accounts, and has to judge whether they are who the payee says they are.
- **"Every line was paid in full" is about the quotes the payer entered.** A payer could enter less than was agreed. Who accepted their quote is public, line by line, and a payee who did not accept has not agreed to anything.

## Two details that surprised us

- Before the first payment, "arrived" is the encrypted constant zero. The whole network shares one ciphertext for it, so more people than listed above can open it. It says what the public payment count says: nothing was sent. From the first payment on the value is the line's own.
- The page asks for "quoted" and "arrived" and works out the other two, so a run of 20 lines fits into two requests. Every hidden amount is drawn at the same width, so the drawing gives nothing away.

## Who has to be trusted

- The Zama network: its operators compute on the ciphertexts, and its key network decrypts only what the contract allowed. Together, enough of its key holders could decrypt more.
- The token contract. Quote to Payout believes the token about how much it moved.
- The page, as with any page that handles amounts before they are encrypted. It runs in the visitor's browser and sends amounts nowhere in the clear; names given to addresses stay in that browser.
