import type { Address, Hex } from "viem";
import type { Bill, BillResult } from "./abapay.js";
import type { TokenInfo } from "./config.js";
import { fmt } from "./format.js";

/**
 * Bill drives. The group collects the bill's price into the Earmark agent wallet, and when the drive
 * fills, the agent pays the provider itself through AbaPay and posts the electricity token or the
 * airtime receipt in the chat. Unlike an ordinary drive the money waits in the agent wallet until the
 * bill is paid; every path out of here ends with the bill paid or the money back with the people
 * who sent it.
 */

/** Headroom on the quoted price so a small move in AbaPay's rate does not stall a full drive. */
export const BILL_HEADROOM_BPS = 200n;

export function billTarget(quoted: bigint): bigint {
  return quoted + (quoted * BILL_HEADROOM_BPS + 9_999n) / 10_000n;
}

/**
 * The chat line after a paid bill. The drive collects a little over the quote, and the spare
 * goes back, but a spare that prints as 0 is not announced.
 */
export function unusedLine(refunds: { amount: bigint }[], token: TokenInfo): string {
  const amount = refunds.reduce((a, x) => a + x.amount, 0n);
  const people = refunds.filter((r) => r.amount > 0n).length;
  if (people === 0 || amount <= 0n) return "";
  const shown = fmt(amount, token);
  if (shown.startsWith("0 ")) return "";
  return `\nUnused ${shown} went back to ${people} ${people === 1 ? "person" : "people"}.`;
}

/** "45000000000" -> "4500•••0000", enough for the group to recognise its meter, not to copy it. */
export function maskNumber(n: string): string {
  return n.length <= 8 ? n : `${n.slice(0, 4)}•••${n.slice(-4)}`;
}

export type Share = { payer: Address; amount: bigint };

/**
 * Splits `pool` back across the people who paid, in proportion to what each paid. Rounding dust
 * goes to the largest payer so the shares add up to the pool exactly. Payments the agent itself made
 * (forwarded x402 contributions) are left out: the agent cannot refund itself.
 */
export function proRata(payments: Share[], pool: bigint, agent: Address): Share[] {
  const byPayer = new Map<string, Share>();
  for (const p of payments) {
    if (p.payer.toLowerCase() === agent.toLowerCase()) continue;
    const key = p.payer.toLowerCase();
    const prev = byPayer.get(key);
    byPayer.set(key, { payer: p.payer, amount: (prev?.amount ?? 0n) + p.amount });
  }
  const shares = [...byPayer.values()];
  const total = shares.reduce((a, s) => a + s.amount, 0n);
  if (total === 0n || pool === 0n) return [];
  const out = shares.map((s) => ({ payer: s.payer, amount: (pool * s.amount) / total }));
  const dust = pool - out.reduce((a, s) => a + s.amount, 0n);
  if (dust > 0n) {
    const biggest = out.reduce((m, s, i) => (s.amount > out[m].amount ? i : m), 0);
    out[biggest].amount += dust;
  }
  return out.filter((s) => s.amount > 0n);
}

export type BillDeps = {
  agent: Address;
  token: Address;
  pay(bill: Bill, max: bigint): Promise<BillResult>;
  refund(to: Address, amount: bigint): Promise<Hex>;
  /**
   * After a bill was not delivered, where the money is: still here because AbaPay never used the
   * signed authorisation ("intact"), back because AbaPay refunded it ("returned"), or out with
   * AbaPay ("waiting"). The wallet balance cannot answer this: other drives' money sits in it too.
   */
  afterFailure(result: BillResult): Promise<"intact" | "returned" | "waiting">;
  setStatus(driveId: number, status: string, fields?: Record<string, string>): Promise<void>;
  /**
   * A second source for a top-up, tried only while the whole pool is provably still here: AbaPay
   * refused before anything was signed, or did not deliver and its money never left or came back.
   * Null when there is none to try. See topups.ts.
   */
  second?(bill: Bill, max: bigint): Promise<BillResult | null>;
};

export type BillOutcome =
  | { status: "paid"; result: BillResult; refunds: { payer: Address; amount: bigint; tx: Hex }[] }
  | { status: "refunded"; reason: string; refunds: { payer: Address; amount: bigint; tx: Hex }[] }
  | { status: "awaiting_refund"; reason: string }
  | { status: "vending"; reason: string };

