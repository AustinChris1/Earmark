import { erc20Abi, formatUnits, parseUnits, type Address, type Hex } from "viem";
import type { Bill, BillResult } from "./abapay.js";
import * as bitrefill from "./bitrefill.js";
import { account, chain, clientsFor, publicClient, walletClient } from "./chain.js";
import { liveChain, tokenOn, type ChainDef, type ChainKey } from "./chains.js";
import { env } from "./config.js";
import { getMeta, setMeta } from "./db.js";
import * as relay from "./relay.js";

/**
 * Where a phone top-up can be bought. AbaPay is first for every bill and the only source for
 * electricity. When AbaPay cannot deliver a top-up and the group's money is still in Earmark's
 * wallet, a second source is tried before anyone is refunded, so a bill is less often stuck on one
 * provider being down or out of stock.
 *
 * Bitrefill is the second source. It takes no payment on Celo, so the cost is bridged to Base and
 * paid there in the same minute (see bitrefillSource). It runs only when BITREFILL_SPEND=1, a key is
 * set and the agent has ETH on Base for gas, and only for the exact face value the group collected.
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

/**
 * Bitrefill is paid on Base, because it takes no payment on Celo. The cost is bridged from the
 * agent's Celo wallet (where the group's money is) to the agent's own wallet on Base through Relay,
 * which takes about a second, and Bitrefill's invoice is paid from there. Nothing is prepaid.
 *
 * Once the bridge is sent the pool is no longer whole on Celo, so from then on nothing is refunded
 * from Celo until the money is provably back. Each step is recorded under `bitrefill_pay:<invoice>`
 * so the bill sweeper can carry it on after a restart:
 *
 *   bridging   the cost is on its way to Base          → paid, or back to Celo if Relay refunds it
 *   paid       Bitrefill has it and is delivering       → done, or refunding if it fails
 *   refunding  waiting for Bitrefill's refund on Base   → returning
 *   returning  bridging the refund back to Celo         → everyone is paid back, less bridge fees
 */
export type PayState = {
  stage: "bridging" | "ready" | "paid" | "refunding" | "returning" | "done" | "void";
  invoice: string;
  /** USDC on the paying chain that Bitrefill asked for, in smallest units. */
  amount: string;
  payTo: Address;
  /** What left the pool for this purchase, in the pool coin's smallest units. */
  cost: string;
  coin: Address;
  /** Where the pool is. Celo when missing: the first records were all Celo bills. */
  from?: ChainKey;
  /** Where Bitrefill is paid. Base when missing. Equal to `from` when no bridge is needed. */
  payOn?: ChainKey;
  /** The bridge to `payOn`, when there is one. */
  relay?: Hex;
  deposit?: Hex;
  payTx?: Hex;
  backRelay?: Hex;
  /** What the return bridge lands back on `from`, in the pool coin's smallest units. */
  back?: string;
};

const stateKey = (invoice: string) => `bitrefill_pay:${invoice}`;
async function save(st: PayState) {
  await setMeta(stateKey(st.invoice), JSON.stringify(st));
}
export async function payState(invoice: string): Promise<PayState | null> {
  const raw = await getMeta(stateKey(invoice));
  return raw ? (JSON.parse(raw) as PayState) : null;
}

const fromOf = (st: PayState) => st.from ?? "celo";
const payOnOf = (st: PayState) => st.payOn ?? "base";

/** A live chain and its USDC, or a clear error. */
function usdcOn(key: ChainKey) {
  const def = liveChain(key);
  const usdc = def && tokenOn(def, "USDC");
  if (!def || !usdc) throw new Error(`Earmark is not live on ${key} with USDC.`);
  return { def, usdc };
}

/** Bitrefill takes USDC on these chains. Anything else is bridged to Base first. */
const DIRECT: Partial<Record<ChainKey, bitrefill.PayMethod>> = { base: "usdc_base", arbitrum: "usdc_arbitrum", polygon: "usdc_polygon" };

