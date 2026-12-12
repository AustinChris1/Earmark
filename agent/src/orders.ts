import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { requireCelo } from "./chains.js";
import { encodeFunctionData, formatUnits, getAddress, isAddress, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { account, contributeFromAgent, pastDeadline, publicClient, readDrive, refundFromAgent } from "./chain.js";
import { tokenByAddress, type TokenInfo } from "./config.js";
import {
  activeOrders,
  claimOrderPayment,
  dropOrderPayment,
  getDrive,
  getOrder,
  getRepeat,
  insertOrder,
  openOrderFor,
  orderByToken,
  orderPayments,
  paidByMember,
  pendingOrderCount,
  setOrder,
  setOrderPayment,
  setOrderTerms,
  sharesFor,
  unfinishedOrderPayments,
  type OrderPaymentRow,
  type OrderRow,
  type RepeatRow,
} from "./db.js";
import { driveCode } from "./driveCode.js";
import { periodOf } from "./recurring.js";
import { ALTANA_APP_CODE } from "./round.js";

/**
 * Standing orders for any member: "pay my share of this monthly collection from my wallet, every month".
 *
 * The member's money stays in their own Altana wallet, a smart wallet behind a passkey on their phone.
 * On the website they grant Earmark a session key that can do one thing: transfer one coin, up to a
 * monthly cap, until a set date. The cap and the date are enforced by the wallet on chain, not by
 * Earmark. Each month, once the collection's drive is open, Earmark uses the key to move the member's
 * share to its agent and forwards it into the drive with contribute(), credited to the member, so it
 * lands at the drive's locked destination like any other payment. If the drive cannot take it, it goes
 * back to the member's wallet.
 *
 * Earmark keeps one session key per order, encrypted with ORDER_KEY_SECRET, and wipes it when the order
 * stops. The member can also revoke the key on chain with their passkey at any time. Without
 * ORDER_KEY_SECRET the feature is off.
 */

const TICK_MS = 10 * 60 * 1000;
/** The coins a session can pay in: Altana's relay takes its fee in them on Celo. */
export const ORDER_COINS = ["USDT", "USDC"] as const;
/** The most one order may pay in a month, in dollars. A cap on what a leaked key could ever move. */
export const MAX_MONTHLY = 500;
/** How long a grant lasts. The member sets up again after that. */
export const ORDER_MONTHS = 12;
const PENDING_PER_COLLECTION = 30;

// --- The session key, encrypted at rest -------------------------------------------------------------

function secretKey(): Buffer {
  const s = process.env.ORDER_KEY_SECRET;
  if (!s || s.length < 32) throw new Error("Standing orders are not switched on here.");
  return createHash("sha256").update(s).digest();
}

export const ordersEnabled = () => (process.env.ORDER_KEY_SECRET?.length ?? 0) >= 32;

/** AES-256-GCM: iv, tag and ciphertext, base64. Exported for tests. */
export function sealKey(key: Hex): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secretKey(), iv);
  const body = Buffer.concat([c.update(key, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

export function openKey(sealed: string): Hex {
  const raw = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", secretKey(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8") as Hex;
}

/** SEC1 uncompressed public key of a secp256k1 private key, the form Altana registers. */
export function publicKeyOf(key: Hex): Hex {
  return privateKeyToAccount(key).publicKey;
}

// --- What the member grants ---------------------------------------------------------------------------

/** Room on top of the share for the relay's fee, which a session pays out of the same cap. Exported for tests. */
export function capFor(amount: bigint, decimals: number): bigint {
  // A relay fee on Celo is cents. Half a coin, or 1% on large amounts, covers it with little to spare.
  const hundredth = amount / 100n;
  const half = parseUnits("0.5", decimals);
  return amount + (hundredth > half ? hundredth : half);
}

/** The permissions the wallet enforces: transfers of one coin, up to the cap per calendar month. */
export function permissionsFor(o: Pick<OrderRow, "coin" | "cap">) {
  return {
    calls: [{ to: o.coin as Address, signature: "transfer(address,uint256)" }],
    spend: [{ token: o.coin as Address, limit: o.cap, period: "month" as const }],
  };
}

export function orderCoin(token: string): TokenInfo | null {
  const t = tokenByAddress(token);
  return t && (ORDER_COINS as readonly string[]).includes(t.symbol) ? t : null;
}

export const orderLink = (base: string, o: Pick<OrderRow, "token">) => `${base}/order/${o.token}`;

// --- Telling the member and the group -------------------------------------------------------------------

export type OrderEvent =
  | { kind: "active"; order: OrderRow }
  | { kind: "paid"; order: OrderRow; driveId: number; amount: bigint; tx: Hex }
  | { kind: "failed"; order: OrderRow; driveId: number; reason: string }
  | { kind: "stopped"; order: OrderRow; reason: string };
let tell: (e: OrderEvent) => Promise<void> = async () => {};
export function onOrderEvents(fn: typeof tell) {
  tell = fn;
}

// --- Setting one up -------------------------------------------------------------------------------------------

async function collectionCoin(r: RepeatRow): Promise<TokenInfo> {
  const d = await getDrive(r.last_drive);
  const token = d?.token ?? (await readDrive(BigInt(r.last_drive))).token;
  const coin = orderCoin(token);
  if (!coin) throw new Error(`Standing orders pay in ${ORDER_COINS.join(" or ")}, and this collection is in another coin.`);
  return coin;
}

/** A member's share in the collection's latest drive, if one was set. */
async function shareOf(r: RepeatRow, tgId: string | null): Promise<bigint> {
  if (!tgId) return 0n;
  const s = (await sharesFor(r.last_drive)).find((x) => x.tg_id === tgId);
  return s ? BigInt(s.amount) : 0n;
}

/**
 * Starts an order and returns its private link. The amount is the member's share when they have one; the
 * member can change it on the page before granting. From Telegram the member's own id comes with it, so
 * payments count as their share; from the website a name is enough.
 */
export async function startOrder(repeatId: number, who: { tgId: string | null; name: string; chatId?: string }): Promise<OrderRow> {
  if (!ordersEnabled()) throw new Error("Standing orders are not switched on here yet.");
  const r = await getRepeat(repeatId);
  if (!r || r.stopped_at) throw new Error("That monthly collection has stopped.");
  requireCelo(r.source_drive, "Paying a share automatically");
  const name = who.name.replace(/[:\n\r]/g, " ").trim().slice(0, 30);
  if (name.length < 2) throw new Error("Give a name the group will recognise.");
  if (who.tgId) {
    const open = await openOrderFor(repeatId, who.tgId);
    if (open) return open;
  }
  if ((await pendingOrderCount(repeatId)) >= PENDING_PER_COLLECTION) throw new Error("Too many standing orders are being set up for this collection. Try again later.");
  const coin = await collectionCoin(r);
  const amount = await shareOf(r, who.tgId);
  const key = generatePrivateKey();
  const id = await insertOrder({
    token: randomBytes(18).toString("base64url"),
    repeat_id: r.id,
    chat_id: who.chatId ?? r.chat_id,
    tg_id: who.tgId,
    name,
    coin: coin.address,
    amount: amount.toString(),
    cap: capFor(amount, coin.decimals).toString(),
    expiry: 0,
    public_key: publicKeyOf(key),
    key_enc: sealKey(key),
  });
  return (await getOrder(id))!;
}

/** The member chose the amount and made their wallet: fix what the grant will say. */
export async function prepareOrder(token: string, wallet: string, amountText: string): Promise<OrderRow> {
  const o = await orderByToken(token);
  if (!o) throw new Error("That link is not a standing order.");
  if (o.status !== "pending") throw new Error("This standing order is already set up.");
  if (!isAddress(wallet)) throw new Error("That is not a wallet address.");
  const coin = tokenByAddress(o.coin)!;
  if (!/^\d+(\.\d+)?$/.test(amountText.trim())) throw new Error("Give the monthly amount as a number, like 25.");
  const amount = parseUnits(amountText.trim(), coin.decimals);
  if (amount <= 0n) throw new Error("The monthly amount must be more than zero.");
  if (amount > parseUnits(String(MAX_MONTHLY), coin.decimals)) throw new Error(`A standing order pays at most ${MAX_MONTHLY} ${coin.symbol} a month.`);
  const expiry = Math.floor(Date.now() / 1000) + ORDER_MONTHS * 31 * 86400;
  await setOrder(o.id, { wallet: getAddress(wallet), note: null });
  await setOrderTerms(o.id, amount.toString(), capFor(amount, coin.decimals).toString(), expiry);
  return (await getOrder(o.id))!;
}

const sdk = () => import("@altananetwork/sdk");

/** After the member granted in the browser: check the wallet really holds the key, then switch it on. */
export async function confirmGrant(token: string): Promise<OrderRow> {
  const o = await orderByToken(token);
  if (!o) throw new Error("That link is not a standing order.");
  if (o.status !== "pending") return o;
  if (!o.wallet || !o.expiry) throw new Error("Choose the amount and make your wallet first.");
  const a = await sdk();
  const held = await a.accountHasKey(publicClient as never, o.wallet as Address, a.keyHashForSessionOrKey(o.public_key as Hex));
  if (!held) throw new Error("Your wallet does not hold Earmark's key yet. If you just approved it, wait a few seconds and try again.");
  await setOrder(o.id, { status: "active", granted_at: Math.floor(Date.now() / 1000), note: null });
  const fresh = (await getOrder(o.id))!;
  await tell({ kind: "active", order: fresh }).catch(console.error);
  // Pay this month's drive straight away if it is open and the share is not paid yet.
  void runOrder(fresh).catch((e) => console.error(`order ${o.id}:`, (e as Error).message));
  return fresh;
}

/** Pause, resume or stop. Stopping wipes the key, so Earmark can never use the session again. */
const MEMBER_STOP = "Stopped by the member.";
export async function changeOrder(o: OrderRow, action: "pause" | "resume" | "stop", reason = MEMBER_STOP): Promise<OrderRow> {
  if (o.status === "stopped") throw new Error("This standing order has already stopped.");
  if (action === "stop") {
    await setOrder(o.id, { status: "stopped", stopped_at: Math.floor(Date.now() / 1000), key_enc: null, note: reason });
    const fresh = (await getOrder(o.id))!;
    // The member who stopped it already sees that; Earmark tells them only when it stopped it itself.
    if (o.status !== "pending" && reason !== MEMBER_STOP) await tell({ kind: "stopped", order: fresh, reason }).catch(console.error);
    return fresh;
  }
  if (o.status === "pending") throw new Error("Finish setting it up first.");
  await setOrder(o.id, { status: action === "pause" ? "paused" : "active" });
  return (await getOrder(o.id))!;
}

/** From Telegram: only the member it belongs to. */
export async function changeOrderFromChat(orderId: number, tgId: string, action: "pause" | "resume" | "stop") {
  const o = await getOrder(orderId);
  if (!o || o.tg_id !== tgId) throw new Error("Only the member it belongs to can change a standing order.");
  return changeOrder(o, action);
}

// --- Paying ----------------------------------------------------------------------------------------------------

const ERC20 = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

/** Moves `amount` from the member's wallet to the agent with the session key. */
async function pull(o: OrderRow, amount: bigint): Promise<Hex> {
  if (!o.key_enc || !o.wallet) throw new Error("The order has no key.");
  const a = await sdk();
  const client = a.createClient({ chains: [a.CELO], appCode: [...ALTANA_APP_CODE], agentIdentity: false });
  const session = a.deserializeSession(
    {
      walletAddress: o.wallet as Address,
      publicKey: o.public_key as Hex,
      permissions: permissionsFor(o),
      expiry: o.expiry,
    },
    a.signerFromPrivateKey(openKey(o.key_enc)),
  );
  const result = await client.execute({
    session,
    chainId: 42220,
    feeToken: o.coin as Address,
    calls: [{ to: o.coin as Address, data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [account.address, amount] }) }],
  });
  if (result.status !== "CONFIRMED" || !result.transactionHash) throw new Error("The wallet did not send the payment.");
  return result.transactionHash;
}

