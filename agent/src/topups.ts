import { parseUnits, type Address } from "viem";
import type { Bill, BillResult } from "./abapay.js";
import * as bitrefill from "./bitrefill.js";
import { env } from "./config.js";

/**
 * Where a phone top-up can be bought. AbaPay is first for every bill and the only source for
 * electricity. When AbaPay cannot deliver a top-up and the group's money is still in Earmark's
 * wallet, a second source is tried before anyone is refunded, so a bill is less often stuck on one
 * provider being down or out of stock.
 *
 * Bitrefill is the second source. It is paid from a prepaid dollar balance held with Bitrefill, not
 * from the drive: the drive's money stays in Earmark's wallet and covers what the balance spent, and
 * what the group paid over the price goes back to them as usual. It runs only when BITREFILL_SPEND=1,
 * a key is set and the balance is in dollars, and only for the exact face value the group collected.
 */

/** What lands on the phone, in the operator's own money: the same thing whichever source sells it. */
export type TopUpTarget = { country: string; operator: string; value: number; currency: string; phone: string };

/** The top-up a bill is, or null for a bill only AbaPay pays (electricity). Exported for tests. */
export function topUpTargetOf(bill: Bill): TopUpTarget | null {
  if (bill.intl) {
    const value = Number(bill.intl.foreignAmount);
    if (!Number.isFinite(value) || value <= 0) return null;
    return { country: bill.intl.countryCode, operator: bill.intl.operatorName, value, currency: bill.intl.currency, phone: `+${bill.billersCode}` };
  }
  if (bill.category === "AIRTIME") {
    const local = bill.billersCode.replace(/^\+?234/, "").replace(/^0/, "");
    return { country: "NG", operator: bill.network, value: bill.nairaAmount, currency: "NGN", phone: `+234${local}` };
  }
  return null;
}

const ALIASES: Record<string, string> = { etisalat: "9mobile", "t2": "9mobile", "glo mobile": "glo", "airtel nigeria": "airtel" };

const norm = (s: string) => {
  const k = s.toLowerCase().replace(/\b(airtime|top ?up|refill|mobile|prepaid|pin ?less)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  return ALIASES[k] ?? k;
};

/**
 * The same network at the second source. AbaPay names it "Argentina Claro", Bitrefill "Claro
 * Argentina": the country's name and filler words are dropped, then the names must match, or one
 * must contain the other as a whole word. Two candidates is a refusal, not a guess. Exported for tests.
 */
export function matchOperator<T extends { name: string }>(ops: T[], name: string, countryName = ""): T | null {
  const drop = (s: string) => norm(countryName ? s.replace(new RegExp(countryName, "ig"), " ") : s);
  const want = drop(name);
  if (!want) return null;
  const exact = ops.filter((o) => drop(o.name) === want);
  if (exact.length === 1) return exact[0];
  const word = (a: string, b: string) => new RegExp(`(^| )${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(a);
  const loose = ops.filter((o) => {
    const n = drop(o.name);
    return n && (word(n, want) || word(want, n));
  });
  return loose.length === 1 ? loose[0] : null;
}

export type SecondSource = {
  name: string;
  /** Null when it can be used now, otherwise why not. */
  unavailable(): Promise<string | null>;
  /** Buys exactly `target` and says what it cost, in the drive's coin. Throws when it cannot. */
  buy(target: TopUpTarget, coin: { address: Address; decimals: number }, max: bigint): Promise<BillResult>;
};

let cachedCurrency: { at: number; currency: string } | null = null;

export const bitrefillSource: SecondSource = {
  name: "Bitrefill",
  async unavailable() {
    if (env.BITREFILL_SPEND !== "1") return "Bitrefill spending is off.";
    if (!bitrefill.enabled()) return "No Bitrefill key is set.";
    if (!cachedCurrency || Date.now() - cachedCurrency.at > 10 * 60_000) {
      cachedCurrency = { at: Date.now(), currency: (await bitrefill.balance()).currency };
    }
    // Prices come in the account's billing currency. Only a dollar account can be compared with a dollar drive.
    if (cachedCurrency.currency.toUpperCase() !== "USD") return `The Bitrefill account bills in ${cachedCurrency.currency}, not dollars.`;
    return null;
  },
  async buy(target, coin, max) {
    const ops = await bitrefill.operators(target.country);
    const op = matchOperator(ops, target.operator);
    if (!op) throw new Error(`Bitrefill has no single match for ${target.operator} in ${target.country}.`);
    if (op.currency.toUpperCase() !== target.currency.toUpperCase()) throw new Error(`Bitrefill sells ${op.name} in ${op.currency}, not ${target.currency}.`);
    const q = bitrefill.priceFor(op, target.value);
    // A bigger package would put more on the phone than the group agreed and cost more than it collected for.
    if (q.value !== target.value) throw new Error(`Bitrefill does not sell exactly ${target.value} ${target.currency} on ${op.name}.`);
    const cost = parseUnits((Math.ceil(q.price * 100) / 100).toFixed(2), coin.decimals);
    if (cost > max) throw new Error(`Bitrefill's price is more than the drive collected.`);
    const bal = await bitrefill.balance();
    if (bal.balance < q.price) throw new Error("The Bitrefill balance is too low.");

    const inv = await bitrefill.order(q, target.phone, "balance");
    const final = await settle(inv.id);
    const base = { purchasedCode: null, units: null, settleTx: null, requestId: `bitrefill:${inv.id}`, quote: { asset: coin.address, amount: cost, payTo: coin.address }, authorization: null };
    if (final === "delivered") return { ...base, ok: true, status: "SUCCESS" };
    if (final === "failed") return { ...base, ok: false, status: "FAILED" };
    return { ...base, ok: false, status: "PROCESSING" };
  },
};

/** Where a Bitrefill invoice stands. Exported for tests. */
export function invoicePhase(inv: Pick<bitrefill.Invoice, "status" | "orders">): "delivered" | "failed" | "pending" {
  const all = [inv.status, ...(inv.orders ?? []).map((o) => o.status)].map((s) => String(s ?? "").toLowerCase());
  if (all.some((s) => /fail|error|expired|cancel|refund|denied/.test(s))) return "failed";
  const orders = (inv.orders ?? []).map((o) => String(o.status ?? "").toLowerCase());
  if (orders.length && orders.every((s) => /deliver|complete|success|sent/.test(s))) return "delivered";
  if (!orders.length && /complete|delivered/.test(String(inv.status).toLowerCase())) return "delivered";
  return "pending";
}

/** Waits up to a minute for the top-up to land; the bill sweeper keeps looking after that. */
async function settle(id: string): Promise<"delivered" | "failed" | "pending"> {
  for (let i = 0; i < 12; i++) {
    const phase = invoicePhase(await bitrefill.invoice(id));
    if (phase !== "pending") return phase;
    await new Promise((r) => setTimeout(r, 5_000));
  }
  return "pending";
}

/** A Bitrefill top-up still being delivered, looked at again by the sweeper. */
export async function bitrefillPhase(requestId: string): Promise<"delivered" | "failed" | "pending"> {
  return invoicePhase(await bitrefill.invoice(requestId.replace(/^bitrefill:/, "")));
}

/** The second source for a bill, or why there is none. */
export async function secondSourceFor(bill: Bill, source: SecondSource = bitrefillSource): Promise<{ source: SecondSource; target: TopUpTarget } | { why: string }> {
  const target = topUpTargetOf(bill);
  if (!target) return { why: "Only AbaPay pays this kind of bill." };
  const why = await source.unavailable().catch((e: Error) => e.message);
  if (why) return { why };
  return { source, target };
}