/**
 * How a purchase is paid when the money is on `from`: in USDC on the same chain when Bitrefill takes it
 * there (Base, Arbitrum, Polygon), otherwise bridged to Base through Relay first (Celo, Optimism).
 */
export function payRoute(from: ChainKey): { method: bitrefill.PayMethod; payOn: ChainKey; bridge: boolean } {
  const method = DIRECT[from];
  return method ? { method, payOn: from, bridge: false } : { method: "usdc_base", payOn: "base", bridge: true };
}

/** The agent has enough of `def`'s own coin to pay gas there. */
export async function gasReady(def: ChainDef): Promise<boolean> {
  const min = def.key === "polygon" ? parseUnits("0.05", 18) : def.key === "celo" ? parseUnits("0.01", 18) : parseUnits("0.00003", 18);
  return (await clientsFor(def).pub.getBalance({ address: account.address })) >= min;
}

/**
 * Bitrefill's USDC price for the invoice, checked before anything is sent. Exported for tests.
 *
 * The catalogue quotes in the account's main balance currency (BTC for Earmark's account), so the
 * invoice's own USDC price is the one that counts. It must fit in what the group collected (`maxUsd`,
 * whole dollars). One under a quarter of that is refused too: it would mean the number is not dollars
 * (BTC, say), and paying it as dollars would underpay the invoice.
 */
export function checkInvoicePrice(price: number, maxUsd: number): void {
  if (price > maxUsd) throw new Error(`Bitrefill asked for ${price} USDC, more than the ${maxUsd} the drive collected.`);
  if (price < maxUsd / 4) throw new Error(`Bitrefill asked for ${price} USDC for a top-up the drive collected ${maxUsd} for; that is not a dollar price.`);
}

async function payInvoice(st: PayState): Promise<PayState> {
  const { def, usdc } = usdcOn(payOnOf(st));
  const c = clientsFor(def);
  const hash = await c.wallet.writeContract({
    address: usdc.address,
    abi: erc20Abi,
    functionName: "transfer",
    args: [st.payTo, BigInt(st.amount)],
    chain: def.viem,
    account,
  } as never);
  st = { ...st, stage: "paid", payTx: hash };
  // Recorded before waiting, so a crash can never pay the invoice twice.
  await save(st);
  await c.pub.waitForTransactionReceipt({ hash });
  return st;
}

/** Sends on Celo (null) or another chain from the agent, and waits on that chain's own node. */
function senderOn(def: ChainDef) {
  const celo = def.key === "celo";
  const c = celo ? { wallet: walletClient, pub: publicClient } : clientsFor(def);
  const viemChain = celo ? chain : def.viem;
  return {
    sendTransaction: (tx: { to: Address; data: Hex; value: bigint }) => c.wallet.sendTransaction({ ...tx, account, chain: viemChain } as never),
    waitForTransactionReceipt: (a: { hash: Hex }) => c.pub.waitForTransactionReceipt(a),
  };
}

const resultFor = (st: PayState, coin: Address, status: "SUCCESS" | "PROCESSING"): BillResult => ({
  ok: status === "SUCCESS",
  status,
  purchasedCode: null,
  units: null,
  settleTx: st.payTx ?? st.deposit ?? null,
  requestId: `bitrefill:${st.invoice}`,
  quote: { asset: coin, amount: BigInt(st.cost), payTo: st.payTo },
  authorization: null,
});

/**
 * Pays a Bitrefill invoice from the agent's money on `from`. `max` is what the pool may spend, in the
 * coin's smallest units. Throws only while nothing has left `from`, so the caller can pay everyone back
 * from there; once money moves, every problem is recorded under `bitrefill_pay:<invoice>` and the answer
 * is PROCESSING, for `advanceBitrefill` to carry on.
 */
