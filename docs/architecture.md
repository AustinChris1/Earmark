# Architecture

**In short:** a tiny contract that can only forward money, copied onto five networks, and one agent around it that talks to people, watches the chain, swaps currencies and pays bills. This page is for anyone reading the code.

## The shape

```
Telegram group ─┐                     ┌─► Earmark.sol on Celo ──────┐
browser /app   ─┼─► agent (Node) ─────┼─► Earmark.sol on Base ──────┤
another agent  ─┘        │            ├─► Earmark.sol on Arbitrum ──┼─► locked wallet
   (x402, API, MCP)      │            ├─► Earmark.sol on Polygon ───┤
                         │            └─► Earmark.sol on Optimism ──┘
                         ├─ webhooks ──── signed POSTs to apps when a drive is paid, fills, closes
                         ├─ Textile FX ── swaps pesos, reais, naira, rupiah, dollars
                         ├─ AbaPay ────── pays bills over x402
                         ├─ Bitrefill ─── airtime and gift cards from any chain, and the backup for top-ups
                         ├─ Relay ─────── moves the top-up's price from Celo to Base and back
                         ├─ Altana ────── members' wallets that pay a share each month
                         ├─ buy ───────── buys a model and a backup node, per call
                         ├─ Turso ─────── chat state, shares, plans, bills
                         └─ Self ──────── is this collector a person; is this agent registered
```

| Folder | Holds |
|---|---|
| `contracts/` | `Earmark.sol`, Hardhat, and the tests that prove it never holds money |
| `agent/` | The bot, the chain watchers, the sweepers, the HTTP and x402 server |
| `web/` | The landing page, pay page, drives page, docs and Self verification |
| `mcp/` | The MCP server published as `earmark-chat-mcp` |

## The contract

About a hundred lines, kept small on purpose: it's the one part nobody can patch once people trust it. A drive holds a token, a destination, a collector, a target, the amount raised, an optional deadline and a label.

- `createDrive` writes the destination once.
- `contribute` pulls from the payer and pushes to the destination in the same call.
- `close` belongs to the collector.

No withdraw, no owner, no pause, no upgrade. A wrong destination can't be rescued, which is why every flow shows the full address before anyone confirms.

The Celo contract was deployed from `Earmark.sol` at commit `1543987`. Every later copy adds one check to `contribute`: it reads the destination's balance before and after the transfer and refuses the payment if less than the amount arrived, so a coin that charges a fee on transfer can never make a drive count more than it received. (When the payer is the destination, nothing moves, so there's nothing to check.) Same functions and events, so the agent and the website talk to both versions the same way.

## More than one network

Celo, Base, Arbitrum, Polygon and Optimism are live. A network goes live when its contract address is set (`EARMARK_ADDRESS` for Celo, `EARMARK_ADDRESS_BASE` and so on). Until then nothing reads it and no picker shows it.

