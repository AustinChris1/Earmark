import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUnits } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

process.env.ORDER_KEY_SECRET = "a-test-secret-that-is-at-least-32-characters";

const { amountDue, capFor, changeOrder, changeOrderFromChat, openKey, permissionsFor, prepareOrder, publicKeyOf, sealKey, startOrder } = await import("../src/orders.js");
const { claimOrderPayment, dropOrderPayment, getOrder, insertDrive, insertRepeat, migrate, setShare } = await import("../src/db.js");
const { tokenBySymbol } = await import("../src/config.js");

const usdt = tokenBySymbol("USDT")!;
const cngn = tokenBySymbol("cNGN")!;

test("the session key is stored encrypted and comes back whole", () => {
  const key = generatePrivateKey();
  const sealed = sealKey(key);
  assert.ok(!sealed.includes(key.slice(2, 20)), "no plain key in storage");
  assert.equal(openKey(sealed), key);
  assert.notEqual(sealKey(key), sealed, "a fresh nonce every time");
  assert.equal(publicKeyOf(key), privateKeyToAccount(key).publicKey);
  const tampered = Buffer.from(sealed, "base64");
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => openKey(tampered.toString("base64")), "a changed ciphertext is refused");
});

test("the cap leaves room for the relay fee, and the session can only transfer that coin", () => {
  assert.equal(capFor(parseUnits("25", 6), 6), parseUnits("25.5", 6), "at least half a coin of room");
  assert.equal(capFor(parseUnits("40", 6), 6), parseUnits("40.5", 6));
  assert.equal(capFor(parseUnits("400", 6), 6), parseUnits("404", 6), "or 1% on larger amounts");
  const p = permissionsFor({ coin: usdt.address, cap: "25500000" });
  assert.deepEqual(p.calls, [{ to: usdt.address, signature: "transfer(address,uint256)" }]);
  assert.deepEqual(p.spend, [{ token: usdt.address, limit: "25500000", period: "month" }]);
});

test("a month pays the share less what was paid already, never more than the drive needs", () => {
  assert.equal(amountDue(25n, 0n, 100n, 0n), 25n);
  assert.equal(amountDue(25n, 10n, 100n, 0n), 15n, "paid part by hand");
  assert.equal(amountDue(25n, 30n, 100n, 0n), 0n, "paid in full by hand");
  assert.equal(amountDue(25n, 0n, 100n, 90n), 10n, "only what the drive still needs");
  assert.equal(amountDue(25n, 0n, 100n, 100n), 0n, "drive already full");
  assert.equal(amountDue(25n, 0n, 0n, 500n), 25n, "no target");
});

test("a member's order: their share, their link, only they can change it, and stopping wipes the key", async () => {
  await migrate();
  await insertDrive({ id: 801, chat_id: "-100", label: "Rent", token: usdt.address, destination: "0x1", target: "100000000", deadline: 0, collector_tg: "7", collector_name: "Ada", created_tx: null });
  await setShare({ drive_id: 801, tg_id: "9", name: "Bayo", amount: "25000000" });
  const rid = await insertRepeat({ source_drive: 801, chat_id: "-100", label: "Rent", day: 5, hour_utc: 8, created_by: "tg:7", last_period: "2026-12", last_drive: 801 });

  const o = await startOrder(rid, { tgId: "9", name: "Bayo", chatId: "-100" });
  assert.equal(o.status, "pending");
  assert.equal(o.amount, "25000000", "the member's share");
  assert.equal(o.coin, usdt.address);
  assert.ok(o.token.length >= 20, "an unguessable link");
  assert.ok(o.key_enc && !o.key_enc.startsWith("0x"));
  assert.equal(o.public_key, publicKeyOf(openKey(o.key_enc!)));
  assert.equal((await startOrder(rid, { tgId: "9", name: "Bayo" })).id, o.id, "tapping again reuses the same order");

  await assert.rejects(prepareOrder(o.token, "0x123", "25"), /wallet/);
  await assert.rejects(prepareOrder(o.token, "0x" + "2".repeat(40), "501"), /at most 500/);
  const ready = await prepareOrder(o.token, "0x" + "2".repeat(40), "30");
  assert.equal(ready.amount, "30000000");
  assert.equal(ready.cap, "30500000");
  assert.ok(ready.expiry > Date.now() / 1000 + 300 * 86400);

  await assert.rejects(changeOrderFromChat(o.id, "7", "stop"), /member it belongs to/, "not even the collection's creator");
  const stopped = await changeOrder((await getOrder(o.id))!, "stop");
  assert.equal(stopped.status, "stopped");
  assert.equal(stopped.key_enc, null, "the key is gone");
  await assert.rejects(changeOrder(stopped, "resume"), /already stopped/);
});

test("a collection in a coin the session cannot pay fees in is refused", async () => {
  await migrate();
  await insertDrive({ id: 802, chat_id: "-100", label: "Naira pot", token: cngn.address, destination: "0x1", target: "1", deadline: 0, collector_tg: "7", collector_name: "Ada", created_tx: null });
  const rid = await insertRepeat({ source_drive: 802, chat_id: "-100", label: "Naira pot", day: 5, hour_utc: 8, created_by: "tg:7", last_period: "2026-12", last_drive: 802 });
  await assert.rejects(startOrder(rid, { tgId: "9", name: "Bayo" }), /USDT or USDC/);
});

test("a month is claimed once; a payment that failed before money moved can be tried again", async () => {
  await migrate();
  assert.equal(await claimOrderPayment({ order_id: 99, period: "2027-01", drive_id: 1, amount: "1" }), true);
  assert.equal(await claimOrderPayment({ order_id: 99, period: "2027-01", drive_id: 1, amount: "1" }), false, "never twice");
  await dropOrderPayment(99, "2027-01");
  assert.equal(await claimOrderPayment({ order_id: 99, period: "2027-01", drive_id: 1, amount: "1" }), true);
});