export async function payBitrefill(
  inv: bitrefill.Invoice,
  fromKey: ChainKey,
  coin: { address: Address; decimals: number },
  max: bigint,
  maxUsd: number,
): Promise<{ status: "SUCCESS" | "PROCESSING"; st: PayState }> {
  const route = payRoute(fromKey);
  const from = liveChain(fromKey);
  if (!from) throw new Error(`Earmark is not live on ${fromKey}.`);
  const pay = bitrefill.paymentOf(inv);
  checkInvoicePrice(pay.usd, maxUsd);
  const amount = pay.amount;
  const target = usdcOn(route.payOn);
  if (!(await gasReady(target.def))) throw new Error(`The agent has no gas on ${target.def.name} to pay Bitrefill.`);

  if (!route.bridge) {
    // Same chain, same coin: the pool pays the invoice directly.
    if (coin.address.toLowerCase() !== target.usdc.address.toLowerCase()) throw new Error("A purchase paid directly must collect USDC.");
    if (amount > max) throw new Error("Bitrefill's price is more than the drive collected.");
    let st: PayState = { stage: "ready", invoice: inv.id, amount: amount.toString(), payTo: pay.address, cost: amount.toString(), coin: coin.address, from: fromKey, payOn: route.payOn };
    await save(st);
    try {
      st = await payInvoice(st);
    } catch (e) {
      const now = await payState(inv.id);
      // Not sent at all: nothing left the pool.
      if (!now?.payTx) {
        await save({ ...st, stage: "void" });
        throw e;
      }
      return { status: "PROCESSING", st: now };
    }
    return finishPaid(st);
  }

  const rq = await relay.quote({ fromChain: from.viem.id, toChain: target.def.viem.id, fromToken: coin.address, toToken: target.usdc.address, amount, trade: "EXACT_OUTPUT" });
  if (rq.amountIn > max) throw new Error("Bitrefill's price and the bridge together cost more than the drive collected.");
  // A dollar to a dollar should cost cents; anything more is a bad quote, not a fee worth paying.
  if (rq.amountIn > (amount * 103n) / 100n + parseUnits("0.10", coin.decimals)) throw new Error(`The bridge to ${target.def.name} costs too much right now.`);

  let st: PayState = { stage: "bridging", invoice: inv.id, amount: amount.toString(), payTo: pay.address, cost: rq.amountIn.toString(), coin: coin.address, from: fromKey, payOn: route.payOn, relay: rq.requestId };
  await save(st);
  try {
    await relay.send(rq, senderOn(from), async (hash) => {
      st = { ...st, deposit: hash };
      await save(st);
    });
  } catch (e) {
    // Before the deposit, or with the deposit reverted, nothing left the pool.
    if (!st.deposit || e instanceof relay.RelayError) {
      await save({ ...st, stage: "void" });
      throw e;
    }
    return { status: "PROCESSING", st };
  }

  // From here the money has left the pool's chain. Nothing below may throw back to the caller, which
  // would pay people back from there; whatever goes wrong is left recorded for the sweeper.
  const landed = await relay.settle(rq.requestId).catch(() => "pending" as const);
  if (landed === "refunded") {
    await save({ ...st, stage: "void" });
    throw new Error(`The bridge to ${target.def.name} was refunded by Relay.`);
  }
  if (landed === "pending") return { status: "PROCESSING", st };
  try {
    st = await payInvoice(st);
  } catch (e) {
    console.error(`bitrefill ${inv.id}: left for the sweeper:`, (e as Error).message);
    return { status: "PROCESSING", st };
  }
  return finishPaid(st);
}

async function finishPaid(st: PayState): Promise<{ status: "SUCCESS" | "PROCESSING"; st: PayState }> {
  try {
    const final = await settle(st.invoice);
    if (final === "delivered") {
      st = { ...st, stage: "done" };
      await save(st);
      return { status: "SUCCESS", st };
    }
    if (final === "failed") {
      st = { ...st, stage: "refunding" };
      await save(st);
    }
  } catch (e) {
    console.error(`bitrefill ${st.invoice}: left for the sweeper:`, (e as Error).message);
  }
  // Paid, not delivered yet: never refunded from the pool now, because the money is with Bitrefill.
  return { status: "PROCESSING", st };
}