/** How much this month: the share (or the order's amount), less what the member paid already, inside what the drive still needs. Exported for tests. */
export function amountDue(want: bigint, alreadyPaid: bigint, target: bigint, raised: bigint): bigint {
  let due = want - alreadyPaid;
  if (target > 0n) {
    const room = target - raised;
    if (room < due) due = room;
  }
  return due > 0n ? due : 0n;
}

const memoOf = (o: OrderRow) => (o.tg_id ? `tg:${o.tg_id}:${o.name}` : o.name);

/** Forwards pulled money into the drive, or sends it back to the member if the drive cannot take it. */
async function finish(o: OrderRow, p: OrderPaymentRow) {
  const amount = BigInt(p.amount);
  // A forward or refund already sent before a restart: settle on its receipt, never send a second one.
  const sent = (p.pay_tx ?? p.refund_tx) as Hex | null;
  if (sent) {
    const receipt = await publicClient.getTransactionReceipt({ hash: sent }).catch(() => null);
    if (!receipt) return; // not mined yet, or unknown: look again next tick
    if (receipt.status === "success") {
      await setOrderPayment(o.id, p.period, p.pay_tx ? { status: "paid", error: null } : { status: "refunded" });
      if (p.pay_tx) await tell({ kind: "paid", order: o, driveId: p.drive_id, amount, tx: sent }).catch(console.error);
      return;
    }
    await setOrderPayment(o.id, p.period, { pay_tx: null, refund_tx: null });
  }
  const d = await readDrive(BigInt(p.drive_id));
  const fits = !d.closed && !pastDeadline(d) && (d.target === 0n || d.raised + amount <= d.target);
  if (fits) {
    const tx = await contributeFromAgent(BigInt(p.drive_id), o.coin as Address, amount, memoOf(o), {
      onSent: (h) => setOrderPayment(o.id, p.period, { pay_tx: h }),
    });
    await setOrderPayment(o.id, p.period, { status: "paid", pay_tx: tx, error: null });
    await tell({ kind: "paid", order: o, driveId: p.drive_id, amount, tx }).catch(console.error);
    return;
  }
  const tx = await refundFromAgent(o.coin as Address, o.wallet as Address, amount, {
    onSent: (h) => setOrderPayment(o.id, p.period, { refund_tx: h }),
  });
  await setOrderPayment(o.id, p.period, { status: "refunded", refund_tx: tx, error: "The drive was full or closed, so the money went back to the wallet." });
}

