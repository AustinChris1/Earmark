import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";

const { isOwner } = await import("../src/bot.js");

// 29 Nov: /round and /signin were open to anyone who messaged the public bot. A stranger could open
// a round to their own address and the round would pull from the owner's Altana session.
test("only a listed owner may start a round or sign in, and an unset list lets nobody", () => {
  assert.equal(isOwner(111, ["111", "222"]), true);
  assert.equal(isOwner("222", ["111", "222"]), true);
  assert.equal(isOwner(333, ["111", "222"]), false);
  assert.equal(isOwner(111, []), false, "no owner set means nobody");
  assert.equal(isOwner(undefined, ["111"]), false);
});