export const bitrefillSource: SecondSource = {
  name: "Bitrefill",
  async unavailable() {
    if (env.BITREFILL_SPEND !== "1") return "Bitrefill spending is off.";
    if (!bitrefill.enabled()) return "No Bitrefill key is set.";
    // Paying the invoice on Base costs a little ETH there.
    if (!(await gasReady(usdcOn("base").def))) return "The agent has no ETH on Base for gas.";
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

    // A Celo bill: bridged to Base and paid there.
    const inv = await bitrefill.order(q, target.phone, payRoute("celo").method, account.address);
    const { status, st } = await payBitrefill(inv, "celo", coin, max, Number(formatUnits(max, coin.decimals)));
    return resultFor(st, coin.address, status);
  },
};

const FAILED = new Set(["failed", "refunded", "blocked", "denied", "payment_error", "expired", "cancelled", "canceled"]);
const DONE = new Set(["delivered", "complete", "completed", "success"]);

/** Where a Bitrefill invoice stands. Exported for tests. */
export function invoicePhase(inv: Pick<bitrefill.Invoice, "status" | "orders">): "delivered" | "failed" | "pending" {
  const status = String(inv.status ?? "").toLowerCase();
  const orders = (inv.orders ?? []).map((o) => String(o.status ?? "").toLowerCase());
  if (FAILED.has(status) || orders.some((s) => FAILED.has(s))) return "failed";
  if (orders.length && orders.every((s) => DONE.has(s))) return "delivered";
  if (!orders.length && DONE.has(status)) return "delivered";
  return "pending";
}