/** This month's payment for one order, if the collection's drive for this month is open and the share is due. */
export async function runOrder(o: OrderRow): Promise<string> {
  if (o.status !== "active") return "not active";
  const now = Math.floor(Date.now() / 1000);
  if (o.expiry && now >= o.expiry) {
    await changeOrder(o, "stop", "The grant ran out. Set it up again to keep paying.");
    return "expired";
  }
  const r = await getRepeat(o.repeat_id);
  if (!r || r.stopped_at) {
    await changeOrder(o, "stop", "The monthly collection stopped.");
    return "collection stopped";
  }
  const period = periodOf(new Date());
  if (r.last_period !== period) return "this month's drive is not open yet";
  const driveId = r.last_drive;
  const d = await readDrive(BigInt(driveId));
  if (d.closed) return "drive closed";
  const already = o.tg_id ? await paidByMember(driveId, o.tg_id) : 0n;
  const due = amountDue(BigInt(o.amount), already, d.target, d.raised);
  if (due === 0n) return "nothing due";
  if (!(await claimOrderPayment({ order_id: o.id, period, drive_id: driveId, amount: due.toString() }))) return "already handled this month";

  let pulled: Hex;
  try {
    pulled = await pull(o, due);
  } catch (e) {
    // Nothing moved, so the month stays open and is tried again next tick, in case the member tops up.
    // They hear about it once per reason, not every ten minutes.
    const reason = friendly((e as Error).message);
    await dropOrderPayment(o.id, period);
    if (o.note !== reason) {
      await setOrder(o.id, { note: reason });
      await tell({ kind: "failed", order: o, driveId, reason }).catch(console.error);
    }
    return `failed: ${reason}`;
  }
  await setOrderPayment(o.id, period, { status: "pulled", pull_tx: pulled });
  if (o.note) await setOrder(o.id, { note: null });
  const row = (await orderPayments(o.id)).find((x) => x.period === period)!;
  await finish(o, row);
  return `paid ${driveCode(driveId)}`;
}

