import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";

const { orderConfigError } = await import("../src/standingOrder.js");

test("a standing order runs only for a real wallet, a name and a positive amount", () => {
  const to = "0x105CCB6Fcc2C9e7c0C358badf96bE0605FD726aB";
  assert.equal(orderConfigError(to, "David", 1600), null);
  assert.match(orderConfigError("0x105C", "David", 1600)!, /not a wallet address/);
  assert.match(orderConfigError(to, "", 1600)!, /NAME/);
  assert.match(orderConfigError(to, "David", 0)!, /positive/);
});
