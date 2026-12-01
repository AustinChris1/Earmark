import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";

const { shortfall } = await import("../src/selfTopup.js");
const { payerLabel } = await import("../src/x402.js");
const { agentGate, SELF_AGENT_LOCAL } = await import("../src/agentGate.js");

test("the session sends only what the Self agent is short of today's bill", () => {
  assert.equal(shortfall(150_000n, 0n), 150_000n);
  assert.equal(shortfall(150_000n, 40_000n), 110_000n, "yesterday's leftover is used first");
  assert.equal(shortfall(150_000n, 150_000n), 0n);
  assert.equal(shortfall(150_000n, 900_000n), 0n);
});

test("only a verified Self agent is named as one on a drive payment", () => {
  assert.equal(payerLabel("anything", 232), "Self agent 232");
  assert.equal(payerLabel("Self agent 232", null), "agent", "an unsigned payer cannot claim the name");
  assert.equal(payerLabel("my selfagent", null), "agent");
  assert.equal(payerLabel("  Ada  ", null), "Ada");
  assert.equal(payerLabel("", null), "diaspora");
});

type Gate = (req: unknown, res: unknown, next: () => void) => Promise<void> | void;

function call(path: string, headers: Record<string, string>) {
  let status = 0;
  let body: unknown;
  let passed = false;
  const res = {
    locals: {} as Record<string, unknown>,
    status(n: number) {
      status = n;
      return this;
    },
    json(b: unknown) {
      body = b;
    },
  };
  const req = { path, originalUrl: path, method: "GET", header: (n: string) => headers[n.toLowerCase()] };
  return Promise.resolve((agentGate as Gate)(req, res, () => (passed = true))).then(() => ({ status, body, passed, res }));
}

test("an unsigned drive payment passes the gate untouched", async () => {
  const r = await call("/x402/drive/ABC123?amt=0.1", {});
  assert.equal(r.passed, true);
  assert.equal(r.res.locals[SELF_AGENT_LOCAL], undefined);
});

test("a half-signed drive payment is refused before any price", async () => {
  const r = await call("/x402/drive/ABC123?amt=0.1", { "x-self-agent-signature": "0xdead" });
  assert.equal(r.passed, false);
  assert.equal(r.status, 401);
});

test("the round seat still turns unsigned agents away", async () => {
  const r = await call("/x402/round", {});
  assert.equal(r.passed, false);
  assert.equal(r.status, 401);
});

test("the smallest x402 drive payment is one cent of the coin", async () => {
  const { MIN_PAYMENT } = await import("../src/x402.js");
  assert.equal(MIN_PAYMENT(6), 10_000n);
  assert.equal(MIN_PAYMENT(18), 10n ** 16n);
  assert.equal(MIN_PAYMENT(2), 1n);
});
