# Privacy

**In short:** Earmark keeps only what it needs to run a drive, never sells or tracks anything, and anything written to a blockchain is public forever. Last updated 12 December 2026.

## The short version

- Earmark keeps what it needs to run your group's drives, and nothing about you that it doesn't use.
- **Anything on a blockchain is public and permanent**, on every network Earmark uses. That includes drive labels, amounts, wallet addresses, and the note attached to a payment from a pay link.
- No ads, no analytics, no cookies. The website remembers two things in your browser: light or dark mode, and the wallet you used on a standing-order page.

## What's public on the chain

When a drive opens, its **label, coin, target and destination** are written to the blockchain. When you pay, your **wallet address and the amount** are too. A payment from a pay link also carries a short note, `tg:<your Telegram number>:<your name>`, so the bot can match it to you in the chat.

Nobody, including Earmark, can delete any of this. Don't put a secret in a drive's label.

## What Earmark keeps

Stored in Earmark's database (Turso), to run the bot:

| What | Why |
|---|---|
| Your Telegram user number and display name, for groups the bot is in | To split a drive evenly, mention you in a nudge, and match your payments |
| Which chat a drive belongs to, the shares and any instalment plan | To keep the tally and send reminders |
| Your wallet address, if you link it with `/verify` | To check your Self badge |
| For a bill drive: the provider, the meter or phone number, the amount, and the token or receipt | To pay the bill and give the token to the group that paid for it |
| For a purchase drive: the product, the amount, the phone number for a top-up, and a gift card's code | To buy it, and to show the code again to whoever opened the drive. The code is never posted to the group or shown on the drive page |
| For a swap or an agent payment: the paying wallet and the transaction | To send change or a refund to the right person |
| For a webhook: the URL, the events, a secret, and recent deliveries with your server's answer | To send events and show whether they arrive. The drive page shows only the URL's host |
| For a share that pays itself: the Altana wallet, the monthly cap and one session key, encrypted | To pay the share each month. The key is wiped when the order stops |

Leaving a group removes you from that group's list. Payment records stay, because they mirror the chain.

## Who else sees what

| Service | What it gets | When |
|---|---|---|
| Telegram | Your messages to the bot and its replies | Whenever you use the bot |
| AbaPay (and VTpass behind it) | The meter or phone number and the amount | When a bill drive pays |
| Bitrefill | The product, the amount, and for a top-up the phone number | When a drive buys airtime, data or a gift card, and when AbaPay can't deliver a phone top-up and the backup steps in |
| Relay | Only Earmark's own wallet and the amount it bridges | When a Bitrefill purchase is paid from Celo or Optimism, and for the backup |
| Textile FX | Only Earmark's own wallet; it trades as the taker | When a share is swapped |
| Ripio | Your wallet address and amount, in a link you choose to open | Only if you tap a Ripio link. Ripio runs its own identity checks |
| Self | Nothing from Earmark. Your document is read on your own phone | Only if you verify |
| Altana | A signed pull of your share from the wallet you set up | When your share pays itself each month |
| Your webhook server | The drive's public details and each payment, signed | Only for webhooks the drive's opener or an agent added |
| buy (usebuy.ai) and Cencori, an AI gateway | The sentence you typed | Only when you describe a new drive in a sentence |
| Agent Vault | The address passed to `/signin` | Only when the owner uses `/signin` |
| Render, Turso, Chainstack | Hosting, the database, chain reads | Always, as infrastructure |

## Terms

When Earmark holds money, what it costs, and where to get help are in the [terms of use](./terms.md).

## Questions or a removal request

Open an issue at [github.com/AustinChris1/Earmark](https://github.com/AustinChris1/Earmark/issues). Say which chat or wallet it's about. **Never send a private key.**
