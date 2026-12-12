#!/usr/bin/env node
/**
 * Earmark MCP server. Gives any MCP client (Claude, Cursor, an agent framework) Earmark's tools:
 * read a drive, look up bills, quote one, open a drive or a bill drive, and pay a drive over x402.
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

const server = new McpServer({ name: "earmark", version: "0.1.0" });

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
      "Open a drive whose money can only go to one wallet, locked on chain now and never changeable. Earmark pays the gas. Needs SELF_AGENT_KEY (a registered Self agent); limited to a few drives per agent per day. Returns the drive's page and pay link to share. On Celo by default; Base takes USDC, Arbitrum and Polygon take USDC and USDT, and their drives are paid from a wallet on the drive page rather than over x402.",
    inputSchema: {
      chain: z.string().optional().describe("Which chain: celo (default), base, arbitrum or polygon"),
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

await server.connect(new StdioServerTransport());