/** The relay's wording, turned into what the member can act on. */
function friendly(reason: string): string {
  if (/spend|limit|cap/i.test(reason)) return "it would go over the monthly cap you granted";
  if (/balance|insufficient|funds|shortfall/i.test(reason)) return "your wallet does not hold enough";
  if (/revoked|key ?does ?not ?exist|unauthori[sz]ed|expired/i.test(reason)) return "the key was revoked or ran out";
  return reason.slice(0, 160);
}

async function tick() {
  if (!ordersEnabled()) return;
  // Money already pulled always finishes first: into the drive, or back to the member.
  for (const p of await unfinishedOrderPayments()) {
    const o = await getOrder(p.order_id);
    if (!o) continue;
    await finish(o, p).catch((e) => console.error(`order ${o.id} ${p.period}:`, (e as Error).message));
  }
  for (const o of await activeOrders()) await runOrder(o).catch((e) => console.error(`order ${o.id}:`, (e as Error).message));
}

let started = false;
export function startOrders() {
  if (started) return;
  started = true;
  setTimeout(() => void tick().catch(console.error), 60_000);
  setInterval(() => void tick().catch(console.error), TICK_MS);
}

// --- What the website shows --------------------------------------------------------------------------------

/** The order for its page: never the key. */
export async function orderView(o: OrderRow) {
  const coin = tokenByAddress(o.coin)!;
  const r = await getRepeat(o.repeat_id);
  const fmt = (v: string | bigint) => formatUnits(BigInt(v), coin.decimals);
  return {
    status: o.status,
    name: o.name,
    fromTelegram: !!o.tg_id,
    collection: r ? { label: r.label, day: r.day, drive: driveCode(r.last_drive) } : null,
    coin: { symbol: coin.symbol, address: coin.address, decimals: coin.decimals },
    amount: fmt(o.amount),
    cap: fmt(o.cap),
    maxMonthly: MAX_MONTHLY,
    expiry: o.expiry,
    wallet: o.wallet,
    agent: account.address,
    sessionPublicKey: o.public_key,
    permissions: { calls: permissionsFor(o).calls, spend: [{ token: o.coin, limit: o.cap, period: "month" }] },
    note: o.note,
    payments: (await orderPayments(o.id)).map((p) => ({
      period: p.period,
      drive: driveCode(p.drive_id),
      amount: fmt(p.amount),
      status: p.status,
      pullTx: p.pull_tx,
      payTx: p.pay_tx,
      refundTx: p.refund_tx,
      error: p.error,
    })),
  };
}
