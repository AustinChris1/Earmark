import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatUnits } from "viem";
import { redemptionText, toOperator } from "../src/bitrefill.js";
import { migrate, setMeta } from "../src/db.js";
import { countryCode, faceValue, kindOf, maskPhone, normalPhone, purchaseCode, shopAttachMessage, shopTarget } from "../src/shop.js";
import { advanceBitrefill, payRoute } from "../src/topups.js";

test("Bitrefill is paid where it takes USDC, and bridged to Base from everywhere else", () => {
  assert.deepEqual(payRoute("base"), { method: "usdc_base", payOn: "base", bridge: false });
  assert.deepEqual(payRoute("arbitrum"), { method: "usdc_arbitrum", payOn: "arbitrum", bridge: false });
  assert.deepEqual(payRoute("polygon"), { method: "usdc_polygon", payOn: "polygon", bridge: false });
  assert.deepEqual(payRoute("celo"), { method: "usdc_base", payOn: "base", bridge: true });
  assert.deepEqual(payRoute("optimism"), { method: "usdc_base", payOn: "base", bridge: true });
});

test("a drive collects Bitrefill's price plus headroom, more when it must bridge", () => {
  assert.equal(formatUnits(shopTarget(10, "base"), 6), "10.55");
  assert.equal(formatUnits(shopTarget(10, "celo"), 6), "10.65");
  assert.equal(formatUnits(shopTarget(0.37, "celo"), 6), "0.54");
});

test("a phone number becomes international digits, or is refused", () => {
  assert.equal(normalPhone("NG", "08062439424"), "2348062439424");
  assert.equal(normalPhone("NG", "+234 806 243 9424"), "2348062439424");
  assert.equal(normalPhone("NG", "2348062439424"), "2348062439424");
  assert.equal(normalPhone("GH", "024 123 4567"), "233241234567");
  assert.equal(normalPhone("NG", "+233241234567"), null, "a Ghanaian number is not a Nigerian top-up");
  assert.equal(normalPhone("FJ", "1234567"), null, "no calling code known: needs the +");
  assert.equal(normalPhone("FJ", "+6791234567"), "6791234567");
  assert.equal(normalPhone("NG", "call me"), null);
  assert.equal(maskPhone("2348062439424"), "+2348•••9424");
});

test("countries are found by name or code", () => {
  assert.equal(countryCode("Nigeria"), "NG");
  assert.equal(countryCode("gh"), "GH");
  assert.equal(countryCode("USA"), "US");
  assert.equal(countryCode("United Kingdom"), "GB");
  assert.equal(countryCode("uk"), "GB");
  assert.equal(countryCode("Narnia"), null);
  assert.equal(countryCode("XX"), null);
});

test("face values read the way people say them", () => {
  assert.equal(faceValue(500, "NGN"), "₦500");
  assert.equal(faceValue(25, "USD"), "$25");
  assert.equal(faceValue(2000, "KES"), "2,000 KES");
});

test("a product with a phone recipient is a top-up; one with none is a gift card", () => {
  const mtn = toOperator({ id: "mtn-nigeria", name: "MTN Nigeria", base_name: "MTN", country_code: "NG", currency: "NGN", recipient_type: "phone_number", range: { min: 50, max: 1000, step: 1, price_rate: 1.5 } });
  const bolt = toOperator({ id: "bolt-nigeria", name: "Bolt Nigeria", base_name: "Bolt", country_code: "NG", currency: "NGN", recipient_type: "none", packages: [{ id: "bolt-nigeria<&>1000", value: "1000", price: 1591 }] });
  assert.equal(kindOf(mtn), "topup");
  assert.equal(kindOf(bolt), "gift");
  assert.equal(bolt.brand, "Bolt");
});

test("a gift card's code is read from Bitrefill's redemption info, string or object", () => {
  assert.equal(redemptionText({ redemption_info: "  ABCD-1234 " }), "ABCD-1234");
  assert.equal(redemptionText({ redemption_info: { code: "X1", pin: "99" } }), "Code: X1\nPIN: 99");
  assert.equal(redemptionText({ redemption_info: "" }), null);
  assert.equal(redemptionText({}), null);
});

test("the opener signs exactly what the drive buys", () => {
  assert.equal(shopAttachMessage(42, { label: "Bolt ₦5,000 gift card" }), "Earmark: drive #42 buys Bolt ₦5,000 gift card.");
});

test("nobody sees a code for a drive that buys nothing", async () => {
  await migrate();
  await assert.rejects(purchaseCode(987654, { tg: "1" }), /does not buy anything/);
});

test("a direct payment on its own chain refunds whole when the invoice was never paid", async () => {
  await migrate();
  await setMeta(
    "bitrefill_pay:inv-direct",
    JSON.stringify({ stage: "void", invoice: "inv-direct", amount: "1000000", payTo: "0x0000000000000000000000000000000000000001", cost: "1000000", coin: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", from: "base", payOn: "base" }),
  );
  assert.deepEqual(await advanceBitrefill("inv-direct"), { kind: "refund", lost: 0n, note: "Nothing left the pool." });
  await setMeta(
    "bitrefill_pay:inv-done",
    JSON.stringify({ stage: "done", invoice: "inv-done", amount: "1000000", payTo: "0x0000000000000000000000000000000000000001", cost: "1000000", coin: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", from: "arbitrum", payOn: "arbitrum", payTx: "0x01" }),
  );
  assert.deepEqual(await advanceBitrefill("inv-done"), { kind: "delivered", cost: 1_000_000n });
});
