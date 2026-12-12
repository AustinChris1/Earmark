import assert from "node:assert/strict";
import { test } from "node:test";
import { payerIsAgent } from "../src/agentGate.js";

const agent = "0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527";

test("asking for the price, with no payment yet, passes", () => {
  assert.equal(payerIsAgent(null, agent), true);
});

test("the Self agent paying from its own wallet passes, whatever the letter case", () => {
  assert.equal(payerIsAgent(agent.toLowerCase(), agent), true);
});

test("another wallet paying under the agent's signature is refused", () => {
  assert.equal(payerIsAgent("0x000000000000000000000000000000000000bEEF", agent), false);
});

test("a payment whose agent address is unknown is refused, not trusted", () => {
  assert.equal(payerIsAgent(agent, undefined), false);
});
