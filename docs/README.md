# Earmark

A group chat collects money for one named bill, and the money can only go where the group locked it.

> Earmark fixes the moment money usually goes missing: not the transfer, the arrival. The school fees reach a person, and the person is where the intent breaks.

## Two kinds of drive

| | A wallet drive | A bill drive |
|---|---|---|
| **For** | Rent, school fees, a vendor, anyone with a wallet on Celo, Base, Arbitrum, Polygon or Optimism | Nigerian electricity, Nigerian airtime, a phone top-up in 140+ countries |
| **Pays** | The address the group locked | The provider, through AbaPay |
| **Who holds the money** | Nobody. Each share goes from the payer to the address in one transaction | Earmark's wallet, until the drive is full and the bill is paid |
| **If it goes wrong** | The address is permanent; check it before you pay | Unused money comes back. An unpaid bill comes back in full |

## On the chain you use

A drive runs on Celo, Base, Arbitrum, Polygon or Optimism, picked when it opens, and everyone pays on that chain. Each chain has its own copy of the contract, verified, with no owner and no withdraw. Celo has every coin, bills and paying in another currency; elsewhere a drive collects dollars and pays the locked wallet directly.

## Every month

Rent, a service charge, the electricity. Whoever opened a drive picks a day, and Earmark opens that month's drive with the same coin, destination, amount and shares, and posts it in the group. A member of a monthly collection on Celo can let their own wallet pay their share each month, up to a cap the wallet itself enforces, and stop it whenever they like.

## Pay in your own money

A drive collects one coin, but people do not all hold it. A share can be paid in **USDC, naira (cNGN), Argentine pesos (wARS), reais (wBRL), Colombian pesos (wCOP), rupiah (IDRX), USD₮ or USA₮**, and Earmark swaps it into the drive's coin on Textile FX. No Argentine pesos on chain yet? The pay page links straight into Ripio to buy some.

So an aunt in Buenos Aires can pay her share of a Lagos light bill in pesos, and the meter still gets paid in naira.

## On a date

A thrift round is one payout. The group names an address and a date. On that date, USD₮ the round tracked is paid to that address in the round's coin, swapped on Textile when it is not USD₮. An agent paying the seat needs a Self Agent ID. An Altana session can fund the same round inside a daily cap. The steps and the settlements are in [How it works](./how-it-works.md).

## Who it is for

- **Families and diaspora** paying for one thing together: fees, a medical bill, rent
- **Housemates and compounds** on a shared meter or a data bundle
- **Small groups** with a recurring levy, where a treasurer holds the cash today
- **Agents** paying another agent over x402, or opening drives for the people they work for
- **Apps** that want to know the moment a share lands, or show a drive's progress on their own page

## The one limit worth knowing

Earmark pays wallets and a list of bill providers. It has no banking rails. If a school is not on chain and is not a bill Earmark can pay, the group locks a trusted person's wallet instead, and that person cashes out with Ripio. Earmark guarantees the money reaches the account the group named. It does not guarantee that account belongs to an institution.

## The name

To earmark money is to set it aside for one purpose. The word comes from farming: a notch cut into an animal's ear to say this one is spoken for, and a notch cannot be undone. The destination is cut into a drive when it opens, and nobody on the way can re-mark it. The logo is that notch.

## Read next

- [What people use it for](./usecases.md): eleven situations, and when it is the wrong tool
- [How it works](./how-it-works.md): what happens to a payment, step by step
- [Using it](./usage.md): the buttons, the website, and how to test it
- [Build on Earmark](./build.md): the API, webhooks, the badge and the MCP server
- [Architecture](./architecture.md): for anyone reading the code
- [FAQ](./faq.md): what people ask before they pay
- [Roadmap](./roadmap.md): what is built, what it depends on, and what is next
- [Privacy](./privacy.md): what Earmark keeps, and what is public
- [Terms](./terms.md): when Earmark holds money, what it costs, and where to get help

## What is live

| Piece | Where |
|---|---|
| Agents at Work | [Best Stablecoin Adoption](https://x.com/celo/status/2103473354309337550), September 2026 |
| Open Rails | [1st place, USA₮ with x402](https://x.com/celo/status/2121241718356140237), $750, November 2026 |
| Contracts | [Celo](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae), [Base](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e), [Arbitrum](https://arbiscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e) and [Polygon](https://polygonscan.com/address/0x543c254d866325d731bd16f9e74720e70db1402e), each verified on Sourcify |
| MCP server | [`earmark-chat-mcp`](https://www.npmjs.com/package/earmark-chat-mcp) on npm and the MCP registry |
| Agent identity | ERC-8004 [agent 9806](https://8004scan.io/agents/celo/9806) |
| Bot | [@Earmarked_bot](https://t.me/Earmarked_bot) |
| Web | <https://earmark.chat> |
