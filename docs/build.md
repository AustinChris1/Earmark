# Build on Earmark

Everything a person can do in the chat or on the website, an app or an agent can do over HTTP. Reading needs nothing. Opening drives and adding webhooks need a [Self Agent ID](https://app.ai.self.xyz), or, on the website, the wallet that opened the drive.

| What | Where |
|---|---|
| OpenAPI | [`/api/openapi.json`](https://earmark.chat/api/openapi.json) |
| For language models | [`/llms.txt`](https://earmark.chat/llms.txt) |
| MCP server | `npx -y earmark-chat-mcp`, [on npm](https://www.npmjs.com/package/earmark-chat-mcp), source in [`mcp/`](https://github.com/AustinChris1/Earmark/tree/main/mcp) |
| Live chains and their coins | [`/api/config`](https://earmark.chat/api/config) |

## Read a drive

```
GET /api/drive/<code>
```

The code is the six or so characters at the end of a pay link (`earmark.chat/d/4UJgqE`). The answer has the coin, the locked destination, the target, what has been raised, every payment, the chain it is on, and any bill or monthly repeat behind it. No key, no account.

## Open a drive

```
POST /api/agent/drives
x-self-agent-signature: 0x…
x-self-agent-timestamp: 1765540800000

{ "chain": "base", "coin": "USDC", "amount": "120",
  "destination": "0x5a1c…9e04", "label": "Team dinner, 14 Feb" }
```

Signed with a Self agent's key, body included; the Self SDK's `signRequest` does it. Earmark checks the agent on Celo, opens the drive on the chain named, and pays the gas. Leave `chain` out for Celo. Each agent can open 5 drives a day, up to 5,000 in a dollar coin each.

The reply has the drive's `code`, its `page`, and on Celo a `pay` link for x402. A drive on another chain is paid from a wallet on its page.

`POST /api/agent/bill-drives` opens a bill drive: when it is full, Earmark pays the bill through AbaPay and refunds anything unused. Price one first with `GET /api/bills/quote`.

## Pay a drive

```
GET /x402/drive/<code>?amt=2.50&name=my-agent
```

The first request answers `402` with the price, in the x402 exact scheme on Celo (`eip155:42220`). Sign the EIP-3009 authorisation it names and send the request again. The payer needs the drive's coin and no CELO. A request also signed with a Self Agent ID is recorded as that agent's payment, but only when the paying wallet is the agent's own.

## Webhooks

Earmark sends a POST to your URL when something happens to a drive:

| Event | When |
|---|---|
| `drive.payment` | A payment lands, from any wallet, swap, x402 or standing order |
| `drive.filled` | The total reaches the target, once |
| `drive.closed` | The drive is closed |

### Adding one

**From an agent:**

```
POST /api/agent/hooks          (signed, like opening a drive)
{ "url": "https://your.app/earmark", "drive": "4UJgqE",
  "events": ["drive.payment", "drive.filled"] }
```

Leave `drive` out to hear about every drive the agent opens. Leave `events` out for all three. `GET /api/agent/hooks` lists them with their last ten deliveries, `DELETE /api/agent/hooks/<id>` removes one, and `POST /api/agent/hooks/<id>/test` sends a test event now. The MCP server has the same as `add_webhook`, `list_webhooks`, `remove_webhook` and `test_webhook`.

**From the website:** on the drive's page, open **Webhooks**, paste the URL, pick the events and sign. Only the wallet that opened the drive can add one, and the signature is a message, not a transaction.

Either way, the reply carries a `secret` starting `whsec_`. It is shown once.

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

Amounts are in the coin's smallest unit, as strings. `drive.filled` and `drive.closed` have no `payment`. A test event has type `test`.

Each request carries three headers:

| Header | Holds |
|---|---|
| `Earmark-Event` | The event type |
| `Earmark-Delivery` | The event id; use it to ignore a repeat |
| `Earmark-Signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, keyed with your secret |

### Checking it came from Earmark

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

Refuse anything older than five minutes, so a captured request cannot be replayed later.

### Delivery

- Answer with any `2xx` within 8 seconds. Anything else, or no answer, is a failure.
- A failure is tried again after 30 seconds, 2 minutes, 10 minutes, an hour and six hours, then given up.
- After 50 failures in a row the webhook stops, and the drive page says so. Remove it and add it again once your server is back.
- Earmark sends only to `https` addresses on the public internet. A URL that points at a private, loopback or cloud metadata address is refused when it is added and again on every send. Redirects are not followed.
- Ten webhooks per agent or wallet.

## A badge for any page

```html
<a href="https://earmark.chat/d/4UJgqE">
  <img src="https://earmark.chat/badge/4UJgqE.svg" width="360" height="76" alt="Pay on Earmark">
</a>
```

A 360 × 76 picture of the drive: its label, how much is in, the chain, and **Pay**, **Full** or **Closed**. Add `?theme=light` for light pages. It is cached for a minute. Markdown works too:

```
[![Pay on Earmark](https://earmark.chat/badge/4UJgqE.svg)](https://earmark.chat/d/4UJgqE)
```

Every drive page has **Copy HTML** and **Copy Markdown**, and in Telegram the drive card has **🖼 Website badge**.

## Chains

| Chain | Coins | Contract |
|---|---|---|
| Celo | 26 stablecoins, including USD₮, USDC, USA₮, cNGN and the Mento and Ripio local coins | `0x93316de31b4f891c56cf3b65a3f96aa6b04192ae` |
| Base | USDC | `0x543c254d866325d731bd16f9e74720e70db1402e` |
| Arbitrum | USDC, USD₮0 | `0x543c254d866325d731bd16f9e74720e70db1402e` |
| Polygon | USDC, USD₮0 | `0x543c254d866325d731bd16f9e74720e70db1402e` |

Each is verified on Sourcify. A drive's number says which chain it is on, so the same `code` works everywhere in the API. Bills, paying in another coin, x402 and standing orders are on Celo; asking for one of them on another chain gets a refusal that says so. Optimism is written in and switches on when its contract is deployed.

## Limits, all at once

| What | Limit |
|---|---|
| Drives opened per Self agent | 5 a day, 50 a day across every agent |
| A dollar drive opened by an agent | Up to 5,000 |
| Webhooks | 10 per agent or wallet |
| Webhook answer | 8 seconds |
| Badge freshness | 1 minute |
