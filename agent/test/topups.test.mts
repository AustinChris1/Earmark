import "./setup-env.mts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address, Hex } from "viem";
import type { Bill, BillResult } from "../src/abapay.js";
import { settleBill, type BillDeps } from "../src/bills.js";
import { migrate, setMeta } from "../src/db.js";
import { payable, paymentOf } from "../src/bitrefill.js";
import { advanceBitrefill, checkInvoicePrice, invoicePhase, invoiceRefunded, matchOperator, payState, secondSourceFor, topUpTargetOf, type SecondSource } from "../src/topups.js";

const AGENT = "0x178977E82c4Df50D5a7465F4495170DFF9275363" as Address;
const USDT = "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e" as Address;
const ADA = "0x00000000000000000000000000000000000000Ad" as Address;
const EMEKA = "0x00000000000000000000000000000000000000E1" as Address;
const tx = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

const claro: Bill = {
  category: "INTERNATIONAL",
  serviceID: "foreign-airtime",
  network: "ARGENTINA CLARO",
  billersCode: "5491123456789",
  nairaAmount: 1500,
  intl: { countryCode: "AR", operatorId: "1", operatorName: "Argentina Claro", variationCode: "x", foreignAmount: "2000", currency: "ARS" },
};
const mtn: Bill = { category: "AIRTIME", serviceID: "mtn", network: "MTN", billersCode: "08031234567", nairaAmount: 500 };
const meter: Bill = { category: "ELECTRICITY", serviceID: "ikeja-electric", network: "IKEJA-ELECTRIC", billersCode: "45000000000", nairaAmount: 5000 };

test("a top-up is the same thing at any source: country, network, face value and phone", () => {
  assert.deepEqual(topUpTargetOf(claro), { country: "AR", operator: "Argentina Claro", value: 2000, currency: "ARS", phone: "+5491123456789" });
  assert.deepEqual(topUpTargetOf(mtn), { country: "NG", operator: "MTN", value: 500, currency: "NGN", phone: "+2348031234567" });
  assert.equal(topUpTargetOf(meter), null, "electricity has only AbaPay");
});

test("the same network is found under another source's name, and a doubt is a refusal", () => {
  const ops = [{ name: "Claro Argentina" }, { name: "Movistar Argentina" }, { name: "Personal Argentina" }];
  assert.equal(matchOperator(ops, "Argentina Claro", "Argentina")?.name, "Claro Argentina");
  assert.equal(matchOperator([{ name: "MTN Nigeria" }, { name: "Airtel Nigeria" }], "MTN")?.name, "MTN Nigeria");
  assert.equal(matchOperator([{ name: "9mobile Nigeria" }], "9MOBILE")?.name, "9mobile Nigeria");
  assert.equal(matchOperator([{ name: "Claro" }, { name: "Claro Prepaid" }], "Claro"), null, "two candidates: no guess");
  assert.equal(matchOperator([{ name: "Tigo" }], "Claro"), null);
  assert.equal(matchOperator([{ name: "Glo Mobile" }], "MTN"), null);
});

test("a Bitrefill invoice is delivered, failed or still on its way", () => {
  assert.equal(invoicePhase({ status: "complete", orders: [{ id: "1", status: "delivered" }] }), "delivered");
  assert.equal(invoicePhase({ status: "payment_confirmed", orders: [{ id: "1", status: "processing" }] }), "pending");
  assert.equal(invoicePhase({ status: "payment_confirmed", orders: [{ id: "1", status: "failed" }] }), "failed");
  assert.equal(invoicePhase({ status: "expired" }), "failed");
});

test("with spending off, there is no second source, so nothing new can spend", async () => {
  const s = await secondSourceFor(claro);
  assert.ok("why" in s && /spending is off/.test(s.why));
  const e = await secondSourceFor(meter);
  assert.ok("why" in e && /Only AbaPay/.test(e.why));
});

// --- settleBill with a second source -------------------------------------------------------------------

