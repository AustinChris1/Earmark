# Privacy

Plain words, matching what the code does. Last updated 28 November 2026.

## The short version

- Earmark keeps what it needs to run a drive in a group, and nothing about you that it does not use.
- **Anything on chain is public and permanent,** on every chain Earmark runs on alike. That includes drive labels, amounts, wallet addresses, and the note attached to a payment made from a pay link.
- No ads, no analytics, no cookies. The website remembers one thing in your browser: light or dark mode.

## What is public on the chain

When a drive opens, its **label, coin, target and destination** are written to Celo. When you pay, your **wallet address and the amount** are too. A payment made from a pay link also carries a short note, `tg:<your Telegram number>:<your name>`, so the bot can match it to you in the chat.

Nobody, including Earmark, can delete any of this. Do not put a secret in a drive's label.

## What Earmark keeps

Stored in Earmark's database (Turso), to run the bot:

| What | Why |
|---|---|
| Your Telegram user number and display name, for groups the bot is in | To split a drive evenly, mention you in a nudge, and match your payments |
| Which chat a drive belongs to, the shares and any instalment plan | To keep the tally and send reminders |
| Your wallet address, if you link it with `/verify` | To check your Self badge |
| For a bill drive: the provider, the meter or phone number, the amount, and the token or receipt AbaPay returns | To pay the bill and give the token to the group that paid for it |
| For a swap or an x402 payment: the paying wallet and the transaction | To return change or a refund to the right person |
| For a webhook: the URL, the events, a secret, and the last deliveries with your server's answer | To send the events and show whether they arrive. The drive page shows only the URL's host |
| For a share that pays itself: the Altana wallet, the monthly cap and one session key, encrypted | To pay the share each month. The key is wiped when the order stops |

Leaving a group removes you from that group's list. Payment records stay, because they mirror the chain.

## Who else sees what

| Service | What it receives | When |
|---|---|---|
| Telegram | Your messages to the bot and its replies | Whenever you use the bot |
| AbaPay (and VTpass behind it) | The meter or phone number and the amount | When a bill drive pays |
| Bitrefill | The phone number and the amount | Only if AbaPay cannot deliver a phone top-up and the backup is switched on (it is off today) |
| Relay | Only Earmark's own wallet and the amount it bridges | Only with the Bitrefill backup |
| Textile FX | Only Earmark's own wallet; it trades as the taker | When a share is swapped |
| Ripio | Your wallet address and amount, in the link you choose to open | Only if you tap a Ripio link. Ripio runs its own identity checks |
| Self | Nothing from Earmark. The document is read on your phone | Only if you verify |
| Agent Vault | The https address you pass to `/signin`, and the buy route and price when its wallet pays one | When you ask Earmark to sign in, and when it buys its model or a backup node. The password and the wallet's key stay in Agent Vault |
| Altana | A signed pull of USD₮ or USDC from a session you granted | When that session funds a thrift round, or pays your share each month |
| Your webhook server | The drive's public details and each payment, signed | Only for webhooks the drive's opener or an agent added |
| buy (usebuy.ai) and Cencori, an AI gateway | The sentence you typed | Only when you describe a new drive in a sentence |
| Render, Turso, Chainstack | Hosting, the database, chain reads | Always, as infrastructure |

## Terms

When Earmark holds money, what it costs, and where to get help are in the [terms of use](./terms.md).

## Questions or a removal request

Open an issue at [github.com/AustinChris1/Earmark](https://github.com/AustinChris1/Earmark/issues). Say which chat or wallet it is about, never a private key.
