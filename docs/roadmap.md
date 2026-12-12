# Roadmap

**In short:** what's built, what's next, and what Earmark leans on. Everything under "Next" and "Later" is a plan, not a promise. Last updated 12 December 2026.

## Built and live

On Celo unless it says otherwise.

**The core**
- Collections locked to a destination the contract won't let anyone change.
- Paying in your own currency: Earmark swaps on Textile FX, and the payee only ever gets the coin the collection named.
- Bills Earmark pays itself through AbaPay: phone top-ups in 140+ countries, and Nigerian electricity. Unused money comes back.
- Ripio links to buy or cash out pesos and reais in Argentina, Brazil, Mexico and Colombia.
- Telegram buttons, the website with any wallet, or another agent.

**Since 12 December 2026**
- **Five networks.** Drives on Base, Arbitrum, Polygon and Optimism as well as Celo. Each has its own copy of the contract, verified on Sourcify, and the new copies also check that the full amount arrived (see [Architecture](architecture.md)). Off Celo a drive collects dollars (USDC, plus USD₮ on Arbitrum and Polygon) and pays the locked wallet. No outside group has opened a drive on the new networks yet.
- **Monthly collections.** A drive opens again on the same day each month, with the same coin, destination and shares, and a bill priced again. Only whoever set it up can pause or stop it.
- **Shares that pay themselves.** A member's own Altana wallet pays their share each month, inside a cap the wallet enforces. Switched on; no member has used it on mainnet yet.
- **A backup for phone top-ups.** When AbaPay can't deliver, Earmark buys the same top-up from Bitrefill, paid on Base a second after moving the price from Celo through Relay. Tested live: ₦500 of MTN airtime delivered in 28 seconds.
- **Buy together, from any chain.** A drive on any of the five networks buys a phone top-up, a data bundle or a gift card through Bitrefill when it fills: paid directly on Base, Arbitrum and Polygon, bridged to Base through Relay from Celo and Optimism. Change and refunds go back on the drive's own network, and a gift card's code goes only to whoever opened the drive. From Telegram, the website, the agent API and the MCP server. Tested live: ₦100 of MTN airtime from Celo, bridged (30 seconds after the order); the same on Base, paid directly (22 seconds); and a ₦500 Spar gift card on Base (27 seconds, code shown only to the opening wallet). Not yet run live: purchases on Arbitrum, Polygon and Optimism.
- **Webhooks and badges.** A signed message to an app when a drive is paid, fills or closes, retried for about seven hours. Every drive has a live badge for any website, and a 🖼 button in Telegram. See [Build on Earmark](build.md).

**For agents**
- An agent can pay a share over x402 with one command.
- A registered Self agent can open drives, bill drives and purchase drives over HTTP without holding gas (5 a day each), described in OpenAPI and `llms.txt`, with an MCP server for Claude, Cursor and other AI tools (`npx -y earmark-chat-mcp`).
- Earmark has its own on-chain identity: ERC-8004 agent 9806. It pays per call for its own language model and a backup node through buy.

**From the hackathons (owner only):** a thrift round with a Self Agent ID check on its seat, the owner's daily airtime top-up (ended 7 December 2026), and sign-in through Agent Vault. See [How it works](how-it-works.md#the-owners-tools-from-the-hackathons).

## What Earmark depends on

| Service | Used for | If it stops |
|---|---|---|
| **AbaPay** | Every bill, first | Phone top-ups try Bitrefill instead; electricity can't be paid. Everything else works, and an undelivered bill refunds everyone |
| **Bitrefill and Relay** | The backup for phone top-ups | Top-ups AbaPay can't deliver are refunded, as before |
| **Textile FX** | Swapping currencies | Pay in the collection's own coin |
| **Celo** | The main contract and everything Celo-only | Celo drives, bills, swaps, agent payments and shares that pay themselves stop. Drives on the other four networks keep working |
| **Base, Arbitrum, Polygon, Optimism** | Drives on that network | Only that network's drives stop |
| **Ripio** | Buying and cashing out local money | Just links; Earmark never holds the money |
| **Altana** | Shares that pay themselves | Those payments pause and nothing moves |
| **buy** | Reading a typed sentence, a backup node | Earmark falls back to its own key and nodes |
| **Self** | Proving a collector is a person, and checking agents | Verifying pauses; agents can't open drives until it's back |

A collection, a bill and a swap don't call Altana, buy or Self. If one of them stops, only its row stops.

AbaPay used to be the single point of failure worth naming. It happened once: their airtime supplier went down, the bill couldn't be delivered, and everyone was refunded within minutes. Now phone top-ups have Bitrefill behind them. Electricity still has only AbaPay.

## Next

- **Real groups, not our own wallets.** The honest gap: so far, most activity has come from the team's own wallets. The next milestone is outside groups and agents paying real bills: a family, an association, an app, an agent. If that's you, [say hi](https://t.me/Earmarked_bot).
- **Fewer ways for a bill to get stuck.** Every failure ends in a refund, but one wait remains: when AbaPay took the money and didn't deliver, Earmark refunds only once AbaPay's refund arrives, so it never uses other drives' money. That wait should get shorter.
- **Polygonscan and Celoscan verification.** Sourcify has every contract. Polygonscan hasn't indexed the Polygon one yet, and Celoscan misreads the attribution tag at the end of the Celo deploy.

## Later

Nothing here is built, and none of it has a date.

- **More on the other networks.** Paying in another currency off Celo once there's enough to swap against, and gas paid in the coin you hold where a network supports it.
- **Organisations.** One organiser, many payers: schools collecting fees, associations collecting service charges, savings groups.

## Not planned

- Holding anyone's money. A wallet collection pays the locked address in the same step, and a bill pot is held only until the provider is paid.
- A token.
- Changing a destination after a collection opens, for any reason, including a typo. That limit is the product.
