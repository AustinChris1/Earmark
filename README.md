# Earmark

[![CI](https://github.com/AustinChris1/Earmark/actions/workflows/ci.yml/badge.svg)](https://github.com/AustinChris1/Earmark/actions/workflows/ci.yml)

**A group chat collects money for one bill, and the money can only go to the wallet the group locked in.**

Live on Celo and four more chains: Base, Arbitrum, Polygon and Optimism. The destination can be a wallet, or a bill with no wallet at all: a phone top-up or a meter, which the agent pays itself. A group can also buy airtime, data or a gift card together from any of the five chains. Everyone chips in whatever currency they hold, an AI agent can open a drive or settle a share, and any app can hear about each payment the moment it lands.

![Earmark: money that carries its destination](docs/images/r-hero.jpg)

## In one minute

A family is paying a child's school fees. Today someone collects everyone's share into their own account and promises to pay the school. Sometimes they do. Sometimes the money is needed for something urgent first, or the person stops answering. The transfer worked; the bill is still unpaid.

Earmark is a Telegram bot you add to that family group.

1. One person types what the bill is, how much, and the school's wallet address. The address is locked. It cannot be changed afterwards, not by them, not by us.
2. Everyone gets a link and pays their share from their own wallet.
3. Each payment goes **straight from the payer to the school** in a single transaction. Earmark never holds it.
4. The bot keeps score in the chat: who has paid, who has not, and it nudges the ones who have not.

If the school does not have a wallet, Earmark cannot pay it. It pays wallet addresses only, and it says so.

**Bills Earmark pays itself.** For Nigerian electricity and airtime, and for phone top-ups in 140+ countries (Claro, Movistar and Personal in Argentina; Claro, TIM and Vivo in Brazil), there is no wallet to lock, so Earmark pays the provider. The group collects into Earmark's wallet, and when the drive is full the agent pays the bill through [AbaPay](https://agents.abapays.com) over x402 and posts the meter token or receipt in the chat. Unused headroom goes back to the people who paid, and if the bill cannot be paid, everyone gets their share back. This is the one kind of drive where Earmark holds the money, and only until the bill is paid.

**Buy something together, from any chain.** A phone top-up or data bundle in 150+ countries, or a gift card for a shop (Bolt, Spar and Filmhouse in Nigeria; Uber, Target and Airbnb in the US; hundreds more). The group pays USDC into a drive on whichever chain it holds dollars on, and when the drive is full Earmark buys the item from [Bitrefill](https://www.bitrefill.com) with that money: paid directly on Base, Arbitrum and Polygon, bridged to Base through [Relay](https://relay.link) in about a second from Celo and Optimism. Unused money goes back on the same chain; a gift card's code goes only to whoever opened the drive. Bills that need an account number, like electricity, stay with AbaPay on Celo.

**Pay in your own money.** A relative in Buenos Aires, São Paulo or Bogotá pays in Argentine pesos (wARS), reais (wBRL) or Colombian pesos (wCOP), someone in Lagos in naira (cNGN), someone holding rupiah in IDRX, anyone else in USD₮, USDC or USA₮. Earmark swaps it on [Textile FX](https://textilecredit.com) into the coin the drive collects, and returns whatever the swap did not use. No Argentine pesos on chain yet? The pay page links straight into [Ripio](https://ramp.ripio.com) to buy them.

**On the chain you use.** A drive runs on Celo, Base, Arbitrum, Polygon or Optimism, picked when it opens. Each chain has its own copy of the contract, verified on Sourcify. Celo carries every coin, bills and swaps; elsewhere a drive collects dollars and pays the locked wallet directly.

**Every month, on its own.** Rent or a service charge opens again on the same day each month with the same destination and shares, and a member can let their own wallet pay their share up to a cap the wallet enforces.

**For apps and agents.** An agent with a Self Agent ID opens drives over an API or an MCP server. A webhook sends a signed POST when a drive is paid, fills or closes, and a live badge puts any drive's progress on a website. See [Build on Earmark](docs/build.md).

![Same lock, on the chain you use: Celo, Base, Arbitrum and Polygon](docs/images/r-chains.jpg)

<table>
<tr>
<td width="50%"><img src="docs/images/bill-paid.jpg" alt="A bill drive paid: MTN airtime, delivered by Earmark through AbaPay"></td>
<td width="50%"><img src="docs/images/swap-paid.jpg" alt="A cNGN drive paid in full, every share sent straight to the locked address"></td>
</tr>
<tr>
<td>A bill drive, paid: Earmark bought the airtime itself through AbaPay.</td>
<td>A cNGN drive, paid in full: every share went straight to the locked address.</td>
</tr>
</table>

The name: to earmark money is to set it aside for one purpose. The word comes from a notch cut into an animal's ear, which cannot be undone. The logo is that notch.

## Try it in two minutes

1. Open [@Earmarked_bot](https://t.me/Earmarked_bot) in Telegram, or add it to a group, and send `/menu`. Everything is buttons; no commands to remember.
2. Tap **➕ New drive**, pick the network and a coin, reply with the amount and the wallet it pays. Or tap **⚡ Pay a bill** (electricity or airtime: provider, number, amount), or **🛍 Airtime & gift cards** (what, country, product, amount, chain). Anything Earmark cannot pay itself goes to a drive locked to a trusted person's wallet, with a Ripio link for them to cash out.
3. Tap **➗ Split evenly**, then **Pay my share**. The pay page works in MetaMask, Rabby, Coinbase Wallet, Valora or MiniPay's built-in wallet, and on Celo offers pesos, reais, naira or dollars where the drive can swap them.
4. Tap **Who has paid**. Open the explorer link on any payment: **To** is the locked wallet, never the Earmark contract.

No Telegram? All of it, bill drives included, works from the browser at <https://earmark.chat/app> with your own wallet. Typed shortcuts still work in the bot (`/new 2 USDT 0xYourWallet September rent`, `/bill mtn 08031234567 500`).

## What is live

| Piece | Where |
|---|---|
| Agents at Work | [Best Stablecoin Adoption](https://x.com/celo/status/2103473354309337550), September 2026 |
| Open Rails | [1st place, USA₮ with x402](https://x.com/celo/status/2121241718356140237), $750, November 2026 |
| Contract, Celo | [`0x93316de31b4f891c56cf3b65a3f96aa6b04192ae`](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae), [verified on Sourcify](https://repo.sourcify.dev/42220/0x93316DE31b4f891C56cf3b65A3f96AA6b04192Ae) |
| Contracts, Base, Arbitrum, Polygon, Optimism | [`0x543c254d866325d731bd16f9e74720e70db1402e`](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e) on all four, deployed 12 December 2026, exact match on Sourcify for [Base](https://repo.sourcify.dev/8453/0x543c254d866325d731bd16f9e74720e70db1402e), [Arbitrum](https://repo.sourcify.dev/42161/0x543c254d866325d731bd16f9e74720e70db1402e), [Polygon](https://repo.sourcify.dev/137/0x543c254d866325d731bd16f9e74720e70db1402e) and [Optimism](https://repo.sourcify.dev/10/0x543c254d866325d731bd16f9e74720e70db1402e), and on [Basescan](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e#code), [Arbiscan](https://arbiscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e#code) and [Optimism Etherscan](https://optimistic.etherscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e#code). These copies refuse a payment if less than the full amount reaches the destination |
| Agent identity | [ERC-8004 agent 9806](https://8004scan.io/agents/celo/9806) |
| Bot | [@Earmarked_bot](https://t.me/Earmarked_bot) |
| Site | <https://earmark.chat>, docs at [/docs](https://earmark.chat/docs), live drive at [/live](https://earmark.chat/live). The original address, earmark-agent.onrender.com, still works |
| Tokens | 26 stablecoins on Celo; USDC on Base and Optimism; USDC and USD₮0 on Arbitrum and Polygon. Every address checked on chain before listing; see [usage](docs/usage.md) |
| Bill payments | Nigerian electricity and airtime, and airtime in 140+ countries, through [AbaPay](https://agents.abapays.com) over x402, settled in USA₮ or USD₮ |
| Monthly collections | Rent, a service charge or the electricity opens again on the same day every month: same coin, same locked destination, same shares, a bill priced again each month. From the 🔁 button in Telegram or by signing on the drive page. Earmark opens each month's drive; the group pays it |
| Shares that pay themselves | Switched on 12 December 2026: a member of a monthly collection grants a capped key from their own Altana wallet. No member has run one on mainnet yet |
| Webhooks and badges | A signed POST when a drive is paid, fills or closes, and a live SVG badge for any page. [Build on Earmark](docs/build.md) |
| A backup for phone top-ups | When AbaPay cannot deliver, Earmark buys the same top-up from Bitrefill, bridging the price from Celo to Base through Relay. First live run, 12 December 2026: ₦500 MTN delivered in 28 seconds ([bridge](https://celoscan.io/tx/0x55929b83566757b710957acb4284f0ed74c61a429b92f817aa7b693b6f672a6c), [payment](https://basescan.org/tx/0xf7c406abe056deba33e393b7c6f6b82ffac5953b0be0cc69673a57c7adb5e2c3)) |
| Buy together, any chain | Airtime, data and gift cards through Bitrefill from a drive on any of the five chains, shipped 12 December 2026: Telegram buttons, the website, the agent API and the MCP server. First live run, a wiring test with Earmark's own wallet: a drive on Celo bought ₦100 of MTN airtime, delivered 30 seconds after Bitrefill took the order ([drive](https://earmark.chat/d/4EPTgi), [bridge](https://celoscan.io/tx/0xb78a54e92b8d383ff029354b09cd9fb836af435f842ec4a665620fb22b8254d8), [payment](https://basescan.org/tx/0xc120eaff663666c721cba160648195abc978878a2ca8172c047faf41cd2d6342)). On Base, paid directly: ₦100 of MTN airtime in 22 seconds ([drive](https://earmark.chat/d/2swBjY), [payment](https://basescan.org/tx/0xe86121083758640570a0fa68a263eed03ee9d0fd8864ba44d9a0b170ae87d6dc)) and a ₦500 Spar gift card in 27 seconds ([drive](https://earmark.chat/d/1gmiNQ), [payment](https://basescan.org/tx/0x30bcf1bbd1e173150260c09d16930b519b863301d729c49d85bcf6854970b055)) |
| MCP server | [`earmark-chat-mcp`](https://www.npmjs.com/package/earmark-chat-mcp) on npm and the MCP registry, fourteen tools from version 0.4.0 |
| FX | [Textile FX](https://textilecredit.com) RFQ swaps: USD₮ with cNGN, wARS, wBRL, wCOP, USDC and IDRX, and USA₮ into USD₮ |
| x402 | Drive #7 paid by an agent with no wallet UI: [settlement](https://celoscan.io/tx/0x5dbe0d9832d96f3b5e943a2de9d9af7e8759555692b5b3ddec48acbe1accb518) by Celo's facilitator, then [forwarded into the drive](https://celoscan.io/tx/0x671113b150af4f151add4b972ab64bfd75244882b2cf147fa66e7e1f565d4379). Client: `pnpm -F @earmark/agent x402:pay <id> <amount>` |

## How it works

1. Someone in the family or house group runs `/new 100 USDT 0xSchoolWallet Term 1 fees for Chioma`, or just describes it in a sentence. The agent creates a drive, on Celo unless they pick another network, with the destination **locked at creation**.
2. `/split @ada 40 @emeka 30 @chidi 30` sets each person's share, or `/split all` divides it evenly between everyone the bot has heard from in the group.
3. Each person runs `/pay` and gets a personal link that works in any wallet with a browser on the drive's network (MetaMask, Rabby, Coinbase Wallet, Valora, MiniPay's injected wallet). On Celo, a wallet with fee abstraction takes the gas out of the stablecoin; elsewhere it is a fraction of a cent in the network's own coin.
4. A relative abroad, or another agent, pays a share over x402 in USD₮, USDC or USA₮, with no local bank account.
5. The agent watches the chain and reads the tally back into the chat: who paid, who is outstanding, how much is left. `/remind` pings whoever still owes.
6. Every contribution lands at the locked destination **in the same transaction**. The contract never holds a balance. (Bill drives are the exception described above: their locked destination is Earmark's own wallet, which pays the provider.)

Earmark pays a wallet address, not a bank account. It guarantees the money reaches the account the group named; it does not guarantee that account belongs to an institution. It is not yet listed in MiniPay Discover, so MiniPay users open the pay page in MiniPay's browser for now.

## Hackathon record

Earmark won Best Stablecoin Adoption at Celo Agents at Work and first place at Open Rails. It entered Agents Open for Business in November 2026 and did not place. What was built for it is still live, and the proof is kept below.

<details>
<summary><b>Agents Open for Business, November 2026: what was built, with transactions</b></summary>


![Now agents pay too: Self Agent ID, Altana, Agent Vault](docs/images/r-agents.jpg)

Each track below has what it does, the proof on Celo mainnet, and how to check it yourself. Every wallet involved is named here; the Altana session and the Self agent are the owner's.

### Built during the hackathon (from 20 November 2026)

Earmark existed before this hackathon. Before 20 November it already had: the Earmark contract and drives locked to one address, the Telegram bot and the web app, bill drives paid through AbaPay, Textile swaps on the pay page, and x402 drive payments. The last commit before the hackathon is [`c6c8263`](https://github.com/AustinChris1/Earmark/commit/c6c8263) (3 November 2026).

Written from 20 November, from [`8238c42`](https://github.com/AustinChris1/Earmark/commit/8238c42) onwards (about 3,400 lines across 50 files):

| What | Files |
|---|---|
| Textile FX corridors: a round pays out in the recipient's own coin (cNGN, wARS, wBRL, wCOP, IDRX, USDC or USA₮) through a Textile swap, with Textile's minimum checked when it opens; a standing order swapped into cNGN for a locked wallet; a pair with no makers now answers plainly, and a round's swap hash is saved the moment it is sent, so a restart never swaps a round twice. First mainnet deliveries in wCOP and IDRX | [`round.ts`](agent/src/round.ts), [`roundService.ts`](agent/src/roundService.ts), [`standingOrder.ts`](agent/src/standingOrder.ts), changes to [`textile.ts`](agent/src/textile.ts) and [`corridorService.ts`](agent/src/corridorService.ts) |
| Self Agent ID: the round seat refuses an agent without one; signed drive payments are verified on Celo and recorded as that agent's | [`agentGate.ts`](agent/src/agentGate.ts), changes to [`x402.ts`](agent/src/x402.ts) and [`db.ts`](agent/src/db.ts), [`self-register.ts`](agent/scripts/self-register.ts), `x402:pay` signing as a Self agent |
| Altana: granting a session, and paying from it inside its cap | [`altana.ts`](agent/src/altana.ts), [`altana-grant.ts`](agent/scripts/altana-grant.ts) |
| A standing order on a bill: Altana funds Self agent 232, which pays over x402 | [`selfTopup.ts`](agent/src/selfTopup.ts) |
| A standing order in local currency: Altana pays, Textile swaps, the coin lands at a locked wallet | [`standingOrder.ts`](agent/src/standingOrder.ts), changes to [`corridorService.ts`](agent/src/corridorService.ts) |
| Agent Vault paying Earmark's buy calls under the owner's card, and backing off when it declines | [`agentVaultPay.ts`](agent/src/agentVaultPay.ts), changes to [`buy.ts`](agent/src/buy.ts) and [`chain.ts`](agent/src/chain.ts) |
| A thrift round (owner only) with a Self-gated x402 seat, paying out in the recipient's coin. Opened and funded; it has not paid out on mainnet | [`round.ts`](agent/src/round.ts), [`roundService.ts`](agent/src/roundService.ts) |
| Agent Vault login for the owner-only `/signin` | [`vaultSignin.ts`](agent/src/vaultSignin.ts) |
| Tests for all of the above, offline, and a CI fix for parallel test databases | [`agentvault`](agent/test/agentvault.test.mts), [`selftopup`](agent/test/selftopup.test.mts), [`standingorder`](agent/test/standingorder.test.mts), [`round`](agent/test/round.test.mts), [`owner`](agent/test/owner.test.mts) |
| The site's open-rails grid with Self, Altana and Agent Vault; terms page | `web/` |

The full list: `git log --since=2026-11-20`.

### Stablecoin Corridors (Textile FX)

![Pay in your own money: pick a currency, it lands as the drive's coin](docs/images/r-currency.jpg)

A payer holds one coin and the drive needs another. Earmark takes a firm RFQ quote on Textile, swaps, and contributes the result to the drive, so it lands at the locked address. Whatever the swap did not use goes back to the payer, and a failed swap returns the money.

- ₦1,600 in cNGN from an Altana standing order, delivered to a locked wallet: [3 Dec](https://celoscan.io/tx/0x0c863544bddb18098eabdd5a2c98917eb65ec75af7e689ea1f2e683acf3e1720), [4 Dec](https://celoscan.io/tx/0x64ab840997e520a058e020dae2cb9c687fc0b9c2dc3a5075329370755a80f58c).
- Delivered into a friend's wallet: [cNGN](https://celoscan.io/tx/0xa590f091a7a5736f86ddb3762b79541d7ef91d67b148c549b385267b1009e2aa), [wARS](https://celoscan.io/tx/0x6719565f2089d57c20398b375f03e912c62110f208910903e277767b5073ee43), [wBRL](https://celoscan.io/tx/0xf4212288385b3fc3b5c5bd72d5157e16bf27b6989ae86c961510ab2b59848737), [wCOP](https://celoscan.io/tx/0x060ac05f9d4fe39f2f347aba6dd480ef7794b2987a5851a4805b09fa2e885abb), [IDRX](https://celoscan.io/tx/0xd35423057e54b381c306adc2e601ed69e04c31a7a0b85a96e62d880ce3d94b4a).
- **Check it:** open <https://earmark.chat/app>, make a drive in wARS, wBRL or cNGN locked to a second wallet you own, open it and pay in USD₮ (Textile's floor is $1). The quote reads "you send at most X, the destination receives Y"; Celoscan shows the local coin arriving at the locked wallet. A quote without paying: `pnpm -F @earmark/agent textile:quote`.
- Code: [`agent/src/corridor.ts`](agent/src/corridor.ts) (the settle path), [`agent/src/corridorService.ts`](agent/src/corridorService.ts) (quotes and the pay page's API).

### Verified Agent Payments (Self Agent ID)

An agent's Self Agent ID changes what Earmark does for it. The round seat, `GET /x402/round`, gives an agent with no Self Agent ID a `401` and no price. On a drive, a payment may be signed: Earmark checks each signed request with Self's SDK verifier on Celo mainnet (the signature, and that the signing key is a registered agent), records the payment as that agent's, and refuses a signature that does not verify. The wallet that pays must be the agent's own, so one agent's ID cannot vouch for another wallet. Unsigned payments into drives still go through.

- Self agent 232 (`0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527`) paid the seat in [0x84adeac0…](https://celoscan.io/tx/0x84adeac0c3cb2cfcb277c9dc3b54f6c3f72b1d8814b5f3cf21280b4552e5bb3f), and pays the bill drives below. Every verified payment: <https://earmark.chat/api/self-payments>.
- **Check it:**
  - `curl -i https://earmark.chat/x402/round` → `401`, no price.
  - `curl -i -H "x-self-agent-signature: 0xdead" "https://earmark.chat/x402/drive/2d42En?amt=0.01"` → `401`, a half-signed request (no timestamp) is refused before any price.
  - With your own Self agent: `SELF_AGENT_KEY=0x… X402_PAYER_KEY=0x… pnpm -F @earmark/agent x402:pay <driveCode> 0.01` signs and pays; your agent ID then appears in `/api/self-payments`.
- Code: [`agent/src/agentGate.ts`](agent/src/agentGate.ts) (the check), [`agent/src/x402.ts`](agent/src/x402.ts) (recording the verified agent), [`agent/src/selfTopup.ts`](agent/src/selfTopup.ts) (the agent signing its own payment).

### Smart Agentic Wallets (Altana)

The owner grants an Altana session once: only the USD₮ and USDC contracts, at most 5 of each a day, expiring 31 December 2026. After that it pays without anyone signing.

**A standing order on a bill.** The session sends Self agent 232 the money for a bill. The agent pays a ₦200 airtime bill drive over x402, Earmark checks its Self Agent ID and pays AbaPay. Nobody signs each payment by hand, and the owner can stop it from the chat.

**A standing order in local currency.** The same session pays ₦1,600 in cNGN. Earmark opens a cNGN drive locked to the recipient's wallet `0x105CCB6Fcc2C9e7c0C358badf96bE0605FD726aB`, the session sends the USD₮, and Earmark swaps it on Textile and pays the drive, so the naira lands at that wallet. Unused dollars go back to the session; a failed swap returns them all. Code: [`agent/src/standingOrder.ts`](agent/src/standingOrder.ts).

- Session `0x10968FFa3b16511a2B6B15E0BEb6afC04F8e9284`: [grant](https://celoscan.io/tx/0xf126f5758423e5bcb701c58dd69f2456e7e353007668fdd59fe53e5e8c40fbd4); pulls for the bill [30 Nov](https://celoscan.io/tx/0x3e61ea5604cdba513a444c6d224c48be34339c113c49f8ee17cbbc4af4a681e3), [1 Dec](https://celoscan.io/tx/0x5cc8ed2447cf5a868ff73cc161b356d665dc9e01fed73901e4e57fd701c39be2), [2 Dec](https://celoscan.io/tx/0x6ff0c110a99fcc5801009c8fd1aff266a38a8e224cf83a12c73ae6954f75f8c8), [3 Dec](https://celoscan.io/tx/0xf6a3c160bf15c5720a2691de214bf292d2cb09412e188bb80174a9a79c46635a), [4 Dec](https://celoscan.io/tx/0x1e9c2f91fca50ddd07907ec6a96338437487f42b7dce50be61db8c4d8fbdc115); matching x402 payments by agent 232 [30 Nov](https://celoscan.io/tx/0x0c944f0d9b1690eb1b9dd2447f3fc0cfc06d822672a28214dd6b269890649978), [1 Dec](https://celoscan.io/tx/0xa1d7d25223b55a291af74d4d16d7d319dc85415b50e1cc290156eb8e6df8f610), [2 Dec](https://celoscan.io/tx/0x715075b4ff90f27e6f2c4c2a0601c184452a973b277c66fc994a855cf1c4dfe2), [3 Dec](https://celoscan.io/tx/0x276184eba379d2204dbd3241831285af3a0350d8437cf6b262e026fdff022d28), [4 Dec](https://celoscan.io/tx/0x645196759b8a8a7befd3dd3207a10b8b4c30218369847dcefab6b35553def3d0).
- Pulls for the cNGN standing order: [3 Dec](https://celoscan.io/tx/0x6441f4d249d47df88f26bf6de912f23ecf874f63b790a01b5b035f6fd84c59bd), [4 Dec](https://celoscan.io/tx/0x567c5f1a6a8ed82cd3f6635434eee1200fb60b787891df37a6899f71230ea30c).
- **Check it:** on Celoscan, the session's token transfers show a USD₮ transfer to `0x0607…a527` for each run, and agent 232's show the same amount going to Earmark's wallet minutes later. The transactions are relayed, so the sender column is Altana's relayer and the session is the token's `from`.
- **Revoked:** both standing orders have ended, and the owner revoked the session with `altana-revoke.ts` on 7 Dec: [0xaa42d479…](https://celoscan.io/tx/0xaa42d479e405d9ed67610b2d5ee7a3a985e10ed4748b5239d223b5328cb0fedd). The session key can no longer move anything.

**Since then: standing orders for everyone.** Any member of a monthly collection can now set one up from the bot or the website: an Altana wallet behind a passkey, one capped key for their own share, and pause or stop from the chat. It was switched on on 12 December 2026.

- Code: [`agent/src/altana.ts`](agent/src/altana.ts) (the session paying), [`agent/src/selfTopup.ts`](agent/src/selfTopup.ts) (the bill standing order), [`agent/scripts/altana-grant.ts`](agent/scripts/altana-grant.ts) (granting a session), [`agent/scripts/altana-revoke.ts`](agent/scripts/altana-revoke.ts) (revoking it).

### Online & Onchain Checkout (Agent Vault)

Earmark buys paid Celo node reads from Chainstack on [buy](https://gateway.usebuy.ai), per call over x402. The owner's Agent Vault wallet pays first, under the owner's agent card: at most $0.10 a payment, $1 a week and $3 a month, and a new seller needs the owner's approval. Earmark never holds that wallet's key. If the vault declines, nothing is paid, and Earmark does not ask it again for six hours, or until the next month when the plan's payments are used up.

- Paid by the vault wallet `0x020a1f2941C3f8ac98f1443F624fD04c9C5D90ce`: [1](https://celoscan.io/tx/0x3da9bda5179e77f06fcf39e36750baa91c7cd152a1ab35c3582276f89501acd7), [2](https://celoscan.io/tx/0x377d90746071052eb5dee74c56aff389f9742ddf2807cbca2c10753f970623b1), [3](https://celoscan.io/tx/0x361693a8bb7096aee7705f776c501c23831b1942e5f496089f508245d8fe8c56), [4](https://celoscan.io/tx/0x03ddb695af64232cd2893d36efa83a8e398ce17de84ea54f12dc0b2478ce7995), [5](https://celoscan.io/tx/0x904a439bdd6b441da0403eedc0473b416acc783289151804fd2e6ab7d2a45559). After the fifth, the Free plan's quota refused further payments (`plan_quota_reached`), and nothing was paid. On Agent Vault Plus from 4 December it pays again, at most 3 times a day: [6](https://celoscan.io/tx/0xd07e2dacdb46c79dfa42ab8ee17ef70c6dce31bea27a6538c28b066930467dd0), [7](https://celoscan.io/tx/0x8bb48fdf3a541519b934bbc9620bf1a93f9b5c37546238a7591acdbfb05f56b9), [8](https://celoscan.io/tx/0xeb747f7a63af50e4b04a91616d2200458104aed661a097f5e9af2587106ae59e).
- **Check it:** each hash is a USDC payment from the vault wallet to buy's gateway. Every paid call, with its receipt: <https://earmark.chat/api/buy> (entries noted `agent vault`).
- Code: [`agent/src/agentVaultPay.ts`](agent/src/agentVaultPay.ts) (asking the vault to pay), [`agent/src/buy.ts`](agent/src/buy.ts) (vault first, then Earmark's own wallet, inside a daily cap).

Agent Vault also holds a login that the owner-only `/signin` uses; the password stays in the vault.

</details>

## For other agents and apps

Another agent or an app can use Earmark without a Telegram account or a browser. The full guide is [Build on Earmark](docs/build.md).

![Agents and apps build on it: open a drive, hear every payment, show it anywhere](docs/images/r-build.jpg)

- **Read and pay, no account.** `GET /api/drive/<code>` reads a drive. `GET /x402/drive/<code>?amt=2.50` answers `402` with the price, and the agent pays over x402 on Celo.
- **Open drives, no gas.** A registered [Self agent](https://app.ai.self.xyz) signs `POST /api/agent/drives` (locked to a wallet, on any live chain) or `POST /api/agent/bill-drives` (a bill Earmark pays through AbaPay) or `POST /api/agent/shop-drives` (airtime or a gift card bought through Bitrefill, on any live chain). Earmark checks the Self Agent ID on Celo, opens the drive and pays the gas. The limit is 5 drives per agent per day and 50 across all agents. The drive's page and pay link come back in the reply.
- **Webhooks.** `POST /api/agent/hooks` gets a signed POST for `drive.payment`, `drive.filled` and `drive.closed`, on one drive or every drive the agent opens, retried for about seven hours. The wallet that opened a drive adds one from the drive's page.
- **A badge.** `https://earmark.chat/badge/<code>.svg` is a live picture of a drive's progress for any website or README.
- **Described for machines.** [`/api/openapi.json`](https://earmark.chat/api/openapi.json) and [`/llms.txt`](https://earmark.chat/llms.txt).
- **MCP server.** [`earmark-chat-mcp`](https://www.npmjs.com/package/earmark-chat-mcp) on npm ([source](mcp/README.md)) gives Claude, Cursor or any MCP client fourteen tools: `get_drive`, `bill_options`, `quote_bill`, `open_drive`, `open_bill_drive`, `shop_catalogue`, `quote_purchase`, `open_shop_drive`, `get_gift_code`, `pay_drive`, `add_webhook`, `list_webhooks`, `test_webhook` and `remove_webhook`. Claude Code: `claude mcp add earmark -- npx -y earmark-chat-mcp`.

Code: [`agent/src/agentApi.ts`](agent/src/agentApi.ts), [`agent/src/webhooks.ts`](agent/src/webhooks.ts), [`agent/src/openapi.ts`](agent/src/openapi.ts), [`mcp/src/`](mcp/src/).

## Docs

- [What Earmark is, and what it can actually pay](docs/README.md)
- [What people use it for](docs/usecases.md)
- [How it works](docs/how-it-works.md)
- [Using it, and testing it end to end](docs/usage.md)
- [Build on Earmark: the API, webhooks, the badge, the MCP server](docs/build.md)
- [Architecture](docs/architecture.md)
- [FAQ](docs/faq.md)
- [Roadmap](docs/roadmap.md)
- [Privacy](docs/privacy.md)
- [Terms](docs/terms.md)

## For builders

Everything below is for people reading the code.

### How to run it

Node 24 and pnpm 11. Nothing here needs an API key, a wallet or any funds.

```bash
pnpm install
pnpm test        # contract tests, the agent tests, askbots
pnpm build:web   # the website
pnpm compile     # the contract
```

The whole suite runs offline on a clean checkout: the tests bring their own fixtures and never
reach the network, a chain or a real database. CI runs exactly these commands with no `.env`
present, so a green badge means it works for you too.

To run the agent itself, which does need secrets, copy `.env.example` to `.env` and fill it in.
`PUBLIC_URL`, `TELEGRAM_BOT_TOKEN`, `AGENT_PRIVATE_KEY`, `EARMARK_ADDRESS` and `DATABASE_URL`
are the minimum; everything else degrades gracefully when missing. Then:

```bash
pnpm dev:agent   # bot + HTTP + x402 on :3010
pnpm dev:web     # the website on :5173, proxying /api to the agent
```

Set `EARMARK_API=https://earmark.chat` to work on the UI against the live API instead.

### The mechanism

`Earmark.sol` is deliberately small. `createDrive` records `(token, destination, collector, target, deadline, label)`. `contribute` pulls from the payer and calls `safeTransferFrom(payer -> destination)` in one call, so there is no custody, no withdrawal function, and no admin key that can redirect funds. The only privileged action is `close`, which stops further contributions and cannot move money.

That is the whole trust story: the destination is fixed before the first naira arrives, and it is visible on chain to everyone in the group.

One assumption: the Celo contract's `contribute` counts the amount sent, so a drive's coin must not take a fee on transfer. Every coin Earmark offers is fee-free on Celo (USD₮ and USDC have no fee function on chain), and the agent only opens drives in the stablecoins listed below. A drive someone opens by hand in a fee-charging token would close short of its target. Found by an outside audit, rated informational. `Earmark.sol` now checks what actually arrived and refuses a payment that came up short; every new deployment carries that check, while the Celo contract (deployed from commit `1543987`) stays as it is, since nobody can change it.

**More than one chain.** Earmark is live on Celo, Base, Arbitrum, Polygon and Optimism (contract `0x543c254d866325d731bd16f9e74720e70db1402e` on all four new chains, verified on Sourcify). Each chain owns a block of drive numbers, so codes and links say which chain a drive is on. Off Celo a drive collects dollars and pays the locked wallet directly; bills, swaps, x402 and standing orders stay on Celo. Details in [Architecture](docs/architecture.md#more-than-one-chain).

### Repo layout

| Path | What |
|---|---|
| `contracts/` | `Earmark.sol`, tests, deploy script (Hardhat + viem) |
| `agent/` | Telegram bot, chain watcher, HTTP + x402 server |
| `web/` | Landing page, pay page, dashboard and docs (React, Tailwind, Framer Motion, GSAP) |
| `scripts/` | Playwright screenshot check, both themes |
| `askbots/` | Pinned AskBots 0.2.0 wrapper and the round-one submission. `pnpm askbots` |

### Celo primitives used

- **Attribution tags (ERC-8021)** on every transaction, via `@celo/attribution-tags`.
- **Fee abstraction**: the agent's own transactions pay gas in the stablecoin through the fee adapters, and Mento tokens are their own fee currency.
- **x402**: every open drive is a 402 endpoint at `/x402/drive/:id`, settled through `https://api.x402.celo.org` (USDT, USDC, USAT).
- **ERC-8004** identity for the agent, registered in the Celo Identity Registry.
- **Self**: proof of personhood on whoever opens a drive. Self Enterprise deploys a soulbound token
  contract per flow on Celo and pays the mint gas, so the gate is a single `balanceOf(wallet) >= 1`
  read. A Telegram account is bound to a wallet by a signed message before that read counts, so a
  verified address cannot simply be claimed by someone else. Enforcement is opt-in (`SELF_ENFORCE=1`)
  because Self does not yet accept every document; Nigerian passports show Coming Soon in the Self app.
- **Cencori** reads a free-text `/new`. The model may only locate values that appear in the message,
  never supply them: the address, the digits and the ticker are all checked back against what was typed.
- **Chainstack** RPC as the primary endpoint with Forno as fallback; browsers are only ever given the public one.
- **buy** ([usebuy.ai](https://usebuy.ai)): Earmark buys the model that reads a sentence, and a backup Celo node, per call over x402 from its own wallet, in USDC, under a daily cap. Every paid call is listed at [`/api/buy`](https://earmark.chat/api/buy). A member's own agent can pay their share the same way: **Pay my share** prints the `npx @celo/buy curl` command.

### Token addresses (Celo mainnet, verified on chain)

The four most used; the full list of 26, with decimals and fee currencies, is in [`agent/src/config.ts`](agent/src/config.ts).

| Token | Address | Decimals | Gas adapter |
|---|---|---|---|
| USDT | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | 6 | `0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72` |
| USDC | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | 6 | `0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B` |
| USAT | `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` | 6 | `0x0357EE22278c922e1D36cFe6b899269b161880C4` |
| cNGN | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` | 6 | not a gas token |

### Try it locally, no mainnet needed

Four terminals, or run the first two and background them.

```bash
pnpm install
pnpm compile
pnpm chain                  # terminal 1: Hardhat node on 8545
pnpm seed                   # terminal 2: deploys Earmark + a 6 decimal test token, opens two drives
```

`pnpm seed` prints an `EARMARK_ADDRESS`. Put it in the agent's environment and start the stack:

```bash
pnpm build:web              # the agent serves web/dist
cd agent && CELO_RPC_URL=http://127.0.0.1:8545 EARMARK_ADDRESS=<from seed> pnpm start
```

Open <http://localhost:3010>. The landing page is at `/`, a funded drive is at `/d/1`, and the API is at
`/api/drive/1` and `/api/stats`. The seeded drive shows 270 of 450 raised from two payers, read from the
local chain rather than from fixtures.

For front end work with hot reload, run `pnpm dev:web` (port 5173) alongside the agent; Vite proxies `/api`
to 3010, or set `EARMARK_API=https://earmark.chat` to work on the UI against the live API.
Paying from the browser needs an injected wallet, so the pay button is the one part that wants MetaMask
or another Celo wallet.

```bash
pnpm test                   # contract, agent, and AskBots wrapper tests
pnpm shots                  # screenshots both themes and reports console errors
pnpm askbots                # dry-run the AskBots submission (0.2.0, spends nothing)
pnpm askbots:dashboard      # gasless Google Sign-In path. Do not npx askbots (that was 0.1.1)
```

### Going to mainnet

```bash
cp .env.example .env        # fill in the values
pnpm deploy                 # deploys Earmark to Celo mainnet, prints EARMARK_ADDRESS
pnpm register:8004          # registers the agent, prints ERC8004_AGENT_ID
pnpm dev:agent
```

`ATTRIBUTION_TAG` must be set before deploying: the tag is issued at registration on celobuilders.xyz and every transaction that lacks it is invisible to the leaderboard.

Another chain, from the same agent key, which needs a little of that chain's gas coin (ETH on Base and Arbitrum, POL on Polygon):

```bash
pnpm --filter @earmark/contracts deploy:base   # or deploy:arbitrum, deploy:polygon
```

It prints `EARMARK_ADDRESS_BASE` and `START_BLOCK_BASE`. Set both on the host and the chain is live: its watcher starts, and the bot, the website and the agent API offer it.

### Deploying

`render.yaml` is a Render blueprint for the agent. The plan is `free`, which works only because no
state lives on the instance: the database is Turso (libSQL) and Render's filesystem is wiped on every
restart, redeploy and spin-down.

Two things are required for a free instance to behave:

1. A **Turso database**. Create one, then set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` in the Render
   dashboard. Unset locally, the same code opens a local libSQL file instead, so development needs
   no account.
2. A **cron ping** to `https://earmark.chat/api/health` every 10 minutes (cron-job.org
   is enough). Render suspends a free service after 15 idle minutes, and the Telegram long poll is
   outbound traffic, so without an inbound ping the bot stops answering, instalment nudges never
   fire and the x402 sweeper stalls.

`AGENT_PRIVATE_KEY`, `TELEGRAM_BOT_TOKEN` and `X402_API_KEY` are also set in the dashboard. Every
secret is marked `sync: false` so none of them are committed.

## License

MIT
