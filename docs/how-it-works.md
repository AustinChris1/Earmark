# How it works

## A wallet drive, in one breath

Someone names the bill, the amount, the coin and the wallet it pays. That wallet is written into a smart contract and can never change. Everyone pays their share from a link. Each payment goes **from the payer straight to that wallet in one transaction**, so the money is never held by Earmark, by the contract, or by whoever opened the drive.

The whole promise fits in three lines of the contract:

```solidity
d.raised += amount;
contributionOf[id][msg.sender] += amount;
IERC20(d.token).safeTransferFrom(msg.sender, d.destination, amount);
```

The transfer is `payer -> destination`. There is no withdraw, no owner and no upgrade path, and the tests assert the contract's balance is always zero. "We cannot run away with your money" is a property of the code, not a sentence in a document.

## A bill drive: Earmark pays the provider

A meter or a phone has no wallet to lock, so for those Earmark pays the bill itself.

1. **The price.** Earmark asks AbaPay for the live price of the bill. The drive collects that price plus 2%, in case the rate moves before it fills.
2. **The pool.** Shares go to Earmark's own wallet, which is the drive's locked destination.
3. **The payment.** When the drive is full, the agent pays AbaPay over x402: it signs one authorisation in USA₮ or USD₮ and AbaPay vends the bill.
4. **The receipt.** The meter token or airtime receipt is posted in the group. On a drive opened on the website, only the wallet that opened it can see the token.
5. **The change.** Whatever the bill did not use goes back to the people who paid, in proportion to what each paid.

