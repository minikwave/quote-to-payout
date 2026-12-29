# How the page behaves

What the page does with amounts, with transactions that got no answer, and with old readings. None of it changes the contract.

## Amounts and totals

Amounts have six decimals. A line, and a total shared with an auditor, holds up to 18,446,744,073,709.551615, which is 64 bits. The contract adds totals up to that limit, so a shared total at the limit can stand for a larger sum. The page does not open a run whose quotes add up to more. That is a rule of the page: the contract takes such a run.

The payer's copy shows the total the way an auditor gets it, without cancelled lines. If the lines the payer opened add up to more, that sum has a row of its own. Whether everybody was paid in full never depends on a total.

## Transactions

As soon as the wallet returns a hash, it is listed under **Submitted transactions** as pending, confirmed, failed or unknown. Unknown means that no answer came in time. The transaction may still go through. After a reload the page looks up what is open. It never sends anything again by itself.

While a transaction has no answer, the page does not open the wallet for another one. When the answer arrives during a new attempt, that attempt stops once, so that somebody looks at the run first.

An action can take several transactions. If a later one is declined, the page says how many went through before it, and does not send the rest. Confirmed means that the call succeeded. What arrived is in the encrypted amounts of the run.

A transaction that was sped up or replaced in the wallet is shown with both hashes. One that was replaced while the page was closed can stay unknown and has to be looked up in the wallet.

The list belongs to one browser, network, contract and account. It holds hashes, addresses, the kind of action, run and line numbers, times and states. It never holds an amount, a signature, a proof or call data. Two tabs cannot send at the same time (Web Locks). Two devices can. A browser without site storage or Web Locks can read the page but sends nothing.

## Readings

A run and the test money page read themselves again every 12 seconds while somebody is looking, and say when they last did. The buttons keep working meanwhile, because every transaction is tried against the chain before the wallet opens. After a transaction of your own they wait for the first reading that knows of it. When a reading fails or is older than 30 seconds, the page says so and locks the buttons that send something until it has a new one.

## The list of runs

The list shows what is public: number, payer, lines, due date and the public answer. It reads 20 runs at a time, all at one block, and compares the hash of that block before and after. If a page fails, the rows above it stay and the same page can be tried again. If the block is gone, the list asks for a refresh.

## Where it is served

Serve it under a domain of your own. When a wallet connects, MetaMask 13.61 calls an address on a shared host malicious unless it has let that name through, whatever the page does. This is what its site check answered:

| Name | Answer |
|---|---|
| names that do not exist on up.railway.app, vercel.app, netlify.app, pages.dev, github.io, onrender.com, fly.dev, web.app and herokuapp.com | block |
| openzeppelin.github.io, zama-ai.github.io | block |
| ethereum.github.io, rainbowkit-example.vercel.app | no warning |
| names that do not exist on ordinary domains, one ending in .com and one in .xyz | no warning |

The served files with the served headers, opened under an ordinary name, went through a whole run in MetaMask without one warning. A new domain can still be flagged later for what is on it, so connect with MetaMask once after every move.

## Its tests

```bash
cd web
npm run test:unit       # the rules above, without a network
npm run test:frontend   # the page in a browser with a made-up chain: labels, lost answers, old readings, declined steps
cd .. && npm run e2e    # the page with seven people on the local twin
```
