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

Bill drives cover Nigerian electricity (Ikeja, Eko, Abuja and nine more), Nigerian airtime (MTN, Airtel, Glo, 9mobile) and **airtime for a phone in 140+ countries**: Claro, Movistar and Personal in Argentina, Claro, TIM and Vivo in Brazil, and so on. Abroad, only fixed-price top-ups are offered, so the price always comes from the plan, never from what someone typed.

## Paying in another currency

Say the drive collects USD₮ and you hold Argentine pesos.

1. The pay page asks Textile FX for a price and shows **the most you will send**: the quote plus 1%.
2. You send that to Earmark.
3. Earmark buys exactly the USD₮ your share needs on Textile, pays it into the drive, and **sends back the pesos it did not use**.
4. If the market moved past your maximum, nothing is swapped and everything comes back.

Where Textile has no direct route, Earmark goes through USD₮: Argentine pesos into a naira drive is wARS to USD₮ to cNGN. Colombian pesos (wCOP) swap the same way. A USA₮ drive, which is what most bills collect in, takes the same coins: USD₮ swaps straight into USA₮, and the rest go through USD₮ first. Mexican pesos, Chilean pesos, soles, shillings, euros and the Mento coins can be the coin a drive collects, and people pay that same coin, because Textile has no quote for them on Celo. The pay page opens on the coins that can pay this drive. Search finds every coin Earmark accepts. A coin that cannot pay is marked not accepted, with its country on it.

| The drive collects | It can also be paid in |
|---|---|
| USD₮ | USDC, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| USDC | USD₮, USA₮, cNGN, wARS, wBRL, wCOP, IDRX |
| cNGN | USD₮, USDC, USA₮, wARS, wBRL, wCOP, IDRX |
| wARS, wBRL or wCOP | USD₮, USDC, USA₮, cNGN, IDRX and each other |
| IDRX | USD₮, USDC, USA₮, cNGN, wARS, wBRL, wCOP |
| USA₮ | USD₮, USDC, cNGN, wARS, wBRL, wCOP, IDRX |
| Anything else | That coin only |

## Paying from outside the chat

Nobody needs Telegram to pay. The pay link works in any Celo wallet's browser, and every open drive is also an **x402 endpoint**: an agent or a script asks for the price, signs a payment in USDT, USDC or USAT, and Celo's facilitator settles it.

Earmark records who signed each x402 payment and forwards it into the drive **only once the token itself confirms that exact authorisation was used**. A payment that never settled can never be paid out of someone else's money.

## Paying over time

A collector can split each share into instalments: daily, weekly, fortnightly or monthly. The agent nudges each person when theirs falls due, at most once a day, and never chases someone who already paid ahead. Instalment status is recomputed from the payments every time, so a restart cannot leave it wrong.

## A thrift round

A savings group can name one address and one date. `/round <address> <cNGN> <YYYY-MM-DD>` opens it. On that date, USD₮ the round has tracked is swapped on Textile to cNGN and transferred to that address. Nothing else in the agent wallet is spent.

Tracked means two things only: an x402 seat whose authorisation the token has confirmed, or a pull from an Altana session. A plain transfer into the agent is not part of the round. The address cannot be one of the team's own wallets. Textile's firm quote sells at least 1 USD₮, so a smaller round cannot settle. The round also refuses to send unless the attribution tag is `celo_75d27c717f3d`.

`/round` on its own shows the status. `/round stop` ends it, and nothing more is swapped.

## Who may pay the seat

`GET /x402/round` asks for 1 USD₮. A request with no Self Agent ID gets `401` and no price. A signed agent is checked on Celo mainnet, then pays. That payment is recorded on the round. It is not forwarded into a drive.

This is separate from the passport check below, and it does not replace ERC-8004 agent 9806. Human payments on `/x402/drive/:id` are not gated.