> If the bill cannot be paid, everyone gets their share back. If AbaPay took the money but could not deliver, Earmark waits until AbaPay's refund is actually seen on chain before paying anyone back, so one drive is never refunded out of another drive's money.
>
> A phone top-up AbaPay cannot deliver has a backup, built and switched off for now: Earmark buys the same top-up from Bitrefill, paid in USDC on Base a second after bridging the price from Celo, before anyone is refunded. See the [Roadmap](roadmap.md#next).

Bill drives cover Nigerian electricity (Ikeja, Eko, Abuja and nine more), Nigerian airtime (MTN, Airtel, Glo, 9mobile) and **airtime for a phone in 140+ countries**: Claro, Movistar and Personal in Argentina, Claro, TIM and Vivo in Brazil, and so on. Abroad, only fixed-price top-ups are offered, so the price always comes from the plan, never from what someone typed.

## Paying in another currency

Say the drive collects USD₮ and you hold Argentine pesos.

1. The pay page asks Textile FX for a price and shows **the most you will send**: the quote plus 1%.
2. You send that to Earmark.
3. Earmark buys exactly the USD₮ your share needs on Textile, pays it into the drive, and **sends back the pesos it did not use**.
4. If the market moved past your maximum, nothing is swapped and everything comes back.

Where Textile has no direct route, Earmark goes through USD₮: Argentine pesos into a naira drive is wARS to USD₮ to cNGN. Colombian pesos (wCOP) swap the same way. A USA₮ drive, which is what most bills collect in, takes the same coins when Textile has makers for USD₮ into USA₮: USD₮ swaps straight in, and the rest go through USD₮ first. When that pair has no depth, the pay page says there is no price, and the drive is paid in USA₮. Mexican pesos, Chilean pesos, soles, shillings, euros and the Mento coins can be the coin a drive collects, and people pay that same coin, because Textile has no quote for them on Celo. The pay page opens on the coins that can pay this drive. Search finds every coin Earmark accepts. A coin that cannot pay is marked not accepted, with its country on it.

| The drive collects | It can also be paid in |
|---|---|
| USD₮ | USDC, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| USDC | USD₮, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| cNGN | USD₮, USDC, USA₮, wARS, wBRL, wCOP, IDRX |
| wARS, wBRL or wCOP | USD₮, USDC, USA₮, cNGN, IDRX and each other |
| IDRX | USD₮, USDC, USA₮, cNGN, wARS, wBRL, wCOP |
| USA₮ | USD₮, USDC, cNGN, wARS, wBRL, wCOP, IDRX |
| Anything else | That coin only |

## On five chains

A drive lives on one chain: Celo, Base, Arbitrum, Polygon or Optimism, picked when it opens. Each chain has its own copy of the contract, and everyone pays on the drive's chain, so the transfer is still payer to destination in one transaction. Celo carries every coin, bills, swaps and x402; on the other four a drive collects dollars (USDC, and USD₮ on Arbitrum and Polygon) and the rest of this page's Celo-only steps say so when asked.

## Every month, and shares that pay themselves

Whoever opened a drive can make it monthly: on the day they pick, Earmark opens that month's drive with the same coin, destination, amount and shares, prices a bill again, and posts it in the group. Only they can pause or stop it.

On a Celo collection, a member can let their own wallet pay their share. They make a wallet behind a passkey with Altana and grant Earmark one key that can only move the collection's coin, up to a monthly cap the wallet enforces on chain, for twelve months. Each month Earmark moves the share and pays it into the drive in the member's name; if the drive cannot take it, it goes back. Earmark keeps that key encrypted and wipes it when the member stops, and the member can also remove it from the wallet themselves.

## Paying from outside the chat

Nobody needs Telegram to pay. The pay link works in any wallet's browser on the drive's chain, and every open Celo drive is also an **x402 endpoint**: an agent or a script asks for the price, signs a payment in USDT, USDC or USAT, and Celo's facilitator settles it.

Earmark records who signed each x402 payment and forwards it into the drive **only once the token itself confirms that exact authorisation was used**. A payment that never settled can never be paid out of someone else's money.

## Telling other apps

When a payment lands, the drive fills or it closes, Earmark can send a signed POST to a URL. An agent adds one over the API; the wallet that opened a drive adds one from its page. Every drive also has a live badge, an image any website can show. The details are in [Build on Earmark](./build.md).

## Paying over time

A collector can split each share into instalments: daily, weekly, fortnightly or monthly. The agent nudges each person when theirs falls due, at most once a day, and never chases someone who already paid ahead. Instalment status is recomputed from the payments every time, so a restart cannot leave it wrong.

## A thrift round

A savings group can name one address and one date. `/round <address> <amount> <coin> <YYYY-MM-DD>` opens it, paying out in USD₮, USA₮, USDC, cNGN, wARS, wBRL, wCOP or IDRX; only the owner of this Earmark can. Without a coin it pays cNGN, as rounds first did. Textile's minimum is checked when the round opens, not on the date. On that date, USD₮ the round has tracked is swapped on Textile to that coin, or sent as it is for USD₮, and transferred to that address. Nothing else in the agent wallet is spent.

Tracked means two things only: an x402 seat whose authorisation the token has confirmed, or a pull from an Altana session. A plain transfer into the agent is not part of the round. The address cannot be one of the team's own wallets. Textile's firm quote sells at least 1 USD₮, so a smaller round cannot settle. The round also refuses to send unless the attribution tag is `celo_75d27c717f3d`.

`/round` on its own shows the status. `/round stop` ends it, and nothing more is swapped.

## Who may pay the seat

`GET /x402/round` asks for 1 USD₮. A request with no Self Agent ID gets `401` and no price. A signed agent is checked on Celo mainnet, then pays. That payment is recorded on the round. It is not forwarded into a drive.

This is separate from the passport check below, and it does not replace ERC-8004 agent 9806. Human payments on `/x402/drive/:id` are not gated.

The seat that paid was Self Agent ID 232, `0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527`. It was funded in [0x82763799…](https://celoscan.io/tx/0x8276379951b8b583806a3b4c0f0c235a373037d80f841beb7265989038f41ff7) and the seat settled in [0x84adeac0…](https://celoscan.io/tx/0x84adeac0c3cb2cfcb277c9dc3b54f6c3f72b1d8814b5f3cf21280b4552e5bb3f).

## A session with a limit

An Altana session can fund the same round. The live one allows 5 USD₮ and 5 USDC a day, may call only those two contracts, and expires on 31 December 2026. It cannot send the Textile swap. The agent wallet does, so the event tag is on that transaction.

The session wallet is `0x10968FFa3b16511a2B6B15E0BEb6afC04F8e9284`. It was granted in [0xf126f575…](https://celoscan.io/tx/0xf126f5758423e5bcb701c58dd69f2456e7e353007668fdd59fe53e5e8c40fbd4) and pulled 1 USD₮ in [0x27889acc…](https://celoscan.io/tx/0x27889acca8f40b51b57aefd085dfe5d26bbd4cff69efba5aa123bd285f73602d).

## A standing order run by the owner's agents

The owner can set one bill to repeat on a schedule. Each run does three things, each signed by a different key:

1. The Altana session sends the run's USD₮ to the owner's Self agent, `0x0607eCDB…a527`. It sends only what the agent is short of, and stays inside the session's daily cap.
2. The Self agent pays the run's USD₮ bill drive over x402. Both the request for a price and the paying request carry its Self Agent ID signature, and the drive checks it with Self's SDK verifier on Celo mainnet.
3. Earmark pays AbaPay for the full drive, and the airtime arrives.

Before paying, the run reads the new drive back from the chain. The first read goes to Chainstack's node, bought on buy for one call and paid from the owner's Agent Vault wallet under the spending rules set there. If that read is not available, the public node is used instead.

A drive payment does not need a signature. When one is sent, a valid one names the payment `Self agent <id>` and is listed at `/api/self-payments`, and an invalid one is refused before any price. An unsigned payer cannot take that name.

Each run is recorded before anything moves, so a restart cannot pay twice. The owner can stop it from the chat. It repeats drive #17's ₦200 bill until 7 December 2026, capped at 0.30 USD₮ a run.

## Signing in

`/signin` and an https address fills a login stored in Agent Vault. The password stays there, and Earmark does not fill a card. Only the owner of this Earmark can run it.

## Proof of personhood

A drive names where money must land, so the risk is someone publishing a fake landlord. A collector can prove they are a real person once with [Self](https://self.xyz): a passport or ID is read on their own phone, and Self mints a badge to their wallet. Earmark never sees the document. Self does not accept every document yet, so the check is not enforced everywhere.

## Who does what

| Who | Does | Never does |
|---|---|---|
| Collector | Names the bill and where it goes, sets shares | Holds anyone's money, or changes the destination |
| Payer | Pays a share from their own wallet, in their own money | Sends money to a person and hopes |
| Earmark agent | Announces, nudges, keeps the tally, swaps, pays bills | Holds money on a wallet drive |
