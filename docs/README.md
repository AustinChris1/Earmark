# Earmark

**In short:** a group chips in for one thing, and the money can only go where the group said it would.

Think of the family WhatsApp group raising school fees. Everyone sends money to one cousin, the cousin promises to pay the school, and then the cousin's rent is due. Nobody stole anything, but the money didn't arrive. Earmark takes the cousin out of the middle. The school's wallet is locked in before anyone pays, and every share goes straight there.

## Three kinds of drive

A collection on Earmark is called a **drive**. There are three kinds.

| | A wallet drive | A bill drive | A purchase drive |
|---|---|---|---|
| **Good for** | Rent, school fees, a vendor, anyone with a crypto wallet | Nigerian electricity, Nigerian airtime, a phone top-up in 140+ countries | Airtime, data or a gift card, bought from any of the five chains |
| **Where the money goes** | The wallet the group locked | The provider, paid by Earmark through AbaPay | Bitrefill, paid by Earmark |
| **Who holds the money** | Nobody. Each share goes from your wallet to theirs in one step | Earmark, until the drive is full and the bill is paid | Earmark, until the drive is full and it's bought |
| **If something goes wrong** | The wallet can't change, so check it before you pay | Unused money comes back. If the bill can't be paid, everyone gets it all back | The same, on the drive's own chain. A gift card's code goes only to whoever opened the drive |

## On the chain you use

A drive runs on one network: **Celo, Base, Arbitrum, Polygon or Optimism**. You pick when you open it, and everyone pays on that network. Each network has its own copy of Earmark's contract, checked and published so anyone can read it, with no owner and no way to take money out.

Celo has everything: every coin, AbaPay bills, and paying in your own currency. On the other four, a drive collects dollars and pays the locked wallet directly, or buys airtime, data or a gift card through Bitrefill.

## Every month, on its own

Rent, a service charge, the light bill. Whoever opened a drive picks a day, and Earmark opens a fresh one every month with the same amount, the same wallet and the same shares, then posts it in the group.

Members can go one step further and let their own wallet pay their share each month, up to a limit the wallet itself enforces. They can stop it any time.

## Pay in your own money

A drive collects one coin, but not everyone holds it. You can pay your share in **USDC, naira (cNGN), Argentine pesos (wARS), reais (wBRL), Colombian pesos (wCOP), rupiah (IDRX), USD₮ or USA₮**, and Earmark swaps it on the way.

So an aunt in Buenos Aires can pay her share of a Lagos light bill in pesos, and the meter still gets paid in naira. No pesos on chain yet? The pay page links to Ripio to buy some.

## Who it's for

- **Families and the diaspora** paying for one thing together: fees, a hospital bill, rent back home
- **Housemates** sharing a meter or a data bundle
- **Clubs, churches and associations** that collect dues, where a treasurer holds the cash today
- **AI agents** paying a share for someone, or opening a drive for the people they work for
- **Apps and websites** that want to know the moment a share lands, or show a drive's progress

## The one limit worth knowing

Earmark pays wallets and a list of bill providers. It can't pay a bank account. If your school isn't on chain and isn't a bill Earmark can pay, lock the wallet of someone you trust instead, and they cash out with Ripio.

Earmark promises the money reaches the wallet the group named. It can't promise that wallet belongs to the school. That's why you agree on the wallet before the drive opens.

## Why "Earmark"?

To earmark money is to set it aside for one purpose. The word comes from farming: a notch cut into an animal's ear to say "this one is spoken for", and a notch can't be undone. Earmark cuts the destination into a drive when it opens, and nobody along the way can change it. The logo is that notch.

## Read next

- [What people use it for](./usecases.md): twelve real situations, and when it's the wrong tool
- [How it works](./how-it-works.md): what happens to your money, step by step
- [Using it](./usage.md): the buttons, the website, and how to try it with a dollar
- [Build on Earmark](./build.md): for developers and agents. The API, webhooks, badges and the MCP server
- [Architecture](./architecture.md): for anyone reading the code
- [FAQ](./faq.md): what people ask before they pay
- [Roadmap](./roadmap.md): what's built, what's next, and what Earmark depends on
- [Privacy](./privacy.md): what Earmark keeps, and what's public
- [Terms](./terms.md): when Earmark holds money, what it costs, and where to get help

## What's live

| What | Where |
|---|---|
| Celo Agents at Work | [Best Stablecoin Adoption](https://x.com/celo/status/2103473354309337550), September 2026 |
| Celo Open Rails | [1st place, USA₮ with x402](https://x.com/celo/status/2121241718356140237), November 2026 |
| Contracts | [Celo](https://celoscan.io/address/0x93316de31b4f891c56cf3b65a3f96aa6b04192ae), [Base](https://basescan.org/address/0x543c254d866325d731bd16f9e74720e70db1402e), [Arbitrum](https://arbiscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e), [Polygon](https://polygonscan.com/address/0x543c254d866325d731bd16f9e74720e70db1402e) and [Optimism](https://optimistic.etherscan.io/address/0x543c254d866325d731bd16f9e74720e70db1402e), each verified on Sourcify |
| MCP server for AI agents | [`earmark-chat-mcp`](https://www.npmjs.com/package/earmark-chat-mcp) on npm and the MCP registry |
| Agent identity | ERC-8004 [agent 9806](https://8004scan.io/agents/celo/9806) |
| Telegram bot | [@Earmarked_bot](https://t.me/Earmarked_bot) |
| Website | <https://earmark.chat> |
