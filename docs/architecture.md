# Architecture

## The shape

```
Telegram group ─┐                     ┌─► Earmark.sol on Celo ─────┐
browser /app   ─┼─► agent (Node) ─────┼─► Earmark.sol on Base ─────┼─► locked wallet
another agent  ─┘        │            ├─► Earmark.sol on Arbitrum ─┤
   (x402, API, MCP)      │            └─► Earmark.sol on Polygon ──┘
                         ├─ webhooks ──── signed POSTs to apps when a drive is paid, fills, closes
                         ├─ Textile FX ── swaps pesos, reais, naira, rupiah, dollars
                         ├─ AbaPay ────── pays bills over x402
                         ├─ Altana ────── a capped session can fund a thrift round
                         ├─ Agent Vault ─ signs in on a site, and its wallet pays buy calls
                         ├─ buy ───────── buys a model and a backup node, per call
                         ├─ Turso ─────── chat state, shares, plans, bills
                         ├─ Self ──────── is this collector a person
                         └─ Self Agent ID  who may pay the thrift seat
```

| Path | Holds |
|---|---|
| `contracts/` | `Earmark.sol`, Hardhat, the tests that assert no custody |
| `agent/` | The bot, chain watcher, sweepers, HTTP and x402 server |
| `web/` | Landing page, pay page, drives page, docs, Self verification |

## The contract

About a hundred lines, kept small because it is the part nobody can patch once people trust it. A drive holds a token, a destination, a collector, a target, the amount raised, an optional deadline and a label. `createDrive` writes the destination once, `contribute` pulls from the payer and pushes to the destination in the same call, and `close` belongs to the collector.

No withdraw, no owner, no pause, no upgrade. A wrong destination cannot be rescued, which is why every flow shows the full address before anyone confirms.

The contract on Celo was deployed from `Earmark.sol` at commit `1543987`. Later deployments add one check to `contribute`: it reads the destination's balance before and after the transfer, and refuses a payment if less than the amount arrived, so a coin that takes a fee on transfer can never make a drive count more than it received. When the payer is the destination, nothing moves, so there is nothing to check. Same functions and events, so the agent and the website talk to either version the same way.

## More than one chain

Earmark runs on several EVM chains at once: Celo, Base, Arbitrum, Polygon and Optimism are live. A chain goes live when its contract address is set (`EARMARK_ADDRESS` for Celo, `EARMARK_ADDRESS_BASE` and so on for the rest). Until then nothing reads it and no picker shows it.

