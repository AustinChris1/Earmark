import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDriveRequest, LIMITS, takeSlot } from "../src/agentApi.js";
import { migrate } from "../src/db.js";
import { account } from "../src/chain.js";
import { llmsTxt, openapi } from "../src/openapi.js";

const dest = "0xd6dba363d1A45e2Bad96b94C1235F20D22A80216";

test("a good request names a listed coin, a wallet, an amount and a label", () => {
  const d = checkDriveRequest({ coin: "usdt", destination: dest.toLowerCase(), amount: "25", label: "Team dinner" });
  assert.equal(d.token.symbol, "USDT");
  assert.equal(d.destination, dest);
  assert.equal(d.target, 25_000_000n);
});

test("bad requests are refused with a reason", () => {
  assert.throws(() => checkDriveRequest({ coin: "DOGE", destination: dest, amount: "1", label: "abc" }), /Name a coin/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: "0x0000000000000000000000000000000000000000", amount: "1", label: "abc" }), /0x address/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: account.address, amount: "1", label: "abc" }), /bill or a purchase behind it/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: dest, amount: "0", label: "abc" }), /more than zero/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: dest, amount: "lots", label: "abc" }), /amount in the coin/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: dest, amount: "1", label: "x" }), /label/);
  assert.throws(() => checkDriveRequest({ coin: "USDT", destination: dest, amount: String(LIMITS.maxUsd + 1), label: "abc" }), /up to/);
});

test("an agent can open only so many drives a day", async () => {
  await migrate();
  for (let i = 0; i < LIMITS.perAgentPerDay; i++) await takeSlot(4242);
  await assert.rejects(takeSlot(4242), (e: Error & { status?: number }) => e.status === 429);
  await takeSlot(4243); // another agent still can
});

test("the API description lists every agent route", () => {
  const paths = Object.keys(openapi("https://earmark.chat").paths);
  for (const p of ["/api/drive/{code}", "/x402/drive/{code}", "/api/agent/drives", "/api/agent/bill-drives", "/api/agent/shop-drives", "/api/shop/quote", "/api/bills/quote"]) assert.ok(paths.includes(p), p);
  assert.match(llmsTxt("https://earmark.chat"), /api\/openapi\.json/);
});