The seat that paid was Self Agent ID 232, `0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527`. It was funded in [0x82763799…](https://celoscan.io/tx/0x8276379951b8b583806a3b4c0f0c235a373037d80f841beb7265989038f41ff7) and the seat settled in [0x84adeac0…](https://celoscan.io/tx/0x84adeac0c3cb2cfcb277c9dc3b54f6c3f72b1d8814b5f3cf21280b4552e5bb3f).

## A session with a limit

An Altana session can fund the same round. The live one allows 5 USD₮ and 5 USDC a day, may call only those two contracts, and expires on 31 December 2026. It cannot send the Textile swap. The agent wallet does, so the event tag is on that transaction.

The session wallet is `0x10968FFa3b16511a2B6B15E0BEb6afC04F8e9284`. It was granted in [0xf126f575…](https://celoscan.io/tx/0xf126f5758423e5bcb701c58dd69f2456e7e353007668fdd59fe53e5e8c40fbd4) and pulled 1 USD₮ in [0x27889acc…](https://celoscan.io/tx/0x27889acca8f40b51b57aefd085dfe5d26bbd4cff69efba5aa123bd285f73602d).

## Signing in

`/signin` and an https address fills a login stored in Agent Vault. The password stays there. Earmark does not fill a card. On 28 November 2026 this signed in at <https://www.outreachy.org/login/>.

## Settled corridors

Each row is USD₮ sold on Textile by the agent `0x178977E82c4Df50D5a7465F4495170DFF9275363` and delivered to `0xC2F694688500FbCD0F78bBcBc1BDeb3d5A3e8272`. The tag is on every swap. Mexican pesos (wMXN) have no maker online, so that pair was not swapped. The last IDRX row sold 1.05 USD₮. Textile will not buy IDRX back below 18,451, and the earlier 18,443.45 was short of that. The thrift command itself pays cNGN. The other coins are the same Textile path a drive already uses.

| Coin | Received | Swap | Delivery |
|---|---|---|---|
| cNGN | 1,438.469451 | [0xa590f091…](https://celoscan.io/tx/0xa590f091a7a5736f86ddb3762b79541d7ef91d67b148c549b385267b1009e2aa) | [0x597c3851…](https://celoscan.io/tx/0x597c38513563f3d7b7abac385fc170fb3e1df1459406673f4c7d632583358af8) |
| cNGN | 1,438.719917 | [0x7815ffb7…](https://celoscan.io/tx/0x7815ffb7aebc13b723249356842451bbc376a8743175baf17a303a1602349c6e) | [0x20669c88…](https://celoscan.io/tx/0x20669c88fbda7eac9654bd0106a13b2364820339e242014b1208c01e32e6ead7) |
| cNGN | 1,440.569022 | [0x80a09b80…](https://celoscan.io/tx/0x80a09b80e008c6f28aba0c46db791be0f8d2616a401885c648210e72a1f722af) | [0x76fd164f…](https://celoscan.io/tx/0x76fd164f36db303f5ad29f54c02b24bca6ed81e2a5e361de71d810622a3b74a0) |
| IDRX | 18,443.45 | [0x3925a488…](https://celoscan.io/tx/0x3925a4886c257890d6028da912f07bd82064fd0f4ff649e85e3f379b9ee719e6) | [0xd97f0219…](https://celoscan.io/tx/0xd97f0219c8c75d0e06aaa2e4b644b381f383ceb9cb52f53f23c817c325b950e6) |
| IDRX | 19,381.71 | [0xd3542305…](https://celoscan.io/tx/0xd35423057e54b381c306adc2e601ed69e04c31a7a0b85a96e62d880ce3d94b4a) | [0xe5e5610a…](https://celoscan.io/tx/0xe5e5610a7dc7719d2e91fc7eb4e20925b2c2186c061f345cee2e93db5308a87b) |
| wARS | 1,743.304813002062740079 | [0x6719565f…](https://celoscan.io/tx/0x6719565f2089d57c20398b375f03e912c62110f208910903e277767b5073ee43) | [0xc1c86273…](https://celoscan.io/tx/0xc1c86273b14d86235e3c4085fe18e7d790bea3e7e54afadff0acbc490519d6de) |
| wBRL | 5.559169395089412322 | [0xf4212288…](https://celoscan.io/tx/0xf4212288385b3fc3b5c5bd72d5157e16bf27b6989ae86c961510ab2b59848737) | [0xcef08e4a…](https://celoscan.io/tx/0xcef08e4aefdde3393b7dfb90e85104bd44816c1cb28e5663acb487a6fefa83b6) |
| wCOP | 3,471.96524565570696337 | [0x060ac05f…](https://celoscan.io/tx/0x060ac05f9d4fe39f2f347aba6dd480ef7794b2987a5851a4805b09fa2e885abb) | [0x613860d0…](https://celoscan.io/tx/0x613860d0fa5cb8cd17d5971cdcdb7f4d88f09300c6e3a50c4752d2bd54ce99dd) |

The wBRL delivery is a plain transfer. That token reverts when the attribution suffix is attached, so the tag is on the swap only. The first two cNGN deliveries, 2,877.189368 together, were later sent on by that wallet. The 1,440.569022 cNGN row is a separate payment.

## Proof of personhood

A drive names where money must land, so the risk is someone publishing a fake landlord. A collector can prove they are a real person once with [Self](https://self.xyz): a passport or ID is read on their own phone, and Self mints a badge to their wallet. Earmark never sees the document. Self does not accept every document yet, so the check is not enforced everywhere.

## Who does what

| Who | Does | Never does |
|---|---|---|
| Collector | Names the bill and where it goes, sets shares | Holds anyone's money, or changes the destination |
| Payer | Pays a share from their own wallet, in their own money | Sends money to a person and hopes |
| Earmark agent | Announces, nudges, keeps the tally, swaps, pays bills | Holds money on a wallet drive |