| Network | Contract | Verified |
|---|---|---|
| Celo | [`0x93316de3…04192ae`](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae) | [Sourcify](https://repo.sourcify.dev/42220/0x93316DE31b4f891C56cf3b65A3f96AA6b04192Ae), commit `1543987` |
| Base | [`0x543c254d…db1402e`](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e#code) | [Sourcify, exact match](https://repo.sourcify.dev/8453/0x543c254d866325d731bd16f9e74720e70db1402e) and Basescan |
| Arbitrum | [`0x543c254d…db1402e`](https://arbiscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e#code) | [Sourcify, exact match](https://repo.sourcify.dev/42161/0x543c254d866325d731bd16f9e74720e70db1402e) and Arbiscan |
| Polygon | [`0x543c254d…db1402e`](https://polygonscan.com/address/0x543c254d866325d731bd16f9e74720e70db1402e) | [Sourcify, exact match](https://repo.sourcify.dev/137/0x543c254d866325d731bd16f9e74720e70db1402e) |
| Optimism | [`0x543c254d…db1402e`](https://optimistic.etherscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e#code) | [Sourcify, exact match](https://repo.sourcify.dev/10/0x543c254d866325d731bd16f9e74720e70db1402e) and Optimism Etherscan |

The four newer copies share an address because the agent's key deployed Earmark as its first transaction on each.

- **One number per drive, everywhere.** Each contract counts its own drives 1, 2, 3. Earmark gives every network a block of 2²⁸ numbers: Celo has the first block, so its drive 15 is still drive 15, while Base's drive 15 is 268,435,471. Every table, link and code uses that one number, and a drive code (32 bits) says which network it's on. `agent/src/chains.ts` holds the list and the arithmetic; the website mirrors it in `web/src/lib/api.ts`.
- **A watcher per network**, each remembering its own last block (`last_block` for Celo, `last_block:base` and so on), so a slow node on one network never holds up another.
- **The same agent key everywhere.** Gas off Celo is paid in that network's own coin, ETH or POL.
- **Dollars only off Celo:** USDC on Base and Optimism; USDC and USD₮0 on Arbitrum and Polygon. Each was checked on chain for symbol, decimals and chain id before it was listed.
- **What stays on Celo:** bills, paying in another coin (Textile FX), x402 payments (the Celo facilitator), shares that pay themselves (Altana) and the local currencies. Elsewhere, a drive is a locked destination, shares, a tally, instalments and monthly repeats, paid from a wallet on its page. The Celo-only paths check the drive's network first and say so in words.

## The agent, file by file

| File | Job |
|---|---|
| `bot.ts`, `keyboards.ts` | The buttons and guided flows. Privacy mode is on, so free text only arrives as replies to the bot's own questions |
| `chains.ts` | Every network Earmark knows, which are live, and the drive-number arithmetic |
| `watcher.ts` | One per live network: reads `Contributed` and `DriveClosed` every twelve seconds, announces them, and queues webhooks |
| `webhooks.ts`, `hooksApi.ts` | Webhooks: who may add one, the URL check, signing, delivery with retries. Also the `/badge/<code>.svg` picture |
| `agentApi.ts`, `openapi.ts` | Opening drives for Self agents, the OpenAPI description and `llms.txt` |
| `recurring.ts`, `orders.ts` | Monthly collections, and members' shares that pay themselves from their own Altana wallets |
| `scheduler.ts` | Nudges instalments that fell due |
| `x402.ts` | Answers 402, records who signed, forwards once the payment settled |
| `corridor.ts`, `corridorService.ts`, `textile.ts` | Paying in another coin: quote, firm price, swap, contribute, return the rest |
| `bills.ts`, `billService.ts` | Bill drives: price, pay, return change, refund failures |
| `abapay.ts`, `abapayIntl.ts` | AbaPay's x402 endpoint and its international catalogue |
| `topups.ts`, `bitrefill.ts`, `relay.ts` | Paying Bitrefill from any chain: directly in USDC on Base, Arbitrum and Polygon, or on Base after bridging from Celo or Optimism through Relay. Used by the top-up backup and by purchase drives |
| `shop.ts`, `shopBot.ts` | Purchase drives: Bitrefill's catalogue, the price in dollars, buying when the drive fills, change and refunds on the drive's own chain, and the gift card code for the opener only. `shopBot.ts` is the Telegram flow |
| `ripio.ts` | Ripio links to buy or cash out local money |
| `buy.ts` | Pays services on [buy](https://usebuy.ai) over x402, capped per day, logged at `/api/buy` |
| `verify.ts` | Self: nonce, signature, session, badge check |
| `round.ts`, `roundService.ts`, `agentGate.ts`, `selfTopup.ts`, `altana.ts`, `vaultSignin.ts`, `agentVaultPay.ts` | The owner's hackathon tools: the thrift round and its Self Agent ID gate, the daily top-up (ended), Altana pulls, and Agent Vault sign-in and payments |
| `db.ts` | libSQL on Turso; every accessor is async |

## Money the agent holds, and how it's kept safe

The agent wallet holds money in a few cases: a bill drive's pot, a payment waiting for its swap, an x402 payment waiting to be forwarded, and dollars a thrift round has tracked until its date. They all share one wallet, so **no step trusts the wallet balance**. Each one tracks its own money.

- **x402:** a payment is forwarded only when the coin's `authorizationState` says that exact authorisation was used.
- **Swaps:** each payment is a row tied to its own transaction, handled one at a time. Every path ends with the drive paid and the rest returned, or everything returned.
- **Bills:** change and refunds go to the real payer behind every payment, including swapped and x402 ones. If AbaPay took the money but didn't deliver, the refund waits until AbaPay's own refund is seen on chain. A sweeper finishes those, and catches any full drive whose last payment was missed.
- **Purchase drives:** one purchase at a time, like bills. Before anything leaves the pool, any refusal pays everyone back on the drive's chain. A purchase is recorded as bought before the change goes back, so a crash while refunding can never buy it twice. A gift card's code is stored so the opener can see it again, and is never in the drive's public data or the group chat.
- **The Bitrefill backup:** once the price is bridged to Base, nobody is refunded from Celo until the money is provably back. Every step (bridging, paid, refunding, returning) is recorded before it happens, so a restart carries on where it stopped. Every transaction Relay asks the agent to sign is checked first: right network, from the agent, no native coin, and an approval no bigger than the quote. Bitrefill's invoice must state its USDC amount three ways that agree, and fit what the group collected.

## Paying a bill without an account

AbaPay's x402 path needs no account, key or PIN. The agent posts the bill, gets a `402` naming the price, checks the coin is the one the drive collected, signs one EIP-3009 authorisation and posts again. One trap is checked before anything is signed: AbaPay names coins `"USA₮"` and `"USD₮"`, and any other spelling quietly prices in USDC.

## Reading a sentence

`/new` accepts a plain sentence. A language model only *locates* the amount, coin, address and label, and each field is checked against the message: the address must appear character for character in what the person typed. A model can find an address; it can never supply one.

## What Earmark buys

Earmark pays for two things it doesn't run, through [buy](https://usebuy.ai), Celo's marketplace for agents. Each call is one x402 payment, with no account or API key.

| Service | When | Price |
|---|---|---|
| Cencori chat completion | Reading a drive typed as a sentence. The bot says it was bought, and links the payment | 0.01 USDC |
| Chainstack Celo RPC | Only when Chainstack and Forno both fail. One payment covers up to 2,000 batched reads | 0.01 USDC per batch |

The agent wallet also holds other people's money, so buy is kept apart:

- **One coin.** buy is paid in USDC, from what's left after x402 shares still waiting to be forwarded.
- **The catalogue price, no more.** A 402 asking for more than the catalogue says is refused before anything is signed.
- **A daily cap**, `BUY_DAILY_USD`. Past it, Earmark falls back to its own key and nodes.
- **An optional seller check**, `VET402_API_KEY`. When set, [vet402](https://vet402.com/docs/api) is asked about the URL before anything is signed, and a `BLOCK` answer is treated like a spent cap. Without the key, for a URL vet402 has no record of for that method, or when vet402 does not answer within 3 seconds, nothing changes.

Every call is logged with its settlement at [`/api/buy`](https://earmark.chat/api/buy).

## Keeping it safe

- **Headers:** a strict Content-Security-Policy, HSTS, no framing, no sniffing.
- **A rate limit** of 240 reads and 30 writes a minute per address on the API.
- **Webhooks** connect only to an address checked in the same lookup, so a hostname can't switch to a private address between the check and the send.
- **User text is escaped** everywhere it's shown: Telegram names and drive labels in bot messages, labels on server-rendered pages and badges.
- **Session keys** for shares that pay themselves are encrypted with AES-256-GCM, one per order, and wiped on stop.
- **No secrets in the browser:** the keyed RPC URL and every API key stay on the server.

## The rest

- **Database off the host.** Drives and payments can be rebuilt from the chain; chat links, shares, plans and bills can't, and the host's disk is disposable. They live in Turso.
- **RPC.** Chainstack first, Forno as an automatic fallback, then Chainstack bought through buy.
- **Attribution.** Every transaction the agent or the website sends on Celo carries the ERC-8021 tag `celo_e8cc99294b28`.
- **Identity.** ERC-8004 agent 9806, with its card embedded as a data URI.

## Deliberate limits

- Earmark pays wallets and listed bill providers, not bank accounts.
- A bill drive holds the pot until the provider is paid.
- A wrong destination is permanent, by design.
- Instalment plans live in the app, not on chain.
- Off Celo, a drive can't pay Earmark's own wallet: there are no bills there to pay it out.
