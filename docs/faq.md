# Questions people ask

Straight answers about what the code actually does. Where there's a limit, we say so.

## Does Earmark ever hold my money?

**On a wallet drive, never.** Your payment goes from your wallet to the locked destination in one step. The contract has no balance, no "withdraw" and no owner.

**On a bill drive, briefly.** A meter or a phone has no wallet, so those drives are locked to Earmark's own wallet. The money waits there until the drive is full, Earmark pays the provider, and anything unused goes back to the people who paid. If the bill can't be paid, everyone gets their share back.

## Can the destination be changed after a drive opens?

No. It's written once, when the drive is created. There's no function to edit it, no owner and no upgrade, and you can check that in the published source code instead of taking our word for it.

## How do I know the person who opened the drive is real?

They can prove it once with Self. Self reads a passport or national ID on their own phone and gives their wallet a badge that can't be passed on. Earmark never sees the document; it only checks the badge exists. The wallet is tied to their Telegram account with a signed message first, so nobody else can claim it.

Two honest caveats. Self doesn't accept every document yet (Nigerian passports say "coming soon"), so it isn't required everywhere. And it proves the collector is a person, not who owns the destination wallet. You check that one on the explorer.

## What if a drive is full, closed, or past its date?

The contract refuses the payment and nothing leaves your wallet. A payment that would push the total past the target is refused too, and a drive closes itself the moment it hits its target.

## Can I get a refund?

On a wallet drive, no. Your payment already reached the payee, so a refund is between you and them.

On a bill drive, unused money comes back after the provider is paid. If the bill can't be paid, the whole pot comes back.

## What happens if AbaPay can't deliver my airtime?

Earmark tries Bitrefill, a second provider, before refunding anyone: the same network, for exactly what the group collected. It pays Bitrefill on Base, moving the money from Celo in about a second for a few cents. If that fails too, everyone is refunded. Electricity always goes through AbaPay.

## Can we buy a gift card or airtime together?

Yes, from any of the five chains. In Telegram tap **🛍 Airtime & gift cards**. On the website go to **New drive → Buy something**. Pick a phone top-up, a data bundle or a gift card, and the chain your group holds USDC on. When the drive is full, Earmark buys it from Bitrefill with that money. Unused money goes back on the same chain. If it can't be bought, everyone is refunded.

A gift card's code goes only to the person who opened the drive. Earmark keeps it so it can show it to them again, and never posts it to the group.

## Which wallets and coins work?

Any wallet with a browser or a connect button: MetaMask, Rabby, Coinbase Wallet, Valora, MiniPay's browser.

- **On Celo:** 26 stablecoins, each checked on chain before it was listed. The dollar coins (USDT, USDC, USAT, USDm), cNGN and NGNm for naira, IDRX for rupiah, the Mento local currencies (KESm, GHSm, ZARm, XOFm, BRLm, COPm and more) and Ripio's coins for Latin America (wARS, wBRL, wMXN, wCOP, wPEN, wCLP).
- **On Base, Arbitrum, Polygon and Optimism:** dollars. USDC, plus USD₮ on Arbitrum and Polygon.

A drive collects one coin, but a USD₮ drive can also be paid in USDC, USA₮, Argentine pesos, reais, Colombian pesos, naira or rupiah, and Earmark swaps them in.

Earmark isn't listed in MiniPay's Discover tab yet, so open the pay link in MiniPay's browser.

## Which networks does Earmark run on?

Celo, Base, Arbitrum, Polygon and Optimism. When you open a drive you pick one, and everyone pays on it. Celo is the only one with every coin, bills and paying in another currency. MiniPay works on Celo only, so a drive on another network is paid from MetaMask, Coinbase Wallet or similar.

## Can my app or agent hear about payments?

Yes. A webhook sends a signed message to your server when a drive is paid, reaches its target or closes, and keeps retrying for about seven hours if your server is down. An agent adds one through the API or the MCP server. Whoever opened a drive can add one from its page. See [Build on Earmark](./build.md).

## Can I show a drive on my own website?

Yes. Every drive has a live badge: a little picture of its name and progress that links to the pay page. Copy it from the drive's page, or tap 🖼 Website badge in Telegram.

## Can someone outside the chat, or an AI agent, pay a share?

Yes. On Celo, every open drive can be paid by an agent with no screen at all (it's called x402): the agent asks for the price, signs, and it's done. That's the diaspora case: a relative abroad, or their agent, pays into the same locked destination without a local bank account.

## Can it pay my school's bank account?

Not a bank account. Earmark pays a wallet the group locked, or, on a bill drive, a Nigerian electricity or airtime provider or a phone top-up abroad. It doesn't prove a wallet belongs to an institution, so check the address before you pay.

## What if the person who opened the drive typed the wrong address?

They can close the drive so nobody else pays into it, then open a correct one. Money already sent is at that address, and Earmark can't pull it back. That's why every pay page shows the full destination with an explorer link before you confirm.

## What does it cost?

Earmark takes no fee. You pay the network's gas, usually a fraction of a cent: in CELO or a stablecoin on Celo (depending on your wallet), ETH on Base, Arbitrum and Optimism, and POL on Polygon.

## Can the bill be paid over time?

Yes. `/plan weekly 4` spreads each share into instalments with due dates. Earmark nudges whoever is due, marks instalments paid from the chain, and the pay link always shows what's owed next. A drive can also have a closing date, after which it stops taking payments.

## Do I need Telegram?

No. The bot is the easiest way for a group, but on the website you can connect a wallet, open drives, or pay a link someone sent you. An agent can pay with no human at all.

## Can anyone see my drive?

Anyone with the pay link can open it and pay. The drives page doesn't list other people's drives. But a drive lives on a public blockchain, so its label and amounts are public to anyone who finds it. Don't put a secret in the label.

## What does the AI actually decide?

Almost nothing, on purpose. Earmark is an "agent" because it has its own wallet and identity (ERC-8004 agent #9806) and acts on chain. When you describe a drive in a sentence, a language model picks out the amount, coin, address and label, and each one is checked against what you typed. It can find an address in your message; it can never invent one.

## Has anyone independent looked at this?

Yes, a few ways.

- **The code matches what's deployed.** Every contract is verified on Sourcify as an exact match of the code running on chain, and on Basescan, Arbiscan and Optimism Etherscan too. "No withdraw" is something you can check, not something we claim.
- **A security review.** Savant pointed out that a coin charging a fee on every transfer could make a drive count more than arrived. The newer contracts refuse that; the README says Celo's drives assume fee-free coins.
- **AI reviewers.** Two rounds of independent reviewer agents on AskBots tried to break the trust story: 4.0 out of 10 before their fixes, 7.0 after. What they still wanted, a real payment they could see, now exists on drive #4.

## What if the bot or the website goes down?

On a wallet drive, your money is fine. It already went to the locked address, and anyone can use the contract directly. On a bill drive, the pot is in Earmark's wallet until the provider is paid, so that step needs Earmark to be running. If it can't pay, the refund still happens when it's back.

## Why is it called Earmark?

To earmark money is to set it aside for one purpose before it can be spent on anything else. The word comes from farming: a notch cut into an animal's ear to say "this one is spoken for", and a notch can't be undone. Earmark does that to a payment. The logo is the literal earmark: an ear with a notch.
