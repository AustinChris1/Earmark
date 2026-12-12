import { LIMITS } from "./agentApi.js";
import { liveChains } from "./chains.js";

/** What another agent needs to use Earmark, as OpenAPI. Served at /api/openapi.json. */
export function openapi(base: string) {
  const selfHeaders = [
    { name: "x-self-agent-signature", in: "header", required: true, schema: { type: "string" } },
    { name: "x-self-agent-timestamp", in: "header", required: true, schema: { type: "string" } },
  ];
  const code = { name: "code", in: "path", required: true, schema: { type: "string" }, example: "5SgW6W" };
  const err = { description: "Refused, with a reason in `error`", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
  return {
    openapi: "3.1.0",
    info: {
      title: "Earmark",
      version: "1.1.0",
      description:
        `Group payments where the money can only go to one destination, locked when the collection opens. Live on ${liveChains().map((c) => c.name).join(", ")}. ` +
        "Read any drive and pay into it over x402 with no account. A registered Self agent can open drives, and bill drives that Earmark pays through AbaPay, without holding gas. " +
        `Opening is limited to ${LIMITS.perAgentPerDay} drives per agent per day. Webhooks tell you when a drive is paid, fills or closes.`,
    },
    servers: [{ url: base }],
    paths: {
      "/api/drive/{code}": {
        get: {
          summary: "Read a drive: coin, locked destination, target, raised, payments, and any bill or monthly repeat",
          parameters: [{ name: "code", in: "path", required: true, schema: { type: "string" }, example: "5SgW6W" }],
          responses: { "200": { description: "The drive" }, "404": err },
        },
      },
      "/x402/drive/{code}": {
        get: {
          summary: "Pay into a drive over x402 (exact scheme, EIP-3009, Celo). The first call answers 402 with the price; pay and retry",
          description:
            "Sign the request with a Self Agent ID to have the payment recorded as that agent's; the paying wallet must then be the agent's own. Unsigned payments are accepted too.",
          parameters: [
            { name: "code", in: "path", required: true, schema: { type: "string" } },
            { name: "amt", in: "query", required: true, schema: { type: "string" }, description: "Amount in the drive's coin, like 2.50" },
            { name: "name", in: "query", required: false, schema: { type: "string" }, description: "How the payer is shown to the group" },
          ],
          responses: { "200": { description: "Paid; Earmark forwards it into the drive" }, "402": { description: "Payment required" }, "401": err },
        },
      },
      "/api/bills/providers": { get: { summary: "Nigerian bill providers: electricity and airtime", responses: { "200": { description: "Providers" } } } },
      "/api/bills/intl": {
        get: {
          summary: "Phone top-ups abroad: no query lists countries, ?country= lists networks, ?operator= lists plans",
          parameters: [
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "operator", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Countries, networks or plans" } },
        },
      },
      "/api/bills/quote": {
        get: {
          summary: "AbaPay's live price for a bill and the drive target. Nothing is paid",
          parameters: [
            { name: "coin", in: "query", required: true, schema: { type: "string", enum: ["USAT", "USDT"] } },
            { name: "number", in: "query", required: true, schema: { type: "string" } },
            { name: "provider", in: "query", schema: { type: "string" } },
            { name: "naira", in: "query", schema: { type: "number" } },
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "operator", in: "query", schema: { type: "string" } },
            { name: "plan", in: "query", schema: { type: "string" } },
          ],
          responses: { "200": { description: "Price and target" }, "400": err },
        },
      },
      "/api/agent/drives": {
        post: {
          summary: "Open a drive locked to a wallet. Earmark pays the gas. Self agents only",
          parameters: selfHeaders,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["coin", "destination", "amount", "label"],
                  properties: {
                    chain: {
                      type: "string",
                      example: "celo",
                      description: "Which live chain to open on. Leave out for Celo. GET /api/config lists the live chains and their coins.",
                    },
                    coin: { type: "string", example: "USDT" },
                    destination: { type: "string", example: "0x…" },
                    amount: { type: "string", example: "25" },
                    label: { type: "string", example: "Team dinner, 14 Feb" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Opened: id, code, chain, page, pay link (null off Celo), tx" }, "401": err, "429": err, "400": err },
        },
      },
      "/api/agent/bill-drives": {
        post: {
          summary: "Open a bill drive: when it is full, Earmark pays the bill through AbaPay and refunds anything unused. Self agents only",
          parameters: selfHeaders,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  oneOf: [
                    { type: "object", required: ["coin", "provider", "number", "naira"], properties: { coin: { type: "string" }, provider: { type: "string" }, number: { type: "string" }, naira: { type: "number" } } },
                    { type: "object", required: ["coin", "country", "operator", "plan", "number"], properties: { coin: { type: "string" }, country: { type: "string" }, operator: { type: "string" }, plan: { type: "string" }, number: { type: "string" } } },
                  ],
                },
              },
            },
          },
          responses: { "200": { description: "Opened" }, "401": err, "429": err, "400": err },
        },
      },
      "/api/shop/catalogue": {
        get: {
          summary: "What a country sells through Bitrefill: phone top-ups and data (kind topup) and gift cards (kind gift), with their amounts",
          parameters: [{ name: "country", in: "query", required: true, schema: { type: "string", example: "NG" }, description: "Two-letter country code" }],
          responses: { "200": { description: "{ country, items: [{ id, name, brand, kind, currency, range, packages }] }" }, "400": err },
        },
      },
      "/api/shop/quote": {
        get: {
          summary: "Price a purchase: what a drive on the chosen chain would collect, in USDC",
          parameters: [
            { name: "product", in: "query", required: true, schema: { type: "string", example: "mtn-nigeria" } },
            { name: "value", in: "query", required: true, schema: { type: "number", example: 500 }, description: "Face value, in the product's own currency" },
            { name: "phone", in: "query", schema: { type: "string" }, description: "Needed for a top-up. International form, or local for common countries" },
            { name: "chain", in: "query", schema: { type: "string", example: "base" }, description: "Any live chain. Defaults to celo" },
          ],
          responses: { "200": { description: "Target, label, where it is paid, and whether buying is available now" }, "400": err },
        },
      },
      "/api/agent/shop-drives": {
        post: {
          summary:
            "Open a drive that buys a phone top-up or a gift card through Bitrefill when it is full, on any live chain. Unused money goes back to whoever paid; if it cannot be bought, everyone is refunded. Self agents only",
          parameters: selfHeaders,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["product", "value"],
                  properties: {
                    product: { type: "string", example: "mtn-nigeria", description: "An id from /api/shop/catalogue" },
                    value: { type: "number", example: 500 },
                    phone: { type: "string", example: "+2348031234567", description: "For a top-up" },
                    chain: { type: "string", example: "base", description: "Leave out for Celo" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Opened: id, code, chain, page, buys, target in USDC" }, "401": err, "429": err, "400": err, "503": err },
        },
      },
      "/api/agent/shop-drives/{id}/code": {
        get: {
          summary: "The gift card code of a drive you opened, once it is bought. Self agents only",
          parameters: [...selfHeaders, { name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "{ code }" }, "400": err, "401": err },
        },
      },
      "/api/agent/hooks": {
        get: {
          summary: "Your webhooks and their last 10 deliveries. Self agents only",
          parameters: selfHeaders,
          responses: { "200": { description: "{ hooks: [...] }" }, "401": err },
        },
        post: {
          summary:
            "Get a signed POST when a drive is paid, fills or closes. Leave drive out to hear about every drive you open. The secret is returned once. Self agents only",
          parameters: selfHeaders,
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: { type: "string", example: "https://example.com/earmark", description: "https, on the public internet" },
                    drive: { type: "string", example: "5SgW6W", description: "A drive code. Leave out for every drive you open" },
                    events: { type: "array", items: { type: "string", enum: HOOK_EVENTS }, description: "Default: all three" },
                  },
                },
              },
            },
          },
          responses: { "201": { description: "{ id, drive, url, events, status, secret }" }, "400": err, "401": err, "409": err, "429": err },
        },
      },
      "/api/agent/hooks/{id}": {
        delete: { summary: "Remove a webhook. Self agents only", parameters: [...selfHeaders, { name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Removed" }, "404": err } },
      },
      "/api/agent/hooks/{id}/test": {
        post: {
          summary: "Send a test event now. For a hook on every drive, name a drive in the body. Self agents only",
          parameters: [...selfHeaders, { name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "Queued" }, "404": err },
        },
      },
      "/badge/{code}.svg": {
        get: {
          summary: "A 360×76 SVG of a drive's progress for any website or README. Link it to the drive's page",
          parameters: [code, { name: "theme", in: "query", schema: { type: "string", enum: ["dark", "light"] } }],
          responses: { "200": { description: "image/svg+xml" } },
        },
      },
    },
    components: { schemas: { Error: { type: "object", properties: { error: { type: "string" } } } } },
  };
}

