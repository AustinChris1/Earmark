import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { account } from "../src/chain.js";
import { checkQuote, phaseOf, send, type RelayQuote } from "../src/relay.js";

const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e" as Address;
const RELAY = "0x5567954cd026cebfe486062cb75848e0f1c12e58" as Address;
const approve = (amount: bigint, token: Address = USDT) => ({
  id: "approve",
  kind: "transaction",
  items: [{ data: { to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [RELAY, amount] }), value: "0", chainId: 42220, from: account.address } }],
});
const deposit = (over: Record<string, unknown> = {}) => ({
  id: "deposit",
  kind: "transaction",
  items: [{ data: { to: RELAY, data: "0xf9e4bab4" as Hex, value: "0", chainId: 42220, from: account.address, ...over } }],
});
const q = (steps: RelayQuote["steps"], amountIn = 3_119_775n, amountOut = 3_000_000n): RelayQuote => ({ requestId: "0x01", steps, amountIn, amountOut, seconds: 1 });

test("a Relay quote that does what was asked is accepted", () => {
  assert.doesNotThrow(() => checkQuote(q([approve(3_119_775n), deposit()]), 42220, USDT, 3_000_000n, "EXACT_OUTPUT"));
});

test("a Relay quote is refused when it would sign anything else", () => {
  const no = (steps: RelayQuote["steps"], re: RegExp, quote = q(steps)) => assert.throws(() => checkQuote(quote, 42220, USDT, 3_000_000n, "EXACT_OUTPUT"), re);
  no([approve(10n ** 30n), deposit()], /more than the quote/);
  no([approve(3_000_000n, "0x0000000000000000000000000000000000000001"), deposit()], /another coin/);
  no([approve(3_000_000n), deposit({ chainId: 8453 })], /wrong chain/);
  no([approve(3_000_000n), deposit({ value: "1" })], /native coin/);
  no([approve(3_000_000n), deposit({ from: "0x0000000000000000000000000000000000000002" })], /another wallet/);
  no([{ id: "authorize", kind: "signature", items: [] }], /only transactions/);
  no([approve(3_000_000n), deposit()], /less than asked/, q([approve(3_000_000n), deposit()], 3_100_000n, 2_999_999n));
});

test("Relay's statuses: only success and refund are final", () => {
  assert.equal(phaseOf("success"), "success");
  assert.equal(phaseOf("refund"), "refunded");
  assert.equal(phaseOf("failure"), "pending");
  assert.equal(phaseOf("waiting"), "pending");
  assert.equal(phaseOf(undefined), "pending");
});

test("the deposit is reported before it is waited on, and a reverted step throws", async () => {
  const seen: string[] = [];
  const w = {
    sendTransaction: async (tx: { to: Address }) => (tx.to === RELAY ? "0xd0" : "0xa0") as Hex,
    waitForTransactionReceipt: async ({ hash }: { hash: Hex }) => {
      seen.push(`wait ${hash}`);
      return { status: "success" as const };
    },
  };
  await send(q([approve(3_119_775n), deposit()]), w, async (h) => void seen.push(`deposit ${h}`));
  assert.deepEqual(seen, ["wait 0xa0", "deposit 0xd0", "wait 0xd0"]);
  const bad = { ...w, waitForTransactionReceipt: async () => ({ status: "reverted" as const }) };
  await assert.rejects(send(q([deposit()]), bad, async () => {}), /reverted/);
});
