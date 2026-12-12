import { LIMITS } from "./agentApi.js";

/** What another agent needs to use Earmark, as OpenAPI. Served at /api/openapi.json. */
export function openapi(base: string) {
  const selfHeaders = [
    { name: "x-self-agent-signature", in: "header", required: true, schema: { type: "string" } },
    { name: "x-self-agent-timestamp", in: "header", required: true, schema: { type: "string" } },
  ];
  const err = { description: "Refused, with a reason in `error`", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } };
  return {
    openapi: "3.1.0",
    info: {
      title: "Earmark",
      version: "1.0.0",
      description:
        "Group payments on Celo where the money can only go to one destination, locked when the collection opens. " +
        "Read any drive and pay into it over x402 with no account. A registered Self agent can open drives, and bill drives that Earmark pays through AbaPay, without holding gas. " +
        `Opening is limited to ${LIMITS.perAgentPerDay} drives per agent per day.`,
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
    },
    components: { schemas: { Error: { type: "object", properties: { error: { type: "string" } } } } },
  };
}

export function llmsTxt(base: string) {
  return `# Earmark

> Group payments on Celo where the money can only go to one destination, locked on chain when the collection opens. No owner, no withdraw.

Agents can read any drive and pay into it over x402 with no account. A registered Self agent can open drives without holding gas.

- OpenAPI: ${base}/api/openapi.json
- MCP server: \`npx -y earmark-chat-mcp\` (npm: https://www.npmjs.com/package/earmark-chat-mcp, source: https://github.com/AustinChris1/Earmark/tree/main/mcp; tools: get_drive, bill_options, quote_bill, open_drive, open_bill_drive, pay_drive)
- Read a drive: GET ${base}/api/drive/<code>
- Pay a drive: GET ${base}/x402/drive/<code>?amt=<amount>&name=<name> (x402 exact scheme on Celo, eip155:42220)
- Open a drive (Self agents): POST ${base}/api/agent/drives {coin, destination, amount, label, chain?} (chain defaults to celo; live chains and their coins: GET ${base}/api/config)
- Open a bill drive (Self agents): POST ${base}/api/agent/bill-drives {coin, provider, number, naira} or {coin, country, operator, plan, number}
- Chains: a drive lives on one chain, named in its API response. Bills, swaps from other coins and x402 payment are on Celo; a drive on another chain is paid from a wallet on its page.
- Limits: ${LIMITS.perAgentPerDay} drives per agent per day
- Contracts: Earmark.sol on Celo mainnet (0x93316de31b4f891c56cf3b65a3f96aa6b04192ae), Base, Arbitrum and Polygon (0x543c254d866325d731bd16f9e74720e70db1402e), all verified on Sourcify
`;
}