const payments = [{ payer: ADA, amount: 2_000_000n }, { payer: EMEKA, amount: 2_000_000n }];
const ok = (requestId: string, amount: bigint): BillResult => ({ ok: true, status: "SUCCESS", purchasedCode: null, units: null, settleTx: null, requestId, quote: { asset: USDT, amount, payTo: USDT }, authorization: null });
const failed = (status: string): BillResult => ({ ok: false, status, purchasedCode: null, units: null, settleTx: tx(1), requestId: "req", quote: { asset: USDT, amount: 3_900_000n, payTo: USDT }, authorization: null });

function deps(over: Partial<BillDeps> = {}) {
  const log: string[] = [];
  let n = 0;
  const d: BillDeps = {
    agent: AGENT,
    token: USDT,
    pay: async () => ok("req_1", 3_900_000n),
    refund: async (to, amount) => {
      log.push(`refund ${to === ADA ? "Ada" : "Emeka"} ${amount}`);
      return tx(++n + 100);
    },
    afterFailure: async () => "intact",
    setStatus: async (_id, s, f) => void log.push(`status ${s}${f?.request_id ? ` ${f.request_id}` : ""}`),
    ...over,
  };
  return { d, log };
}

test("AbaPay refused before signing: the second source buys it and the change goes back", async () => {
  const { d, log } = deps({ pay: async () => Promise.reject(new Error("AbaPay is down")), second: async () => ok("bitrefill:inv1", 3_800_000n) });
  const r = await settleBill(1, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "paid");
  assert.deepEqual(log, ["status paying", "refund Ada 100000", "refund Emeka 100000", "status paid bitrefill:inv1"]);
});

test("AbaPay did not deliver and its money never left: the second source is tried", async () => {
  const { d, log } = deps({ pay: async () => failed("FAILED"), afterFailure: async () => "intact", second: async () => ok("bitrefill:inv2", 4_000_000n) });
  const r = await settleBill(2, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "paid");
  assert.deepEqual(log, ["status paying", "status paid bitrefill:inv2"]);
});

test("AbaPay still has the money: never a second purchase, wait for its refund", async () => {
  let tried = false;
  const { d, log } = deps({
    pay: async () => failed("FAILED"),
    afterFailure: async () => "waiting",
    second: async () => {
      tried = true;
      return ok("bitrefill:x", 1n);
    },
  });
  const r = await settleBill(3, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "awaiting_refund");
  assert.equal(tried, false);
  assert.deepEqual(log, ["status paying", "status awaiting_refund req"]);
});

test("the second source cannot sell it either: everyone is paid back in full", async () => {
  const { d, log } = deps({ pay: async () => Promise.reject(new Error("down")), second: async () => Promise.reject(new Error("no match")) });
  const r = await settleBill(4, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "refunded");
  assert.deepEqual(log, ["status paying", "refund Ada 2000000", "refund Emeka 2000000", "status refunded"]);
});

test("the second source took the order and failed: its own balance paid, so the pool goes back whole", async () => {
  const { d, log } = deps({ pay: async () => Promise.reject(new Error("down")), second: async () => ({ ...ok("bitrefill:inv3", 3_800_000n), ok: false, status: "FAILED" }) });
  const r = await settleBill(5, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "refunded");
  assert.ok(r.status === "refunded" && /Bitrefill could not deliver/.test(r.reason));
  assert.deepEqual(log, ["status paying", "refund Ada 2000000", "refund Emeka 2000000", "status refunded bitrefill:inv3"]);
});

test("the second source is still delivering: the drive waits, nothing is refunded or bought again", async () => {
  const { d, log } = deps({ pay: async () => Promise.reject(new Error("down")), second: async () => ({ ...ok("bitrefill:inv4", 3_800_000n), ok: false, status: "PROCESSING" }) });
  const r = await settleBill(6, claro, 4_000_000n, payments, d);
  assert.equal(r.status, "vending");
  assert.ok(r.status === "vending" && /Bitrefill has the payment/.test(r.reason));
  assert.deepEqual(log, ["status paying", "status vending bitrefill:inv4"]);
});