/** Bitrefill says it gave the money back. Exported for tests. */
export function invoiceRefunded(inv: Pick<bitrefill.Invoice, "status" | "orders">): boolean {
  return [inv.status, ...(inv.orders ?? []).map((o) => o.status)].some((s) => String(s ?? "").toLowerCase() === "refunded");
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

/** A Bitrefill top-up paid from a Bitrefill balance (before bridging), looked at again by the sweeper. */
export async function bitrefillPhase(requestId: string): Promise<"delivered" | "failed" | "pending"> {
  return invoicePhase(await bitrefill.invoice(requestId.replace(/^bitrefill:/, "")));
}

export type Advance =
  | { kind: "wait"; note?: string }
  | { kind: "delivered"; cost: bigint }
  /** Everything is back on Celo except `lost`, what the bridges kept. */
  | { kind: "refund"; lost: bigint; note: string };

/**
 * Carries a bridged Bitrefill payment one step further. Called by the bill sweeper; one bill at a
 * time, so two refunds never read the same Base balance at once.
 */
export async function advanceBitrefill(invoice: string): Promise<Advance | null> {
  let st = await payState(invoice);
  if (!st) return null;

  if (st.stage === "void") return { kind: "refund", lost: 0n, note: "Nothing left the pool." };
  if (st.stage === "done") return { kind: "delivered", cost: BigInt(st.cost) };
  if (st.stage === "bridging" && !st.deposit) {
    await save({ ...st, stage: "void" });
    return { kind: "refund", lost: 0n, note: "The bridge was never sent." };
  }
  const fromKey = fromOf(st);
  const { def: payDef, usdc } = usdcOn(payOnOf(st));
  const bridged = payOnOf(st) !== fromKey;

  if (st.stage === "bridging") {
    const p = await relay.status(st.relay!);
    if (p === "pending") return { kind: "wait", note: `The payment is on its way to ${payDef.name}.` };
    if (p === "refunded") {
      await save({ ...st, stage: "void" });
      return { kind: "refund", lost: 0n, note: "Relay returned the bridge." };
    }
    st = { ...st, stage: "ready" };
    await save(st);
  }

  if (st.stage === "ready") {
    // The money is on the paying chain. Pay only an invoice that is still waiting; an expired one keeps it there.
    const inv = await bitrefill.invoice(st.invoice);
    const seen = String(inv.payment?.status ?? "").toLowerCase();
    if (seen && seen !== "unpaid" && seen !== "expired") {
      // Bitrefill already saw a payment: the agent paid it and stopped before writing that down.
      st = { ...st, stage: "paid" };
      await save(st);
    } else if (!bitrefill.payable(inv)) {
      if (!bridged) {
        await save({ ...st, stage: "void" });
        return { kind: "refund", lost: 0n, note: "Bitrefill's invoice expired before it was paid." };
      }
      st = { ...st, stage: "refunding" };
      await save(st);
    } else {
      st = await payInvoice(st);
    }
  }

  if (st.stage === "paid") {
    const phase = await bitrefillPhase(st.invoice);
    if (phase === "pending") return { kind: "wait", note: "Bitrefill has the payment and is delivering." };
    if (phase === "delivered") {
      await save({ ...st, stage: "done" });
      return { kind: "delivered", cost: BigInt(st.cost) };
    }
    st = { ...st, stage: "refunding" };
    await save(st);
  }

  if (st.stage === "refunding") {
    // Paid invoices come back only once Bitrefill says so. The wallet balance alone proves nothing:
    // other drives' money sits in it too.
    if (st.payTx && !invoiceRefunded(await bitrefill.invoice(st.invoice))) return { kind: "wait", note: "Waiting for Bitrefill's refund." };
    const c = clientsFor(payDef);
    const have = (await c.pub.readContract({ address: usdc.address, abi: erc20Abi, functionName: "balanceOf", args: [account.address] })) as bigint;
    if (have < BigInt(st.amount)) return { kind: "wait", note: `Waiting for Bitrefill's refund to reach ${payDef.name}.` };
    if (!bridged) {
      await save({ ...st, stage: "void" });
      return { kind: "refund", lost: 0n, note: "Bitrefill refunded it." };
    }
    const from = usdcOn(fromKey).def;
    const rq = await relay.quote({ fromChain: payDef.viem.id, toChain: from.viem.id, fromToken: usdc.address, toToken: st.coin, amount: BigInt(st.amount), trade: "EXACT_INPUT" });
    st = { ...st, stage: "returning", backRelay: rq.requestId, back: rq.amountOut.toString() };
    await save(st);
    try {
      await relay.send(rq, senderOn(payDef), async () => {});
    } catch (e) {
      if (e instanceof relay.RelayError) {
        await save({ ...st, stage: "refunding" });
        return { kind: "wait", note: (e as Error).message };
      }
      throw e;
    }
  }

  if (st.stage === "returning") {
    const p = await relay.status(st.backRelay!);
    if (p === "pending") return { kind: "wait", note: "The refund is on its way back." };
    if (p === "refunded") {
      await save({ ...st, stage: "refunding" });
      return { kind: "wait", note: "The return bridge was refunded; trying again." };
    }
    const cost = BigInt(st.cost);
    const back = BigInt(st.back ?? "0");
    await save({ ...st, stage: "void" });
    return { kind: "refund", lost: cost > back ? cost - back : 0n, note: "Bitrefill refunded it and the money is back." };
  }
  return { kind: "wait" };
}

/** The second source for a bill, or why there is none. */
export async function secondSourceFor(bill: Bill, source: SecondSource = bitrefillSource): Promise<{ source: SecondSource; target: TopUpTarget } | { why: string }> {
  const target = topUpTargetOf(bill);
  if (!target) return { why: "Only AbaPay pays this kind of bill." };
  const why = await source.unavailable().catch((e: Error) => e.message);
  if (why) return { why };
  return { source, target };
}
