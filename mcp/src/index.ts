#!/usr/bin/env node
/**
 * Earmark MCP server. Gives any MCP client (Claude, Cursor, an agent framework) Earmark's tools:
 * read a drive, look up bills, quote one, open a drive or a bill drive, buy airtime or a gift card
 * through Bitrefill from any chain, pay a drive over x402, and get webhooks when a drive is paid,
 * fills or closes.
 *
 * Reading and quoting need nothing. Opening needs SELF_AGENT_KEY, a registered Self agent's key:
 * Earmark checks the Self Agent ID on Celo and pays the gas. Paying needs X402_PAYER_KEY, a Celo
 * wallet holding the drive's coin; if SELF_AGENT_KEY is set too, the payment is recorded as that
 * agent's, and then both keys must be the same wallet.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Earmark } from "./earmark.js";

const earmark = new Earmark({
  base: process.env.EARMARK_URL ?? "https://earmark.chat",
  selfKey: process.env.SELF_AGENT_KEY,
  payerKey: process.env.X402_PAYER_KEY,
});

const server = new McpServer({ name: "earmark", version: "0.4.0" });

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const reply = async (work: () => Promise<unknown>): Promise<Result> => {
  try {
    const out = await work();
    return { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out, null, 2) }] };
  } catch (e) {
    return { content: [{ type: "text", text: (e as Error).message }], isError: true };
  }
};

server.registerTool(
  "get_drive",
  {
    title: "Read a drive",
    description:
      "Read an Earmark drive by its code (like 5SgW6W, from an earmark.chat/d/<code> link): its coin, the destination locked on chain, target, amount raised, payments, and any bill or monthly repeat behind it.",
    inputSchema: { code: z.string().min(1).describe("The drive's code or number") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  ({ code }) => reply(() => earmark.drive(code)),
);

server.registerTool(
  "bill_options",
  {
    title: "List bills Earmark can pay",
    description:
      "List the bills a bill drive can pay through AbaPay. With no arguments: Nigerian electricity and airtime providers, and the countries for phone top-ups abroad. With country: that country's networks. With operator: that network's plans.",
    inputSchema: {
      country: z.string().optional().describe("Two-letter country code for top-ups abroad, like GH"),
      operator: z.string().optional().describe("Network id from the country's list"),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  ({ country, operator }) => reply(() => earmark.billOptions(country, operator)),
);

const billFields = {
  coin: z.enum(["USAT", "USDT"]).describe("The coin the drive collects"),
  number: z.string().describe("Meter number, phone number or account the bill is for"),
  provider: z.string().optional().describe("Nigerian provider id from bill_options"),
  naira: z.number().positive().optional().describe("Bill amount in naira, for a Nigerian bill"),
  country: z.string().optional().describe("Country code, for a top-up abroad"),
  operator: z.string().optional().describe("Network id, for a top-up abroad"),
  plan: z.string().optional().describe("Plan id, for a top-up abroad"),
};

server.registerTool(
  "quote_bill",
  {
    title: "Quote a bill",
    description:
      "AbaPay's live price for a bill and the drive target it would need. Nothing is paid or opened. Give provider + naira for a Nigerian bill, or country + operator + plan for a top-up abroad.",
    inputSchema: billFields,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  (args) => reply(() => earmark.quoteBill(args)),
);

server.registerTool(
  "open_drive",
  {
    title: "Open a drive",
    description:
      "Open a drive whose money can only go to one wallet, locked on chain now and never changeable. Earmark pays the gas. Needs SELF_AGENT_KEY (a registered Self agent); limited to a few drives per agent per day. Returns the drive's page and pay link to share. On Celo by default; Base and Optimism take USDC, Arbitrum and Polygon take USDC and USDT, and their drives are paid from a wallet on the drive page rather than over x402.",
    inputSchema: {
      chain: z.string().optional().describe("Which chain: celo (default), base, arbitrum, polygon or optimism"),
      coin: z.string().describe("Coin symbol, like USDT, USDC or USAT"),
      destination: z.string().regex(/^0x[0-9a-fA-F]{40}$/).describe("The wallet every payment goes to"),
      amount: z.string().describe("Target, in the coin, like 25"),
      label: z.string().min(3).max(80).describe("What the money is for, shown to payers"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  (args) => reply(() => earmark.openDrive(args)),
);

server.registerTool(
  "open_bill_drive",
  {
    title: "Open a bill drive",
    description:
      "Open a drive for a bill: when it is full, Earmark pays the bill through AbaPay and refunds anything unused. Needs SELF_AGENT_KEY. Quote it first with quote_bill.",
    inputSchema: billFields,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  (args) => reply(() => earmark.openBillDrive(args)),
);

const shopFields = {
  product: z.string().describe("A product id from shop_catalogue, like mtn-nigeria or bolt-nigeria"),
  value: z.number().positive().describe("Face value in the product's own currency, like 500 for ₦500"),
  phone: z.string().optional().describe("The phone to top up, for airtime or data. International form, like +2348031234567"),
  chain: z.string().optional().describe("Where the drive collects USDC: celo (default), base, arbitrum, polygon or optimism"),
};

server.registerTool(
  "shop_catalogue",
  {
    title: "List what Earmark can buy",
    description:
      "What a country sells through Bitrefill: phone top-ups and data (kind topup) and gift cards for shops (kind gift), with the amounts each takes. Use search to narrow a long list, like 'uber' or 'food'.",
    inputSchema: {
      country: z.string().length(2).describe("Two-letter country code, like NG or US"),
      kind: z.enum(["topup", "gift"]).optional(),
      search: z.string().optional(),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  ({ country, kind, search }) => reply(() => earmark.shopCatalogue(country, kind, search)),
);

server.registerTool(
  "quote_purchase",
  {
    title: "Quote a purchase",
    description:
      "Price a top-up or gift card and say what a drive on the chosen chain would collect, in USDC. Nothing is bought or opened. Also says whether buying is available right now.",
    inputSchema: shopFields,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  (args) => reply(() => earmark.quotePurchase(args)),
);

server.registerTool(
  "open_shop_drive",
  {
    title: "Open a drive that buys something",
    description:
      "Open a drive on any live chain that buys a phone top-up or a gift card through Bitrefill once it is full. Unused money goes back to whoever paid; if it cannot be bought, everyone is refunded. Needs SELF_AGENT_KEY. Quote it first with quote_purchase.",
    inputSchema: shopFields,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  (args) => reply(() => earmark.openShopDrive(args)),
);

server.registerTool(
  "get_gift_code",
  {
    title: "Get a gift card's code",
    description: "The code of a gift card bought by a drive this agent opened, once it is bought. Needs SELF_AGENT_KEY. Treat the code as secret.",
    inputSchema: { code: z.string().min(1).describe("The drive's code or number") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  ({ code }) => reply(() => earmark.giftCode(code)),
);

server.registerTool(
  "pay_drive",
  {
    title: "Pay into a drive",
    description:
      "Pay an amount into a drive over x402 on Celo. Spends real money from X402_PAYER_KEY's wallet, in the drive's coin; no gas needed. The money goes to the drive's locked destination. Read the drive first and confirm the amount with the user.",
    inputSchema: {
      code: z.string().min(1).describe("The drive's code"),
      amount: z.string().regex(/^\d+(\.\d+)?$/).describe("Amount in the drive's coin, like 2.50"),
      name: z.string().max(40).optional().describe("How the payer is shown to the group"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  ({ code, amount, name }) => reply(() => earmark.pay(code, amount, name)),
);

server.registerTool(
  "add_webhook",
  {
    title: "Get told when a drive is paid",
    description:
      "Have Earmark POST to a URL when a drive is paid (drive.payment), reaches its target (drive.filled) or closes (drive.closed). Leave drive out to hear about every drive this agent opens. Needs SELF_AGENT_KEY. Returns a secret once: each POST carries Earmark-Signature: t=<unix>,v1=<hex HMAC-SHA256 of \"<t>.<body>\">, so keep the secret to check it.",
    inputSchema: {
      url: z.string().url().describe("https URL on the public internet"),
      drive: z.string().optional().describe("A drive code; leave out for every drive this agent opens"),
      events: z.array(z.enum(["drive.payment", "drive.filled", "drive.closed"])).optional().describe("Default: all three"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  (args) => reply(() => earmark.addWebhook(args)),
);

server.registerTool(
  "list_webhooks",
  {
    title: "List webhooks",
    description: "This agent's webhooks, whether each is healthy, and its last 10 deliveries with the receiver's answer. Needs SELF_AGENT_KEY.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  () => reply(() => earmark.listWebhooks()),
);

server.registerTool(
  "test_webhook",
  {
    title: "Send a test event",
    description: "Send a signed test event to a webhook now. For a webhook on every drive, name a drive to use as the sample. Needs SELF_AGENT_KEY.",
    inputSchema: { id: z.string().describe("The webhook id, like hk_…"), drive: z.string().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  ({ id, drive }) => reply(() => earmark.testWebhook(id, drive)),
);

server.registerTool(
  "remove_webhook",
  {
    title: "Remove a webhook",
    description: "Stop sending events to a webhook. Needs SELF_AGENT_KEY.",
    inputSchema: { id: z.string().describe("The webhook id, like hk_…") },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  },
  ({ id }) => reply(() => earmark.removeWebhook(id)),
);

await server.connect(new StdioServerTransport());
