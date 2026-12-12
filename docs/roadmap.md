# Roadmap

What is built, what is next, and what Earmark depends on. Honest about the difference: everything under "Next" and "Later" is a plan, not a promise. Last updated 12 December 2026.

## Built and live

On Celo mainnet unless it says otherwise.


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
- Earmark for other agents: a registered Self agent opens drives and bill drives over HTTP without holding gas (5 a day per agent), described in OpenAPI and `llms.txt`, with an MCP server for Claude, Cursor and other MCP clients (`npx -y earmark-chat-mcp`).
- Drives on Base, Arbitrum, Polygon and Optimism as well as Celo, since 12 December 2026. Each chain has its own copy of the contract, verified on Sourcify; the new copies also check that the whole amount arrived (see [Architecture](architecture.md)). Off Celo a drive collects dollars (USDC; USD₮ on Arbitrum and Polygon too) and pays the locked wallet directly. Bills, paying in another currency, x402 and standing orders stay on Celo. The bot and the website ask which network; agents pass `chain`. No drive has been opened on the new chains yet. Code: [`agent/src/chains.ts`](../agent/src/chains.ts).
- Standing orders for everyone, switched on 12 December 2026 (details under Next). No member has run one on mainnet yet.
- Webhooks and badges, since 12 December 2026: a signed POST when a drive is paid, fills or closes, retried for about seven hours, added by a Self agent over the API and MCP server or by the wallet that opened a drive. Every drive has a live badge for any website, and a 🖼 button in Telegram. See [Build on Earmark](build.md).

## What Earmark depends on

| Rail | For what | If it stops |
|---|---|---|
| **AbaPay** | Every bill: top-ups and Nigerian electricity | No bill can be paid. Collections and refunds still work, and a bill that cannot be delivered refunds everyone |
| **Textile FX** | Swaps between currencies | Pay in the collection's own coin |
| **Celo** | The contract and every Celo payment, and everything that runs only there | Celo drives, bills, swaps, x402 and standing orders stop. Drives on the other four chains keep working |
| **Base, Arbitrum, Polygon, Optimism** | Drives opened on that chain | Only that chain's drives stop |
| **Ripio** | Buying and cashing out local money | Links only; Earmark never holds the money |
| **buy** | Reading a typed sentence, backup node | Falls back to Earmark's own key and nodes |
| **Self Agent ID** | Who may pay the thrift seat | The seat answers 503 and takes no payment. Unsigned drive payments still go through; a signed one gets 503 until the check is back |
| **Altana** | The standing orders, and funding a thrift round, from a granted session | Those payments stop and nothing moves. An x402 seat can still fund the round |
| **Agent Vault** | Paying buy calls, and signing in from `/signin` | Earmark pays buy from its own wallet, inside its daily cap. Sign-in stops |

A collection, a bill and a swap do not call Altana, Agent Vault or Self Agent ID. If one of them stops, only that row stops.

AbaPay is the single point of failure worth naming. It has already happened once: their airtime supplier had an outage, the bill could not be delivered, and everyone was refunded within minutes. That is the designed behaviour, but one provider is still one provider.

## Next

**Standing orders for everyone: switched on, waiting for its first member.** Any member of a monthly collection can have their share paid from a wallet of their own: 🤖 in /monthly, or "Pay my share automatically" on the drive page. They make an Altana wallet behind a passkey and grant Earmark one session key that can only transfer the collection's coin (USD₮ or USDC), capped per calendar month on chain, for 12 months. Each month Earmark moves the share to its agent and contributes it to the drive, credited to the member; if the drive cannot take it, it goes back. Earmark keeps one key per order, encrypted, and wipes it on stop; the member can also remove it from the wallet with their passkey, pause or stop from the chat or the page, see every payment, and move their money out at any time. It is on because `ORDER_KEY_SECRET` is set. Two things to know: a new wallet's first key pays Altana's registration fee in CELO (the page quotes it live), and no member has run it on mainnet yet.

**A second source for top-ups: built, not switched on yet.** AbaPay stays first for every bill and the only source for electricity. When AbaPay cannot deliver a phone top-up (Nigerian airtime, or a top-up abroad) and the group's money is provably still in Earmark's wallet, Earmark tries Bitrefill before refunding anyone: the same network, matched by name and refused when there is doubt, for exactly the face value the group collected, never a bigger package. If AbaPay still holds the money, nothing is bought a second time; Earmark waits for AbaPay's refund as before. Nothing is prepaid: Bitrefill takes no payment on Celo, so Earmark bridges the exact price from its Celo wallet to its own wallet on Base through [Relay](https://relay.link) (about a second, a few cents) and pays Bitrefill's invoice there. Every transaction Relay hands over is checked before it is signed. Once the bridge is sent, nobody is refunded from Celo until the money is provably back: if Bitrefill fails, its refund lands on Base, is bridged back, and everyone is paid back less the few cents the bridges kept. Every step is recorded, so a restart carries on where it stopped. It runs only with `BITREFILL_SPEND=1`, a Bitrefill key and a little ETH on Base for gas. The key is in place; the switch is off until one real top-up has been run end to end. Code: [`agent/src/topups.ts`](../agent/src/topups.ts), [`agent/src/relay.ts`](../agent/src/relay.ts).

[Bitrefill](https://www.bitrefill.com) is the likely second: mobile refills in 180+ countries, payable by an agent. Its agent catalogue is top-ups, gift cards and eSIMs, so it does not replace AbaPay for utility bills. It settles in USDC on Base, Arbitrum or Polygon, not on Celo, which is why the price is bridged to Base just before paying. **Collections, locked destinations and swaps stay on Celo.** This is a bill being paid elsewhere, not Earmark moving house.

**Fewer ways for a bill to be stuck.** Every failure path ends in a refund, and a top-up AbaPay cannot deliver can now go to the second source instead (above). What still waits is a bill AbaPay took the money for and did not deliver: Earmark pays people back only once AbaPay's refund arrives, so it never pays them out of other drives' money. That wait should get shorter.


## Later

Nothing below is built, and none of it has a date.

### Also wanted

- **More on the other chains.** Paying in another currency off Celo once there is liquidity to swap against, and gas paid in the coin you hold where a chain supports it.

- **Organisations.** One organiser, many payers: schools collecting fees, residents' associations collecting service charges, savings groups.

## Not planned

- Holding anyone's money. A wallet collection pays the locked address in the same transaction, and a bill pool is only held until the provider is paid.
- A token.
- Changing a destination after a collection opens, for any reason, including a mistyped address. That limit is the product.