| Chain | Contract | Source |
|---|---|---|
| Celo | [`0x93316de3…04192ae`](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae) | [Sourcify](https://repo.sourcify.dev/42220/0x93316DE31b4f891C56cf3b65A3f96AA6b04192Ae), commit `1543987` |
| Base | [`0x543c254d…db1402e`](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e) | [Sourcify, exact match](https://repo.sourcify.dev/8453/0x543c254d866325d731bd16f9e74720e70db1402e) |
| Arbitrum | [`0x543c254d…db1402e`](https://arbiscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e) | [Sourcify, exact match](https://repo.sourcify.dev/42161/0x543c254d866325d731bd16f9e74720e70db1402e) |
| Polygon | [`0x543c254d…db1402e`](https://polygonscan.com/address/0x543c254d866325d731bd16f9e74720e70db1402e) | [Sourcify, exact match](https://repo.sourcify.dev/137/0x543c254d866325d731bd16f9e74720e70db1402e) |

Base, Arbitrum, Polygon and Optimism share an address because the agent's key deployed Earmark as its first transaction on each.

- **One number per drive, everywhere.** Each contract numbers its own drives 1, 2, 3. Earmark gives every chain a block of 2²⁸ numbers: Celo has the first, so its drive 15 is still drive 15, and Base's drive 15 is 268,435,471. Every table, link and code keeps using one number, and a drive code (32 bits) says which chain it is on with no new format. `agent/src/chains.ts` holds the list and the arithmetic; the website has the same in `web/src/lib/api.ts`.
- **A watcher per chain**, each with its own last-seen block (`last_block` for Celo, as before, `last_block:base` and so on), so a slow endpoint on one chain never holds up another.
- **The same agent key on every chain.** Gas off Celo is paid in that chain's own coin, ETH or POL; on Celo it can still be a stablecoin.
- **Dollars only off Celo:** USDC on Base and Optimism; USDC and USD₮0 on Arbitrum and Polygon. Each was checked on chain for symbol, decimals and chain id before it was listed.
- **What stays on Celo:** bills (AbaPay), paying in another coin (Textile FX), payment over x402 (the Celo facilitator), standing orders (Altana) and the local currencies. A drive elsewhere is a locked destination, shares, a tally, instalments and monthly repeats, paid from a wallet on its page. The Celo-only paths check the drive's chain first and say so in words.

## The agent, file by file

| File | Job |
|---|---|
| `bot.ts`, `keyboards.ts` | The buttons and guided flows. Privacy mode is on, so free text arrives only as replies to the bot's own prompts |
| `chains.ts` | Every chain Earmark knows, which are live, and the drive-number arithmetic |
| `watcher.ts` | One per live chain: reads `Contributed` and `DriveClosed` logs every twelve seconds, announces them, and queues webhooks |
| `webhooks.ts`, `hooksApi.ts` | Webhooks: who may add one, the URL check, HMAC signing, delivery with retries. Also the `/badge/<code>.svg` picture |
| `agentApi.ts`, `openapi.ts` | Opening drives for Self agents, the OpenAPI description and `llms.txt` |
| `recurring.ts`, `orders.ts` | Monthly collections, and members' shares that pay themselves from their own Altana wallets |
| `scheduler.ts` | Nudges instalments that fell due |
| `x402.ts` | Answers 402, records who signed, forwards once the payment settled |
| `corridor.ts`, `corridorService.ts`, `textile.ts` | Paying in another coin: quote, firm RFQ, swap, contribute, return the rest |
| `round.ts`, `roundService.ts` | One thrift round: tracked USD₮, one date, cNGN to the locked address |
| `agentGate.ts` | Self Agent ID on `/x402/round`, where no signature means no price, and on `/x402/drive`, where a signature is optional but checked |
| `selfTopup.ts` | The owner's bill standing order: Altana session → Self agent → x402 bill drive → AbaPay |
| `altana.ts` | Pulls USD₮ or USDC from a stored session, inside its cap |
| `vaultSignin.ts` | Fills a stored Agent Vault login. Never a card |
| `agentVaultPay.ts` | Pays a buy call from the owner's Agent Vault wallet, inside its spending rules, before the agent wallet would |
| `bills.ts`, `billService.ts` | Bill drives: price, pay, return change, refund failures |
| `abapay.ts`, `abapayIntl.ts` | AbaPay's x402 endpoint and its international catalogue |
| `topups.ts`, `bitrefill.ts`, `relay.ts` | The backup for phone top-ups: Bitrefill, paid on Base after bridging the price from Celo through Relay; off unless `BITREFILL_SPEND=1` |
| `ripio.ts` | Ripio on-ramp and off-ramp links |
| `buy.ts` | Pays services on [buy](https://usebuy.ai) over x402 from the agent wallet, capped per day, logged at `/api/buy` |
| `verify.ts` | Self: nonce, signature, session, badge check |
| `db.ts` | libSQL on Turso; every accessor is async |

## Money the agent holds, and how it is kept safe

The agent wallet holds money in four cases: a bill drive's pool, a payment waiting for its swap, an x402 payment waiting to be forwarded, and USD₮ a thrift round has tracked until its date. All of them share one wallet, so no step trusts the wallet balance. The round spends only what it tracked.

- **x402:** a payment is forwarded only when the token's `authorizationState` says that payer's exact authorisation was used.
- **Swaps:** each payment is a row tied to its own transaction hash, run one at a time. Every path ends with the drive paid and the rest returned, or everything returned.
- **Bills:** change and refunds go to the real payer behind every payment, including swapped and x402 ones. If AbaPay took the money but did not deliver, the refund waits until AbaPay's own refund transfer is seen on chain. A sweeper finishes those and catches any full drive whose last payment was missed.

## Paying a bill without an account

AbaPay's x402 path needs no account, key or PIN. The agent posts the bill, gets a `402` naming the price, checks the asset is the coin the drive collected, signs one EIP-3009 authorisation and posts again. One trap is checked before anything is signed: AbaPay names coins as `"USA₮"` and `"USD₮"`, and any other spelling silently prices in USDC.

## Reading a sentence

`/new` accepts a plain sentence. A model only *locates* the amount, coin, address and label, and every field is checked against the message: the address must appear character for character in what the person typed. A model can find an address; it can never supply one.

## What Earmark buys

Earmark pays for two things it does not run, through [buy](https://usebuy.ai), Celo's marketplace for agents. Each call is one x402 payment from the agent wallet, with no account or API key.

| Service | When | Price |
|---|---|---|
| Cencori chat completion | Reading a drive typed as a sentence. The bot says it was bought, and links the payment | 0.01 USDC |
| Chainstack Celo RPC | Only when Chainstack and Forno both fail. viem batches the reads, so one payment covers up to 2,000 calls | 0.01 USDC per batch |

The agent wallet also holds other people's money, so buy is kept apart from it:

- **One coin.** buy is paid in USDC, which no bill or swap uses, from what is left after x402 shares still waiting to be forwarded.
- **The catalogue price, no more.** A 402 asking for more than the catalogue says is refused before anything is signed.
- **A daily cap**, `BUY_DAILY_USD`. Past it, or with no USDC to spare, Earmark falls back to its own Cencori key and its own nodes.

Every call is logged with its settlement at [`/api/buy`](https://earmark.chat/api/buy).

It works the other way too. Every open USD₮, USDC or USA₮ drive is an x402 endpoint, so a member's own agent can pay their share with buy. **Pay my share** in the bot prints the command, with the member's Telegram id in it so the payment ticks their instalments:

```
npx @celo/buy curl --max-amount 5 --token USDT "https://earmark.chat/x402/drive/9?amt=5&u=…&name=…"
```

## The rest

- **Database off the host.** Drives and payments can be rebuilt from the chain; chat links, shares, plans and bills cannot, and the host's disk is disposable. They live in Turso.
- **RPC.** Chainstack first, Forno as an automatic fallback, then Chainstack bought through buy. The keyed URL never reaches a browser.
- **Attribution.** Every transaction the agent or the website sends carries the ERC-8021 tag `celo_e8cc99294b28`.
- **Identity.** ERC-8004 agent 9806, with its card embedded as a data URI.

## Deliberate limits

- Earmark pays wallets and listed bill providers, not bank accounts.
- A bill drive holds the pool until the provider is paid.
- A wrong destination is permanent, by design.
- Instalment plans are application state, not chain state.
- Off Celo, a drive cannot pay Earmark's own wallet: there are no bills there to pay it out.
