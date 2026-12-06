import "./setup-env.mts";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";

process.env.BUY_DAILY_USD = "1";
process.env.BUY_TOKEN = "USDC";
process.env.AGENT_VAULT_WALLET = "av_wallet_test123";
process.env.SELF_AGENT_PAY_API_KEY = "av_test_key";
process.env.AGENT_VAULT_DAILY = "2";

// A stand-in for Agent Vault's proxy and for the buy route behind it.
let mode: "paid" | "pending" = "paid";
const vaultCalls: Record<string, unknown>[] = [];
let directCalls = 0;
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if (req.url === "/v1/wallet/pay") {
      assert.equal(req.headers.authorization, "Bearer av_test_key");
      vaultCalls.push(JSON.parse(raw));
      if (mode === "pending") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, outcome: "pending", approvalId: "ap_1" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, outcome: "paid", httpStatus: 200, txHash: `0x${"cd".repeat(32)}`, amount: "0.01", token: "USDC", body: '{"jsonrpc":"2.0","id":1,"result":"0x1"}' }));
      return;
    }
    // The route itself, reached only when Earmark pays from its own wallet.
    directCalls++;
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"jsonrpc":"2.0","id":1,"result":"0x2"}');
  });
});

let base = "";
let buyFetch: typeof import("../src/buy.js").buyFetch;
let recentBuyCalls: typeof import("../src/db.js").recentBuyCalls;
before(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.SELF_AGENT_PAY_PROXY_URL = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  ({ buyFetch } = await import("../src/buy.js"));
  const db = await import("../src/db.js");
  await db.migrate();
  recentBuyCalls = db.recentBuyCalls;
});
after(() => server.close());

test("the proxy origin is the https or http form of the websocket address", async () => {
  const { proxyOrigin } = await import("../src/agentVaultPay.js");
  assert.equal(proxyOrigin("wss://proxy.agentvault.io/v1"), "https://proxy.agentvault.io");
  assert.equal(proxyOrigin("ws://127.0.0.1:4000/v1"), "http://127.0.0.1:4000");
});

test("a buy call is paid from the Agent Vault wallet first, inside the catalogue price", async () => {
  mode = "paid";
  const r = await buyFetch("chainstack.celo", { method: "POST", body: '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber"}' }, `${base}/chainstack/celo`);
  assert.equal(((await r.json()) as { result: string }).result, "0x1");
  const sent = vaultCalls.at(-1)!;
  assert.equal(sent.card, "av_wallet_test123");
  assert.equal(sent.method, "POST");
  assert.equal(sent.maxAmount, "0.01");
  assert.equal(sent.token, "USDC");
  assert.match(String(sent.idempotencyKey), /^earmark_[0-9a-f]{32}$/);
  assert.equal(directCalls, 0, "the agent wallet did not pay");
  const [last] = await recentBuyCalls(1);
  assert.equal(last.note, "agent vault");
  assert.equal(last.tx, `0x${"cd".repeat(32)}`);
});

test("a payment waiting for the owner's approval falls back to the agent wallet", async () => {
  mode = "pending";
  const r = await buyFetch("chainstack.celo", { method: "POST", body: "{}" }, `${base}/chainstack/celo`);
  assert.equal(((await r.json()) as { result: string }).result, "0x2");
  assert.equal(directCalls, 1);
});

test("after a held or declined payment, the vault is not asked again straight away", async () => {
  mode = "paid";
  const before = vaultCalls.length;
  await buyFetch("chainstack.celo", { method: "POST", body: "{}" }, `${base}/chainstack/celo`);
  assert.equal(vaultCalls.length, before, "the pending payment in the last test paused the vault");
});

test("past the daily vault limit, the vault is not asked", async () => {
  mode = "paid";
  await buyFetch("chainstack.celo", { method: "POST", body: "{}" }, `${base}/chainstack/celo`);
  const before = vaultCalls.length;
  await buyFetch("chainstack.celo", { method: "POST", body: "{}" }, `${base}/chainstack/celo`);
  assert.equal(vaultCalls.length, before, "two vault payments today already");
});

test("a used-up Agent Vault plan is not asked again until the month turns", async () => {
  const { vaultPauseUntil } = await import("../src/buy.js");
  const now = Date.UTC(2026, 11, 3, 8, 17);
  assert.equal(vaultPauseUntil("plan_quota_reached", now), Date.UTC(2027, 0, 1));
  assert.equal(vaultPauseUntil("declined", now), now + 6 * 3600 * 1000);
});

test("a send the node already holds is recognised, so a retry does not fail a payment on its way", async () => {
  const { isAlreadyKnown } = await import("../src/chain.js");
  assert.equal(isAlreadyKnown({ details: "already known" }), true);
  assert.equal(isAlreadyKnown(new Error("RPC Request failed. Details: already known")), true);
  assert.equal(isAlreadyKnown({ details: "insufficient funds for gas" }), false);
});
