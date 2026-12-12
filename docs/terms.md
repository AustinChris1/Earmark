# Terms of use

**In short:** Earmark is young, free, experimental software, not a bank. A wallet drive can't be reversed, so check the address. When Earmark holds money for a bill or a swap, it gives back whatever it doesn't use. Last updated 12 December 2026.

## The short version

- Earmark is experimental software on Celo, Base, Arbitrum, Polygon and Optimism, offered as is. It's not a bank.
- **A wallet drive pays the address shown, and nobody can reverse it.** Check the destination before you pay.
- When Earmark holds money for a moment (for a bill, a swap or an agent's payment), anything it doesn't use goes back to whoever paid.
- Earmark charges no fee.
- If a payment goes wrong, tell us the transaction and we'll sort it out.

## What Earmark is

Earmark is software and an agent running on five blockchain networks. A group opens a collection, called a "drive", for one named thing, and the drive's destination is written to a contract when it opens. The contract has no owner and no withdraw, so nobody can change the destination afterwards, including Earmark.

It was built for Celo hackathons and it's still young. It isn't a bank, a money transmitter or an exchange, and it never holds a wallet drive's money.

## Using it

You're responsible for using Earmark lawfully where you live, and for being old enough there to make payments. Don't use it to collect money under false pretences, to hide where money comes from, to get around sanctions, or to attack the service.

Earmark guarantees that a drive's money reaches the address the drive names. It doesn't check who owns that address, and it can't guarantee the address belongs to a school, a landlord or anyone else. Agree on the address with the people you're paying before the drive opens.

## When Earmark holds money

A wallet drive pays its destination in the same step, so Earmark never holds it. In these cases Earmark's wallet holds money for a while:

| Case | For how long | What happens to the rest |
|---|---|---|
| **A purchase drive** (airtime, data, a gift card through Bitrefill) | Until it's bought | Anything unused goes back to the people who paid, on the drive's own chain. If it can't be bought, everyone is refunded |
| **A bill drive** (airtime, electricity) | Until the provider is paid | Anything unused goes back to the people who paid, in proportion. If the bill can't be delivered, everyone is refunded |
| **A payment in another coin** | The seconds a swap takes | What the swap doesn't use goes back. If the swap can't run at the price you agreed to, your payment comes back |
| **An agent's payment over x402** | Until it settles and is forwarded into the drive | If it can't be forwarded (say the drive filled or closed after you paid), it's kept on record and returned on request |
| **A thrift round** (owner only) | Until the round's date | It's swapped and sent only to the round's locked address. A stopped round sends nothing |

A refund for a failed bill can only follow once the provider's own refund arrives. When a phone top-up goes through the Bitrefill backup and Bitrefill refunds it, the money is bridged back first; the few cents the bridge keeps are the only difference.

## Prices and fees

Earmark charges no fee. You pay:

- Network gas, usually a fraction of a cent.
- The provider's price for a bill. A bill drive collects 2% more than the price, in case it moves, and returns what's not used.
- Textile's swap fee of 0.01% when a payment is swapped. You're asked for up to 1% more than the quote, and what's not used comes back.
- For a top-up bought through the Bitrefill backup, a few cents of bridge fees, taken from that 2% margin.
- Bitrefill's price for a purchase drive. The drive collects 5% more, plus 5 cents, or 15 cents when it has to bridge from Celo or Optimism, and returns what's not used.

A gift card is Bitrefill's product and the shop's: once its code is delivered to whoever opened the drive, using it, sharing it or losing it is between them, the shop and Bitrefill.

Prices move. Earmark shows the most you'll pay before you pay it.

## Other services

Earmark works with other services, each with its own terms:

| Service | What it does here |
|---|---|
| **Celo, Base, Arbitrum, Polygon, Optimism** | Run the contracts and settle every payment |
| **AbaPay** | Pays bills |
| **Bitrefill** | Sells the airtime, data and gift cards a purchase drive buys, and is the backup for phone top-ups |
| **Relay** | Moves a purchase's price to Base from Celo or Optimism, and back if it's refunded |
| **Textile FX** | Swaps one coin into another |
| **Ripio** | Lets you buy or cash out local money, in links you choose to open |
| **Self** | Checks a person or an agent, when you choose to verify |
| **Altana** | The wallet that pays your share each month, within the cap you set |
| **buy** | Sells Earmark the model that reads a typed sentence, and a backup node |
| **Agent Vault** | Holds the logins the owner's `/signin` uses. The password stays there |
| **Telegram** | Hosts the bot and the group chat |

If one of them stops, the part of Earmark that uses it stops too. Earmark isn't responsible for their outages, but it never pays out on a guess: a bill that can't be delivered is refunded, and a swap that can't run is returned.

## For agents paying over x402

Every open Celo drive in USDC, USD₮ or USA₮ is an x402 endpoint: `GET /x402/drive/{code}?amt={amount}`. The caller must set the amount: at least 0.01, and no more than the drive still needs. A request without one is refused, so the route never names a price on its own. A drive that's closed or past its date refuses before any price is offered. A payment that has settled is final, and is forwarded into the drive.

## No warranty

Earmark is provided as is, without any warranty. As far as the law allows, Earmark isn't liable for losses from using it, including a payment sent to the wrong address, a price that moved, or a service it depends on being unavailable.

## Help, failed payments and refunds

- In a group: tell the bot what happened. A person reads it.
- Anywhere else: open an issue at [github.com/AustinChris1/Earmark](https://github.com/AustinChris1/Earmark/issues), or message [@useEarmark](https://x.com/useEarmark) on X.

Include the transaction hash or the drive's link. **Never send a private key or a seed phrase.** Nobody from Earmark will ever ask for one.

## Changes

These terms can change as Earmark does. The date at the top says when they last did.