/** Pays a full bill drive, then returns any change; on failure returns the whole pool. */
export async function settleBill(driveId: number, bill: Bill, raised: bigint, payments: Share[], deps: BillDeps): Promise<BillOutcome> {
  await deps.setStatus(driveId, "paying");

  const giveBack = (pool: bigint) => returnShares(payments, pool, deps);

  let result: BillResult;
  try {
    result = await deps.pay(bill, raised);
  } catch (e) {
    // Nothing was signed (a price or coin check refused it), so the whole pool is still here.
    const reason = (e as Error).message;
    const other = await trySecond(driveId, bill, raised, reason, deps);
    if (other) return finished(driveId, null, other, raised, giveBack, deps);
    const refunds = await giveBack(raised);
    await deps.setStatus(driveId, "refunded", { note: reason });
    return { status: "refunded", reason, refunds };
  }
  return finished(driveId, bill, result, raised, giveBack, deps);
}

/** Tries the second source; null when there is none or it could not sell this one. */
async function trySecond(driveId: number, bill: Bill, raised: bigint, firstReason: string, deps: BillDeps): Promise<BillResult | null> {
  if (!deps.second) return null;
  try {
    return await deps.second(bill, raised);
  } catch (e) {
    console.error(`bill drive ${driveId}: second source after "${firstReason}":`, (e as Error).message);
    return null;
  }
}

const via = (r: BillResult) => (r.requestId?.startsWith("bitrefill:") ? "Bitrefill" : "AbaPay");

/** What happened, told and recorded. `current` is the bill when AbaPay sold it, null for the second source. */
async function finished(
  driveId: number,
  current: Bill | null,
  result: BillResult,
  raised: bigint,
  giveBack: (pool: bigint) => Promise<{ payer: Address; amount: bigint; tx: Hex }[]>,
  deps: BillDeps,
): Promise<BillOutcome> {
  if (result.ok) {
    const change = raised - result.quote.amount;
    const refunds = change > 0n ? await giveBack(change) : [];
    await deps.setStatus(driveId, "paid", {
      paid_amount: result.quote.amount.toString(),
      settle_tx: result.settleTx ?? "",
      purchased_code: result.purchasedCode ?? "",
      units: result.units ?? "",
      request_id: result.requestId ?? "",
    });
    return { status: "paid", result, refunds };
  }

  // Money has moved and the provider is still delivering. Refunding now would pay people with other
  // drives' coins, and buying again would buy the bill a second time.
  if (result.status === "PROCESSING") {
    const reason = `${via(result)} has the payment and is still delivering the bill.`;
    await deps.setStatus(driveId, "vending", {
      note: reason,
      paid_amount: result.quote.amount.toString(),
      settle_tx: result.settleTx ?? "",
      request_id: result.requestId ?? "",
      purchased_code: result.purchasedCode ?? "",
      units: result.units ?? "",
      auth: result.authorization ? JSON.stringify(result.authorization) : "",
    });
    return { status: "vending", reason };
  }

  // Not delivered. People are paid back only once the money is provably here, never out of other
  // drives' money while AbaPay still has it. A second source was paid from its own balance, so a
  // failure there leaves the pool untouched.
  const reason = `${via(result)} could not deliver the bill (${result.status}).`;
  if (!current) {
    const refunds = await giveBack(raised);
    await deps.setStatus(driveId, "refunded", { note: reason, request_id: result.requestId ?? "" });
    return { status: "refunded", reason, refunds };
  }
  const where = await deps.afterFailure(result);
  if (where !== "waiting") {
    const other = await trySecond(driveId, current, raised, reason, deps);
    if (other) return finished(driveId, null, other, raised, giveBack, deps);
  }
  if (where === "waiting") {
    await deps.setStatus(driveId, "awaiting_refund", {
      note: `${reason} Waiting on AbaPay's refund before paying people back.`,
      paid_amount: result.quote.amount.toString(),
      settle_tx: result.settleTx ?? "",
      request_id: result.requestId ?? "",
      auth: result.authorization ? JSON.stringify(result.authorization) : "",
    });
    return { status: "awaiting_refund", reason };
  }
  const refunds = await giveBack(raised);
  await deps.setStatus(driveId, "refunded", { note: reason, request_id: result.requestId ?? "" });
  return { status: "refunded", reason, refunds };
}

/** Pays `pool` back across the people who paid, in proportion. */
export async function returnShares(payments: Share[], pool: bigint, deps: Pick<BillDeps, "agent" | "refund">) {
  const refunds: { payer: Address; amount: bigint; tx: Hex }[] = [];
  for (const s of proRata(payments, pool, deps.agent)) {
    refunds.push({ ...s, tx: await deps.refund(s.payer, s.amount) });
  }
  return refunds;
}