test("a source that is not ready is never asked to buy", async () => {
  let bought = false;
  const off: SecondSource = { name: "Off", unavailable: async () => "off", buy: async () => ((bought = true), ok("x", 1n)) };
  const s = await secondSourceFor(mtn, off);
  assert.ok("why" in s);
  assert.equal(bought, false);
});

test("Bitrefill's not_delivered and blocked are never read as delivered", () => {
  assert.equal(invoicePhase({ status: "not_delivered" }), "pending");
  assert.equal(invoicePhase({ status: "not_delivered", orders: [{ id: "1", status: "created" }] }), "pending");
  assert.equal(invoicePhase({ status: "blocked" }), "failed");
  assert.equal(invoicePhase({ status: "payment_error" }), "failed");
  assert.equal(invoiceRefunded({ status: "pending", orders: [{ id: "1", status: "refunded" }] }), true);
  assert.equal(invoiceRefunded({ status: "pending", orders: [{ id: "1", status: "failed" }] }), false);
});

test("an invoice paid in USDC is read from Bitrefill's own fields, and refused when they disagree", () => {
  // As Bitrefill answered for a real ₦500 MTN top-up.
  const live = { method: "usdc_base", address: AGENT, currency: "USDC", price: 370000, amount: "0.370000", amount_base: 370000, decimals: 6, price_usd: 0.37, expires_at: "2099-01-01T00:00:00Z", status: "unpaid" };
  const inv = (payment: Record<string, unknown>) => ({ id: "i", status: "not_delivered", payment });
  assert.deepEqual(paymentOf(inv(live)), { address: AGENT, amount: 370_000n, usd: 0.37, expiresAt: Date.parse("2099-01-01T00:00:00Z") });
  assert.throws(() => paymentOf(inv({ ...live, address: undefined })), /address/);
  assert.throws(() => paymentOf(inv({ ...live, currency: "BTC" })), /not in USDC/);
  assert.throws(() => paymentOf(inv({ ...live, amount: "37.0" })), /disagree/);
  assert.throws(() => paymentOf(inv({ ...live, price_usd: 3.7 })), /disagree/);
  // Unpaid is read from the payment, since the invoice itself says not_delivered while it waits.
  assert.equal(payable(inv(live)), true);
  assert.equal(payable(inv({ ...live, status: "paid" })), false);
  assert.equal(payable(inv({ ...live, expires_at: "2020-01-01T00:00:00Z" })), false);
  // The price must fit what the drive collected, and look like dollars.
  assert.doesNotThrow(() => checkInvoicePrice(0.37, 0.7));
  assert.throws(() => checkInvoicePrice(370000, 0.7), /more than the 0.7/);
  assert.throws(() => checkInvoicePrice(0.00004, 0.7), /not a dollar price/);
});

await migrate();

test("a bridged Bitrefill payment that never left Celo is refunded whole; a delivered one keeps its cost", async () => {
  const base = { amount: "3000000", payTo: AGENT, cost: "3119775", coin: USDT, relay: "0x01" as Hex };
  await setMeta("bitrefill_pay:inv-a", JSON.stringify({ ...base, stage: "bridging", invoice: "inv-a" }));
  assert.deepEqual(await advanceBitrefill("inv-a"), { kind: "refund", lost: 0n, note: "The bridge was never sent." });
  assert.equal((await payState("inv-a"))?.stage, "void");
  await setMeta("bitrefill_pay:inv-b", JSON.stringify({ ...base, stage: "done", invoice: "inv-b" }));
  assert.deepEqual(await advanceBitrefill("inv-b"), { kind: "delivered", cost: 3_119_775n });
  assert.equal(await advanceBitrefill("inv-none"), null);
});
