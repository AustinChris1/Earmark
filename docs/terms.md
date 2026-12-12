# Terms of use

Plain words, matching what the code does. Last updated 30 November 2026.

## The short version

- Earmark is experimental software on Celo, Base, Arbitrum, Polygon and Optimism, offered as is. It is not a bank.
- **A wallet drive pays the address shown, and nobody can reverse it.** Check the destination before you pay.
- When Earmark holds money for a moment, for a bill, a swap or an agent's payment, anything it does not use goes back to whoever paid.
- Earmark charges no fee.
- If a payment goes wrong, tell us the transaction and we will sort it out.

## What Earmark is

Earmark is software and an agent on Celo, Base, Arbitrum, Polygon and Optimism. A group opens a collection, a "drive", for one named thing, and the drive's destination is written to a contract when it opens. The contract has no owner and no withdraw, so the destination cannot be changed afterwards by anyone, including Earmark.

It was built for Celo hackathons and is still young. It is not a bank, a money transmitter or an exchange, and it does not hold wallet drives' money.

## Using it

You are responsible for using Earmark lawfully where you live, and for being old enough there to make payments. Do not use it to collect money under false pretences, to hide where money comes from, to get around sanctions, or to attack the service.

Earmark guarantees that a drive's money reaches the address the drive names. It does not check who owns that address, and it does not guarantee that the address belongs to a school, a landlord or any other institution. Agree on the address with the people you are paying before the drive opens.

## When Earmark holds money

A wallet drive pays its destination in the same transaction, so Earmark never holds it. In these cases Earmark's wallet holds money for a while:

| Case | How long | What happens to the rest |
|---|---|---|
| **A bill drive** (airtime, electricity) | Until the provider is paid | Anything unused goes back to the people who paid, pro rata. If the bill cannot be delivered, everyone is refunded |
| **A payment in another coin** | The seconds a swap takes | What the swap does not use goes back. If the swap cannot run at the price you agreed to, your payment comes back |
| **An agent's payment over x402** | Until the payment settles and is forwarded into the drive | If it cannot be forwarded, for example because the drive filled or closed after you paid, it is kept on record and returned on request |
| **A thrift round** | Until the round's date | It is swapped and sent only to the round's locked address. A stopped round sends nothing |

A refund for a bill that failed can only follow once the provider's own refund arrives.

## Prices and fees

Earmark charges no fee. You pay:

- Celo network gas, usually a fraction of a cent.
- The provider's price for a bill. A bill drive collects 2% more than the price, in case it moves, and returns what is not used.
- Textile's swap fee of 0.01% when a payment is swapped. You are asked for up to 1% more than the quote, and what is not used comes back.

Prices move. Earmark shows the most you will pay before you pay it.

## Other services

Earmark works with other services, and each has its own terms:

| Service | What it does here |
|---|---|
| **Celo** | Runs the contract and settles every payment |
| **AbaPay** | Pays bills over x402 |
| **Textile FX** | Swaps one coin into another |
| **Ripio** | Lets you buy or cash out local money, in links you choose to open |
| **Self** | Checks a person or an agent, when you choose to verify |
| **Altana** | Lets a session you granted fund a thrift round or the owner's daily top-up, within the cap you set |
| **Agent Vault** | Holds the logins `/signin` uses, and its wallet pays Earmark's buy calls under the owner's spending rules. The password and the key stay there |
| **buy** | Sells Earmark the model that reads a typed sentence, and a backup node |
| **Telegram** | Hosts the bot and the group chat |

If one of them stops, the part of Earmark that uses it stops too. Earmark is not responsible for their outages, but it never pays out on a guess: a bill that cannot be delivered is refunded, and a swap that cannot run is returned.

## For agents paying over x402

Every open drive in USDC, USD₮ or USA₮ is an x402 endpoint: `GET /x402/drive/{code}?amt={amount}`. The caller must set the amount: at least 0.01, and no more than the drive still needs. A request without one is refused, so the route never names a price on its own. A drive that is closed or past its date refuses the request before any price is offered. A payment that has settled is final, and is forwarded into the drive.

## No warranty

Earmark is provided as is, without any warranty. To the extent the law allows, Earmark is not liable for losses from using it, including a payment sent to the wrong address, a price that moved, or a service it depends on being unavailable.

## Help, failed payments and refunds

- In a group: tell the bot what happened. A person reads it.
- Anywhere else: open an issue at [github.com/AustinChris1/Earmark](https://github.com/AustinChris1/Earmark/issues), or message [@useEarmark](https://x.com/useEarmark) on X.

Include the transaction hash or the drive's link. **Never send a private key or a seed phrase.** Nobody from Earmark will ever ask for one.

## Changes

These terms can change as Earmark does. The date at the top says when they last did.
