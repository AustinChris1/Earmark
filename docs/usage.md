# Using Earmark

**In short:** add the bot to your group and tap buttons, or open the website and connect a wallet. No typing commands, no app to install.

## In Telegram: tap, don't type

Add [@Earmarked_bot](https://t.me/Earmarked_bot) to your group and send `/menu`. Everything is a button.

| Button | What it does |
|---|---|
| ➕ **New drive** | Pick the network, the coin, the amount and the wallet it pays, give it a name, confirm |
| ⚡ **Pay a bill** | Electricity or airtime: pick the provider, enter the meter or phone number, pick an amount and a coin, confirm |
| 🛍 **Airtime & gift cards** | Airtime or a gift card, then the country and the network or shop. For airtime, send the phone number. Pick an amount and the chain the group holds USDC on, then confirm. Earmark buys it through Bitrefill when the drive fills |
| 🌍 **Airtime abroad** | Pick the country and network, enter the number with its country code, pick a top-up and a coin, confirm |
| ➗ **Split evenly** | Divides the drive between everyone the bot has seen in the group. Anyone it missed taps **Count me in** |
| 💳 **Pay my share** | Your own pay link, as a button and a QR code |
| 🧾 **Who has paid** | The tally, with a Refresh button |
| 🔔 **Nudge everyone** | A friendly ping to whoever still owes |
| 🗓 **Instalments** | Spreads each share over days, weeks or months |
| 🔁 **Monthly** | Collections in this chat that open again every month, with Pause, Resume and Stop. On Celo, members also get 🤖 **Pay my share automatically** |
| ✅ **Verify me** | Prove you're a real person with Self, once |

When a gift card is bought, the group gets a message with **🔑 Show my code**. Tapping it shows the code in a pop-up that only the person who opened the drive can see; anyone else who taps is told no. `/shop` opens the same flow.

Every drive card also has **Set instalments**, **Close drive**, **🔁 Repeat monthly** and **🖼 Website badge**. Only the person who opened a drive can close it or make it monthly. The badge button gives you a snippet that shows the drive's progress on any website.

> **A bill abroad that isn't airtime**, like rent in another country or a power bill in Buenos Aires? Open a normal drive locked to the wallet of whoever will pay it. When it fills, they get a Ripio link to cash out to their bank in Argentina, Brazil, Mexico or Colombia.

## On the website

Go to <https://earmark.chat/app> and connect a wallet.

- **New drive → Pay an address:** the same as the bot, from your own wallet. Pick the network first; each option says which coins it takes, and your wallet is asked to switch.
- **New drive → Pay a bill:** Nigerian electricity, Nigerian airtime or airtime abroad, with a live price. The drive opens from your wallet with Earmark as the payee, then you sign once to attach the bill. Only your wallet can see the token afterwards.
- **New drive → Buy something:** airtime, data or a gift card. Pick the country, the network or shop, the amount and the chain, and the live price shows what the drive collects in USDC. The drive opens from your wallet with Earmark as the payee, then you sign once to say what it buys. When it's bought, **I opened this drive: show the code** on the drive page shows a gift card's code to your wallet alone.
- **Have a link?** Paste a pay link or a drive number to open it.
- **On a drive you opened:** **Repeat it monthly** picks a day, **Put it on a website** copies the badge, and **Webhooks** sends a signed message to your server when it's paid, fills or closes. Each one asks your wallet to sign a message, never to send money. See [Build on Earmark](./build.md).

You don't need Telegram for any of it.

## Paying a share

1. Open the link from the chat, or scan its QR code with your phone's wallet browser.
2. The coins that can pay this drive are at the top. Search if you hold something else. Each coin shows its country, so Argentine pesos and Mexican pesos don't get mixed up.
3. Confirm in your wallet. The first time you pay in the drive's own coin it takes two approvals. Paying in another coin is one transfer to Earmark, which swaps it and pays.
4. The chat announces it, with a receipt on the network's explorer: Celoscan, Basescan, Arbiscan, Polygonscan or Optimism Etherscan.

**Wallets that work:** MetaMask, Rabby, Coinbase Wallet, Valora, MiniPay's browser, or any wallet with a browser. On Base, Arbitrum, Polygon or Optimism, the page says which network the drive is on and asks your wallet to switch. You'll need a little of that network's gas coin: ETH, or POL on Polygon. MiniPay is Celo only.

## Which coin should we collect?

| If your group | Collect |
|---|---|
| Is all in Nigeria, paying a bill | USA₮ |
| Has people paying in USDC, Argentine pesos, reais, Colombian pesos, naira or rupiah | USD₮ |
| Is paying someone who wants naira | cNGN |
| Is paying someone in Argentina or Brazil | wARS or wBRL, so they can cash out with Ripio |

On Celo, Earmark accepts 26 stablecoins, each checked on chain before it was listed: USDT, USDC, USAT, USDm, cNGN, NGNm, IDRX, the Mento local currencies and Ripio's wFIAT coins.

## Try it with a dollar

1. **Get about a dollar of USD₮ onto Celo.** Withdraw from an exchange on the Celo network, or buy some inside MiniPay.
2. **Open a tiny bill drive:** ⚡ Pay a bill → MTN airtime → ₦100. It collects about 0.08 USD₮.
3. **Pay it from a different wallet** than the one that opened it.
4. **Watch:** the airtime lands, the receipt is posted, and the unused 2% comes back to the payer.

To try a swap, pay a USD₮ drive in Argentine pesos. The Ripio link on the pay page sells you some.

## Typed shortcuts

Prefer typing? These all work too.

| Command | Does |
|---|---|
| `/new 450 USDT 0xWallet Rent for March` | Opens a drive in one line. You can also just describe it in a sentence |
| `/bill mtn 08031234567 500 usdt` | A Nigerian bill drive in one line |
| `/abroad` | Airtime abroad, step by step |
| `/split @ada 40 @emeka 30` | Set amounts per person |
| `/plan weekly 4` | Instalments |
| `/pay`, `/tally`, `/remind`, `/close` | Pay link, tally, nudge, close |
| `/verify` | Prove you're a real person with Self, once |
| `/monthly` | Collections in this chat that open every month |
| `/orders` | Your own shares that pay themselves, with Pause and Stop |

The owner also has `/round` (a thrift round) and `/signin` (a stored login); see [How it works](./how-it-works.md#the-owners-tools-from-the-hackathons).

## When something looks wrong

- **My payment isn't showing.** Earmark checks the chain every twelve seconds. Give it a moment, then tap Refresh.
- **"AbaPay could not price that."** The provider may be paused, or the number isn't valid for it. Try again, or pick another provider.
- **The swap price won't load.** Textile needs about a dollar per swap. Pay a little more, or pay in the drive's own coin.
- **The bot is quiet.** The server naps when nobody's using it. The first message after a nap can take up to a minute.
- **"This drive is closed."** Closing is final. Open a new one.
- **"Works on Celo drives only for now."** Bills, paying in another coin, agent payments and shares that pay themselves run on Celo. Open the drive on Celo for those.
- **A webhook says failing.** Your server didn't answer within 8 seconds. Earmark keeps trying for about seven hours; the drive page shows how it's going, and **Test** sends a fresh event.