const HOOK_EVENTS = ["drive.payment", "drive.filled", "drive.closed"];

export function llmsTxt(base: string) {
  return `# Earmark

> Group payments where the money can only go to one destination, locked on chain when the collection opens. No owner, no withdraw. Live on ${liveChains().map((c) => c.name).join(", ")}.

Agents can read any drive and pay into it over x402 with no account. A registered Self agent can open drives without holding gas.

- OpenAPI: ${base}/api/openapi.json
- MCP server: \`npx -y earmark-chat-mcp\` (npm: https://www.npmjs.com/package/earmark-chat-mcp, source: https://github.com/AustinChris1/Earmark/tree/main/mcp; tools: get_drive, bill_options, quote_bill, open_drive, open_bill_drive, shop_catalogue, quote_purchase, open_shop_drive, get_gift_code, pay_drive, add_webhook, list_webhooks, test_webhook, remove_webhook)
- Read a drive: GET ${base}/api/drive/<code>
- Pay a drive: GET ${base}/x402/drive/<code>?amt=<amount>&name=<name> (x402 exact scheme on Celo, eip155:42220)
- Open a drive (Self agents): POST ${base}/api/agent/drives {coin, destination, amount, label, chain?} (chain defaults to celo; live chains and their coins: GET ${base}/api/config)
- Open a bill drive (Self agents): POST ${base}/api/agent/bill-drives {coin, provider, number, naira} or {coin, country, operator, plan, number}
- Buy together (any chain): GET ${base}/api/shop/catalogue?country=NG lists phone top-ups, data and gift cards; GET ${base}/api/shop/quote?product=&value=&phone=&chain= prices one; Self agents open one with POST ${base}/api/agent/shop-drives {product, value, phone?, chain?}. When the drive is full Earmark buys it through Bitrefill (paid directly on Base, Arbitrum and Polygon; bridged to Base through Relay from Celo and Optimism). A gift card code is only for the opener: signed GET ${base}/api/agent/shop-drives/<id>/code
- Chains: a drive lives on one chain, named in its API response. AbaPay bills (Nigerian electricity, AbaPay airtime), swaps from other coins and x402 payment are on Celo; a drive on another chain is paid from a wallet on its page.
- Webhooks (Self agents): POST ${base}/api/agent/hooks {url, drive?, events?} gets a POST for drive.payment, drive.filled and drive.closed. Each request carries Earmark-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>" with your secret>. Retried for about 7 hours. The wallet that opened a drive can add one on the drive's page
- Badge: ${base}/badge/<code>.svg (add ?theme=light), linked to ${base}/d/<code>
- Limits: ${LIMITS.perAgentPerDay} drives per agent per day, 10 webhooks per owner
- Contracts, all verified on Sourcify: ${liveChains().map((c) => `${c.name} ${c.earmark}`).join("; ")}
`;
}
