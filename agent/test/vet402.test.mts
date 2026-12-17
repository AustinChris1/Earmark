import "./setup-env.mts";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

process.env.BUY_DAILY_USD = "1";
process.env.BUY_TOKEN = "USDC";
delete process.env.AGENT_VAULT_WALLET;
delete process.env.VET402_API_KEY;

const { buyFetch } = await import("../src/buy.js");
const { checkBeforePay } = await import("../src/vet402.js");
const { migrate } = await import("../src/db.js");
const chain = await import("../src/chain.js");
// The test wallet holds 1 USDC; nothing here reads the real chain.
(chain.publicClient as { readContract: unknown }).readContract = async () => 1_000_000n;

const USDC = "0xcebA9300f2b948710d2653dD7B07f33A8B32118C";
const PAY_TO = "0x20faAca5F980E29639A0FCC6dcA6988E18ed333B";
const TX = `0x${"ab".repeat(32)}`;
const RESOURCE_ID = "1888bce2f285".padEnd(64, "0");

// What vet402 answers for the decision: a recommendation, or DOWN for an outage.
let decision = "ALLOW";
// Every request to the vet402 stand-in, and every payment the buy stand-in received.
const vetCalls: { url: string; auth?: string }[] = [];
let signed = 0;

// One server plays both sides: buy's gateway and vet402's API under /api/v1. vet402 has a POST
// record for /chainstack/celo, and only a GET record for /cencori/v1/chat/completions.
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  const u = req.url ?? "";
  if (u.startsWith("/api/v1/")) {
    vetCalls.push({ url: u, auth: req.headers.authorization });
    if (u.startsWith("/api/v1/resolve")) {
      const q = new URL(u, "http://x").searchParams.get("q") ?? "";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          q.endsWith("/chainstack/celo")
            ? { resource: { resource_id: RESOURCE_ID } }
            : { endpoints: [{ canonical_url: q, method: "GET", resource_id: RESOURCE_ID }] },
        ),
      );
      return;
    }
    if (decision === "DOWN") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ recommendation: decision }));
    return;
  }
  if (!req.headers["x-payment"]) {
    res.writeHead(402, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        x402Version: 1,
        error: "payment_required",
        accepts: [
          {
            scheme: "exact",
            network: "celo",
            maxAmountRequired: "10000",
            resource: `http://test${u}`,
            description: "Paid call",
            mimeType: "application/json",
            payTo: PAY_TO,
            maxTimeoutSeconds: 60,
            asset: USDC,
            extra: { name: "USDC", version: "2" },
          },
        ],
      }),
    );
    return;
  }
  signed++;
  const receipt = Buffer.from(JSON.stringify({ success: true, transaction: TX, network: "celo" })).toString("base64");
  res.writeHead(200, { "content-type": "application/json", "x-payment-response": receipt });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x1" }));
});
let base = "";
let url = "";
before(async () => {
  await migrate();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  url = `${base}/chainstack/celo`;
  process.env.VET402_API = `${base}/api/v1`;
});
after(() => server.close());

const rpc = () => buyFetch("chainstack.celo", { method: "POST", body: "{}" }, url);

test("without VET402_API_KEY, vet402 is never asked and the call is paid as before", async () => {
  const before = signed;
  const r = await rpc();
  assert.equal(r.status, 200);
  assert.equal(signed, before + 1);
  assert.equal(vetCalls.length, 0);
});

test("vet402 BLOCK stops the call before anything is signed", async () => {
  process.env.VET402_API_KEY = "test-key";
  decision = "BLOCK";
  const before = signed;
  await assert.rejects(rpc(), /vet402 BLOCK/);
  assert.equal(signed, before, "nothing is signed");
  assert.ok(vetCalls.some((c) => c.url === `/api/v1/resolve?method=POST&q=${encodeURIComponent(url)}` && !c.auth));
});

test("vet402 ALLOW lets the call through, asked with the key, for this URL as a payer", async () => {
  process.env.VET402_API_KEY = "test-key";
  decision = "ALLOW";
  vetCalls.length = 0;
  const before = signed;
  const r = await rpc();
  assert.equal(r.status, 200);
  assert.equal(signed, before + 1);
  const asked = vetCalls.find((c) => c.url.startsWith(`/api/v1/resources/${RESOURCE_ID}/decision`));
  assert.ok(asked, "the decision was requested");
  assert.match(asked.url, /role=payer/);
  assert.equal(asked.auth, "Bearer test-key");
});

test("vet402 unreachable does not stop the call", async () => {
  process.env.VET402_API_KEY = "test-key";
  decision = "DOWN";
  vetCalls.length = 0;
  const before = signed;
  const r = await rpc();
  assert.equal(r.status, 200);
  assert.equal(signed, before + 1);
  assert.ok(vetCalls.length > 0, "vet402 was asked");
});

test("with no POST record for the URL, another method's record is not used and the call is paid", async () => {
  process.env.VET402_API_KEY = "test-key";
  decision = "BLOCK";
  vetCalls.length = 0;
  const chat = `${base}/cencori/v1/chat/completions`;
  assert.deepEqual(await checkBeforePay(chat, "POST"), { checked: false, note: "vet402: method mismatch (only GET on record)" });
  const before = signed;
  const r = await buyFetch("cencori.chat", { method: "POST", body: "{}" }, chat);
  assert.equal(r.status, 200);
  assert.equal(signed, before + 1);
  assert.ok(!vetCalls.some((c) => c.url.includes("/decision")), "no decision is asked for");
});
