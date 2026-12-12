# How it works

**In short:** the wallet is locked when the drive opens, every payment goes straight there, and when Earmark has to hold money for a bill, it gives back whatever it doesn't use.

## A wallet drive, in one breath

Ada wants to collect ₦450,000 for her mum's rent. She names the drive, the amount, the coin, and the landlord's wallet. That wallet is written into a smart contract (a small program on the blockchain that nobody can edit), and from then on it can never change.

Everyone gets a pay link. When Emeka pays his share, the money goes **from Emeka's wallet straight to the landlord's wallet, in one step**. It never sits with Earmark, with the contract, or with Ada.

The whole promise is three lines of that contract:

```solidity
d.raised += amount;
contributionOf[id][msg.sender] += amount;
IERC20(d.token).safeTransferFrom(msg.sender, d.destination, amount);
```

Line three is the important one: it moves money from the payer to the destination. There's no "withdraw", no owner and no way to upgrade the contract, and the tests check that its balance is always zero. "We can't run off with your money" isn't a promise in a document. It's how the code works.

The copies on Base, Arbitrum, Polygon and Optimism add one more check: they look at the destination's balance before and after, and refuse the payment if less than the full amount arrived.

## A bill drive: Earmark pays the provider

A prepaid meter or a phone number has no wallet to lock. So for bills, Earmark pays the provider itself.

1. **The price.** Earmark asks AbaPay, its bill provider, for the live price. The drive collects that price plus 2%, in case the rate moves before it fills.
2. **The pot.** Shares go to Earmark's own wallet, which is the drive's locked destination.
3. **The payment.** When the drive is full, Earmark pays AbaPay and AbaPay delivers the bill.
4. **The receipt.** The meter token or airtime receipt is posted in the group. On a drive opened on the website, only the wallet that opened it can see the token.
5. **The change.** Whatever the bill didn't use goes back to the people who paid, in proportion to what each put in.

> **If the bill can't be paid, everyone gets their share back.** If AbaPay took the money but couldn't deliver, Earmark waits until AbaPay's refund actually arrives before paying anyone back. That way one drive is never refunded with another drive's money.

### A backup for phone top-ups

Sometimes AbaPay's airtime supplier is down. Since 12 December 2026, Earmark doesn't give up straight away. For a phone top-up, it tries **Bitrefill** before refunding anyone:

- the same network, matched by name, and refused if there's any doubt;
- exactly the amount the group collected for, never a bigger package.

Bitrefill doesn't accept payment on Celo, so Earmark moves the exact price to its own wallet on Base in about a second (through a bridge called Relay, for a few cents) and pays there. If Bitrefill fails too, its refund comes back, gets bridged home, and everyone is paid back. The few cents the bridge kept is the only difference.

