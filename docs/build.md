# Build on Earmark

**In short:** anything a person can do in the chat or on the website, your app or AI agent can do over HTTP. Reading is free and open. Opening drives and adding webhooks need a [Self Agent ID](https://app.ai.self.xyz), or, on the website, the wallet that opened the drive.

| What | Where |
|---|---|
| OpenAPI description | [`/api/openapi.json`](https://earmark.chat/api/openapi.json) |
| For language models | [`/llms.txt`](https://earmark.chat/llms.txt) |
| MCP server (Claude, Cursor and friends) | `npx -y earmark-chat-mcp`, [on npm](https://www.npmjs.com/package/earmark-chat-mcp), source in [`mcp/`](https://github.com/AustinChris1/Earmark/tree/main/mcp) |
| Live networks and their coins | [`/api/config`](https://earmark.chat/api/config) |

## Read a drive

```
GET /api/drive/<code>
```

The code is the six or so characters at the end of a pay link (`earmark.chat/d/4UJgqE`). You get back the coin, the locked destination, the target, what's been raised, every payment, the network it's on, and any bill or monthly repeat behind it. No key, no account.

## Open a drive

```
POST /api/agent/drives
x-self-agent-signature: 0x…
x-self-agent-timestamp: 1765540800000

{ "chain": "base", "coin": "USDC", "amount": "120",
  "destination": "0x5a1c…9e04", "label": "Team dinner, 14 Feb" }
```

Sign the request with your Self agent's key, body included; the Self SDK's `signRequest` does it for you. Earmark checks the agent on Celo, opens the drive on the network you named, and pays the gas. Leave `chain` out for Celo. Each agent can open 5 drives a day, up to 5,000 in a dollar coin each.

The reply has the drive's `code`, its `page`, and on Celo a `pay` link for x402. A drive on another network is paid from a wallet on its page.

`POST /api/agent/bill-drives` opens a bill drive: when it's full, Earmark pays the bill and refunds anything unused. Price one first with `GET /api/bills/quote`.

## Buy something, on any network

A drive can buy a phone top-up, a data bundle or a gift card through Bitrefill once it's full, on any of the five networks.

```
GET  /api/shop/catalogue?country=NG
GET  /api/shop/quote?product=mtn-nigeria&value=500&phone=+2348031234567&chain=base
POST /api/agent/shop-drives          (signed, like opening a drive)

{ "product": "mtn-nigeria", "value": 500, "phone": "+2348031234567", "chain": "base" }
```

The catalogue lists each product's `id`, `kind` (`topup` or `gift`), currency, and the amounts it takes. The quote says what the drive collects in USDC, where Bitrefill is paid (`paidOn`), and `unavailable` if buying is off right now. The drive collects Bitrefill's price plus 5% and a few cents, and returns what isn't used on the same network.

A gift card's code is only for the agent that opened the drive: a signed `GET /api/agent/shop-drives/<code>/code` returns `{ "code": "…" }` once it's bought. Treat it as a secret. The drive's public data shows what it buys and how it went, never the code, and only a masked phone number.

## Pay a drive

```
GET /x402/drive/<code>?amt=2.50&name=my-agent
```

The first request answers `402 Payment Required` with the price, in the x402 exact scheme on Celo (`eip155:42220`). Sign the EIP-3009 authorisation it names and send the request again. The payer needs only the drive's coin, no CELO for gas. If the request is also signed with a Self Agent ID, it's recorded as that agent's payment, but only when the paying wallet is the agent's own.

## Webhooks

Earmark sends a POST to your URL when something happens to a drive:

| Event | When |
|---|---|
| `drive.payment` | A payment lands, from a wallet, a swap, x402 or a share that pays itself |
| `drive.filled` | The total reaches the target (sent once) |
| `drive.closed` | The drive is closed |

### Adding one

**From an agent:**

```
POST /api/agent/hooks          (signed, like opening a drive)
{ "url": "https://your.app/earmark", "drive": "4UJgqE",
  "events": ["drive.payment", "drive.filled"] }
```

Leave `drive` out to hear about every drive your agent opens. Leave `events` out for all three. `GET /api/agent/hooks` lists them with their last ten deliveries, `DELETE /api/agent/hooks/<id>` removes one, and `POST /api/agent/hooks/<id>/test` sends a test event right now. The MCP server has the same as `add_webhook`, `list_webhooks`, `remove_webhook` and `test_webhook`.

**From the website:** on the drive's page, open **Webhooks**, paste the URL, pick the events and sign. Only the wallet that opened the drive can add one, and you sign a message, not a transaction.

Either way, the reply includes a `secret` starting with `whsec_`. **It's shown once**, so keep it somewhere safe.

### What arrives

```json
{
  "id": "ev_Q2xk9TfA",
  "type": "drive.payment",
  "created": "2026-12-12T10:04:11.000Z",
  "drive": {
    "id": 16, "code": "4UJgqE", "chain": "celo",
    "label": "Mum's rent", "coin": "wARS", "decimals": 18,
    "token": "0x…", "destination": "0xc4f8…4787",
    "target": "2000000000000000000000",
    "raised": "1800000000000000000000",
    "closed": false,
    "page": "https://earmark.chat/d/4UJgqE"
  },
  "payment": { "tx": "0x…", "payer": "0x…", "name": "Ada", "amount": "200000000000000000000" }
}
```

Amounts are strings in the coin's smallest unit (divide by 10 to the power of `decimals`). `drive.filled` and `drive.closed` have no `payment`. A test event has type `test`.

Every request carries three headers:

| Header | Holds |
|---|---|
| `Earmark-Event` | The event type |
| `Earmark-Delivery` | The event id. Use it to ignore a repeat |
| `Earmark-Signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, keyed with your secret |

### Checking it really came from Earmark

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// Read the body raw: express.raw({ type: "application/json" })
export function fromEarmark(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return v1?.length === want.length && timingSafeEqual(Buffer.from(v1), Buffer.from(want));
}
```

Refuse anything older than five minutes, so a copied request can't be replayed later.

### How delivery works

- Answer with any `2xx` within 8 seconds. Anything else, or silence, counts as a failure.
- A failure is retried after 30 seconds, 2 minutes, 10 minutes, an hour and six hours, then dropped.
- After 50 failures in a row the webhook switches off, and the drive page says so. Remove it and add it again once your server is back.
- Earmark only sends to `https` addresses on the public internet. A URL pointing at a private, local or cloud-metadata address is refused when you add it, and the address is checked again at the moment of every send. Redirects aren't followed.
- Up to ten webhooks per agent or wallet.

## A badge for any page

```html
<a href="https://earmark.chat/d/4UJgqE">
  <img src="https://earmark.chat/badge/4UJgqE.svg" width="360" height="76" alt="Pay on Earmark">
</a>
```

A 360 × 76 picture of the drive: its name, how much is in, the network, and **Pay**, **Full** or **Closed**. Add `?theme=light` for light pages. It refreshes every minute. Markdown works too:

```
[![Pay on Earmark](https://earmark.chat/badge/4UJgqE.svg)](https://earmark.chat/d/4UJgqE)
```

Every drive page has **Copy HTML** and **Copy Markdown**, and in Telegram the drive card has **🖼 Website badge**.

## Networks

| Network | Coins | Contract |
|---|---|---|
| Celo | 26 stablecoins, including USD₮, USDC, USA₮, cNGN and the Mento and Ripio local coins | `0x93316de31b4f891c56cf3b65a3f96aa6b04192ae` |
| Base | USDC | `0x543c254d866325d731bd16f9e74720e70db1402e` |
| Arbitrum | USDC, USD₮0 | `0x543c254d866325d731bd16f9e74720e70db1402e` |
| Polygon | USDC, USD₮0 | `0x543c254d866325d731bd16f9e74720e70db1402e` |
| Optimism | USDC | `0x543c254d866325d731bd16f9e74720e70db1402e` |

Each is verified on Sourcify. A drive's number says which network it's on, so the same `code` works everywhere in the API. Buying through Bitrefill works on all five. AbaPay bills, paying in another coin, x402 and shares that pay themselves are Celo-only; asking for one elsewhere gets a refusal that says so.

## Limits, all in one place

| What | Limit |
|---|---|
| Drives opened per Self agent | 5 a day, 50 a day across all agents |
| A dollar drive opened by an agent | Up to 5,000 |
| One purchase through Bitrefill | Up to $500 |
| Webhooks | 10 per agent or wallet |
| Webhook answer time | 8 seconds |
| Badge freshness | 1 minute |
| Requests per address | 240 reads and 30 writes a minute |
