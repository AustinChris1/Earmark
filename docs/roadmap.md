# Roadmap

What is built, what is next, and what Earmark depends on. Honest about the difference: everything under "Next" and "Later" is a plan, not a promise. Last updated 12 December 2026.

## Built and live on Celo mainnet

- Collections locked to a destination the contract will not let anyone change.
- Paying in another currency. Earmark swaps on Textile FX, and the payee only ever receives the coin the collection named.
- Bills Earmark pays itself through AbaPay over x402: phone top-ups in 140+ countries, and electricity in Nigeria. Unused money goes back.
- Ripio links to buy or cash out pesos and reais in Argentina, Brazil, Mexico and Colombia.
- An agent can pay a share over x402 with one command, and Earmark pays per call for its own model and a backup node through buy.
- Telegram, the website with any Celo wallet, or another agent. ERC-8004 identity, agent 9806.
- A thrift round: one locked address, one date, paid in the recipient's coin and sent only there.
- Self Agent ID on that round's seat. An agent with none is turned away. A drive payment may be signed too: a valid signature is recorded as that agent's, a bad one is refused.
- Standing orders from the owner's Altana session: a cNGN payment swapped on Textile and sent only to a locked wallet, and an airtime bill the owner's Self agent pays over x402.
- An Altana session that can fund the round, inside a daily cap, until it expires.
- Agent Vault paying Earmark's buy calls under the owner's card limits, and sign-in from `/signin`. Earmark never holds the vault's key or the password.
- Monthly collections: a drive opens again on the same day every month, with the same coin, destination and shares, and a bill priced again by AbaPay. Set up from Telegram or by the opening wallet on the website; only whoever set it up can pause or stop it.
- Earmark for other agents: a registered Self agent opens drives and bill drives over HTTP without holding gas (5 a day per agent), described in OpenAPI and `llms.txt`, with an MCP server for Claude, Cursor and other MCP clients.

## What Earmark depends on

| Rail | For what | If it stops |
|---|---|---|
| **AbaPay** | Every bill: top-ups and Nigerian electricity | No bill can be paid. Collections and refunds still work, and a bill that cannot be delivered refunds everyone |
| **Textile FX** | Swaps between currencies | Pay in the collection's own coin |
| **Celo** | The contract and every payment | Everything stops |
| **Ripio** | Buying and cashing out local money | Links only; Earmark never holds the money |
| **buy** | Reading a typed sentence, backup node | Falls back to Earmark's own key and nodes |
| **Self Agent ID** | Who may pay the thrift seat | The seat answers 503 and takes no payment. Unsigned drive payments still go through; a signed one gets 503 until the check is back |
| **Altana** | The standing orders, and funding a thrift round, from a granted session | Those payments stop and nothing moves. An x402 seat can still fund the round |
| **Agent Vault** | Paying buy calls, and signing in from `/signin` | Earmark pays buy from its own wallet, inside its daily cap. Sign-in stops |

A collection, a bill and a swap do not call Altana, Agent Vault or Self Agent ID. If one of them stops, only that row stops.

AbaPay is the single point of failure worth naming. It has already happened once: their airtime supplier had an outage, the bill could not be delivered, and everyone was refunded within minutes. That is the designed behaviour, but one provider is still one provider.

## Next

**Standing orders for everyone: built, not switched on yet.** Any member of a monthly collection can have their share paid from a wallet of their own: 🤖 in /monthly, or "Pay my share automatically" on the drive page. They make an Altana wallet behind a passkey and grant Earmark one session key that can only transfer the collection's coin (USD₮ or USDC), capped per calendar month on chain, for 12 months. Each month Earmark moves the share to its agent and contributes it to the drive, credited to the member; if the drive cannot take it, it goes back. Earmark keeps one key per order, encrypted, and wipes it on stop; the member can also remove it from the wallet with their passkey, pause or stop from the chat or the page, see every payment, and move their money out at any time. It turns on when `ORDER_KEY_SECRET` is set. Two things to know: a new wallet's first key pays Altana's registration fee in CELO (the page quotes it live), and no member has run it on mainnet yet.

**A second source for top-ups: built, not switched on yet.** AbaPay stays first for every bill and the only source for electricity. When AbaPay cannot deliver a phone top-up (Nigerian airtime, or a top-up abroad) and the group's money is provably still in Earmark's wallet, Earmark tries Bitrefill before refunding anyone: the same network, matched by name and refused when there is doubt, for exactly the face value the group collected, never a bigger package. If AbaPay still holds the money, nothing is bought a second time; Earmark waits for AbaPay's refund as before. It runs only with `BITREFILL_SPEND=1`, a Bitrefill key and a dollar balance at Bitrefill, none of which exist yet. Code: [`agent/src/topups.ts`](../agent/src/topups.ts).

[Bitrefill](https://www.bitrefill.com) is the likely second: mobile refills in 180+ countries, payable by an agent. Its agent catalogue is top-ups, gift cards and eSIMs, so it does not replace AbaPay for utility bills. It settles in USDC on Base, Arbitrum or Polygon, not on Celo, so Earmark pays from a dollar balance held at Bitrefill, topped up from one of those, and the drive's money on Celo covers what that balance spent. **Collections, locked destinations and swaps stay on Celo.** This is a bill being paid elsewhere, not Earmark moving house.

**Fewer ways for a bill to be stuck.** Every failure path ends in a refund, and a top-up AbaPay cannot deliver can now go to the second source instead (above). What still waits is a bill AbaPay took the money for and did not deliver: Earmark pays people back only once AbaPay's refund arrives, so it never pays them out of other drives' money. That wait should get shorter.

## Later

Nothing below is built, and none of it has a date.

### Earmark on more than one chain

A group should not have to care which chain anyone is on. The aim is to open a collection wherever the money already is, starting with the EVM chains people actually hold stablecoins on: Base, Arbitrum, Polygon, Optimism. **Celo stays home**, because it is where the fee abstraction, the local currencies and the bill rails are.

This is a real project, not a setting. What it involves:

- **The contract on each chain.** `Earmark.sol` has no owner and no upgrade path, so each chain gets its own deployment at its own address, verified the same way.
- **The agent watching each chain.** One watcher per chain, each with its own last-seen block, and codes that say which chain a collection is on.
- **Different money on each chain.** The 26 Celo stablecoins are a Celo list. Base has USDC, Arbitrum has its own, and each needs checking on chain before it is offered.
- **Swaps stay where the liquidity is.** Textile FX is on Celo, so paying in another currency stays a Celo feature until there is somewhere else to do it.
- **Gas paid in the coin you hold** is a Celo feature. On other chains, a payer needs that chain's gas token.

The honest version: a collection on Base would be a locked destination, shares and a tally, without the local currencies or the bill rails. Those stay on Celo until the same pieces exist elsewhere.

### Also wanted

- **Organisations.** One organiser, many payers: schools collecting fees, residents' associations collecting service charges, savings groups.

## Not planned

- Holding anyone's money. A wallet collection pays the locked address in the same transaction, and a bill pool is only held until the provider is paid.
- A token.
- Changing a destination after a collection opens, for any reason, including a mistyped address. That limit is the product.