The first real one: ₦500 of MTN airtime, delivered in 28 seconds ([bridge](https://celoscan.io/tx/0x55929b83566757b710957acb4284f0ed74c61a429b92f817aa7b693b6f672a6c), [payment on Base](https://basescan.org/tx/0xf7c406abe056deba33e393b7c6f6b82ffac5953b0be0cc69673a57c7adb5e2c3)).

### What bills it covers

- **Nigerian electricity:** Ikeja, Eko, Abuja and nine more
- **Nigerian airtime:** MTN, Airtel, Glo, 9mobile
- **Airtime for a phone in 140+ countries:** Claro, Movistar and Personal in Argentina, Claro, TIM and Vivo in Brazil, and many more. Abroad, only fixed-price top-ups are offered, so the price always comes from the plan, never from a number someone typed.

## Paying in another currency

Say the drive collects USD₮ and you hold Argentine pesos.

1. The pay page asks Textile FX, a currency exchange on Celo, for a price, and shows **the most you'll send**: the quote plus 1%.
2. You send that to Earmark.
3. Earmark buys exactly the USD₮ your share needs, pays it into the drive, and **sends back the pesos it didn't use**.
4. If the price moved past your maximum, nothing is swapped and everything comes back.

Here's what each drive can be paid in:

| The drive collects | You can also pay in |
|---|---|
| USD₮ | USDC, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| USDC | USD₮, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| cNGN | USD₮, USDC, USA₮, wARS, wBRL, wCOP, IDRX |
| wARS, wBRL or wCOP | USD₮, USDC, USA₮, cNGN, IDRX and each other |
| IDRX | USD₮, USDC, USA₮, cNGN, wARS, wBRL, wCOP |
| USA₮ | USD₮, USDC, cNGN, wARS, wBRL, wCOP, IDRX |
| Anything else | That coin only |

Where there's no direct route, Earmark goes through USD₮: pesos into a naira drive become USD₮ first, then cNGN. Some coins (Mexican pesos, Chilean pesos, soles, shillings, euros and the Mento coins) can be what a drive collects, but have no swap price yet, so people pay in that same coin. The pay page shows the coins that work for each drive first, and marks the rest "not accepted".

## On five chains

A drive lives on one network: Celo, Base, Arbitrum, Polygon or Optimism. Each has its own copy of the contract, and everyone pays on the drive's network, so it's still one step from payer to destination.

Celo carries every coin, bills, swaps and agent payments. On the other four, a drive collects dollars (USDC everywhere, plus USD₮ on Arbitrum and Polygon) and pays the locked wallet. Ask for a Celo-only feature on another network and Earmark says so in plain words.

## Every month, and shares that pay themselves

Whoever opened a drive can make it monthly. On the day they pick, Earmark opens that month's drive with the same coin, wallet, amount and shares, prices a bill again, and posts it in the group. Only they can pause or stop it.

On a Celo collection, a member can go further and let their own wallet pay their share:

1. They make a wallet with Altana, unlocked with a passkey (their face or fingerprint), no seed phrase.
2. They give Earmark one key that can **only** move the collection's coin, **only** up to a monthly cap, for twelve months. The wallet itself enforces those limits on chain.
3. Each month Earmark pays their share into the drive in their name. If the drive can't take it, it goes back.

Earmark keeps that key encrypted and wipes it when the member stops. The member can also remove it from their wallet themselves.

## Paying from outside the chat

Nobody needs Telegram to pay. The pay link works in any wallet's browser.

On Celo, every open drive is also an **x402 endpoint**, which is a fancy way of saying an AI agent or a script can pay it with no screen at all. It asks for the price, signs a payment in USDT, USDC or USAT, and Celo settles it. Earmark only passes the payment into the drive **once the coin itself confirms that exact payment went through**, so a payment that never settled can never be paid out of someone else's money.

## Telling other apps

When a payment lands, a drive fills, or it closes, Earmark can send a signed message (a webhook) to an app's server. Every drive also has a live badge, a little picture of its progress that any website can show. The details are in [Build on Earmark](./build.md).

## Paying over time

A collector can split each share into instalments: daily, weekly, fortnightly or monthly. Earmark nudges each person when theirs is due, at most once a day, and never chases someone who already paid ahead. It works out who has paid from the chain every time, so a restart can't get it wrong.

## Proof that a collector is a real person

The risk with a locked wallet is someone posing as a landlord. A collector can prove they're a real person once with [Self](https://self.xyz): their passport or ID is read on their own phone, and Self gives their wallet a badge. Earmark never sees the document. Self doesn't accept every document yet (Nigerian passports say "coming soon"), so the check isn't required everywhere.

## Who does what

| Who | Does | Never does |
|---|---|---|
| Collector | Names the bill and where it goes, sets shares | Holds anyone's money, or changes the destination |
| Payer | Pays a share from their own wallet, in their own money | Sends money to a person and hopes |
| Earmark | Announces, nudges, keeps the tally, swaps, pays bills | Holds money on a wallet drive |

## The owner's tools from the hackathons

A few features were built for Celo hackathons and only Earmark's owner can run them. They're here so nothing is hidden.

- **A thrift round** (`/round`): one locked address and one date. On that date, dollars the round collected from agents are swapped and sent only to that address. A paying agent needs a Self Agent ID; one without gets turned away before any price.
- **The owner's daily top-up:** the owner's Altana session funded their Self agent, which paid a ₦200 airtime bill drive each day. It ran until 7 December 2026, and the session was then revoked.
- **Signing in** (`/signin`): fills a login stored in Agent Vault. The password stays in Agent Vault, and Earmark never fills a card.

The transactions behind each are in the README's hackathon record.
