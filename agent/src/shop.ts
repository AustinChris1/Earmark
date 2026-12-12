import { formatUnits, parseUnits, verifyMessage, type Address, type Hex } from "viem";
import * as bitrefill from "./bitrefill.js";
import { account, readDrive, refundOnChain } from "./chain.js";
import { chainOfDrive, liveChain, tokenOn, type ChainDef, type ChainKey } from "./chains.js";
import { env } from "./config.js";
import { getDrive, getPurchase, insertPurchase, purchasesWithStatus, repeatForDrive, setPurchaseStatus, type PurchaseRow } from "./db.js";
import { realPayments } from "./billService.js";
import { maskNumber, returnShares } from "./bills.js";
import { advanceBitrefill, gasReady, payBitrefill, payRoute } from "./topups.js";

/**
 * Buy something together, on any chain Earmark is live on: a phone top-up or data bundle in 150+
 * countries, or a gift card for a shop (Bolt, Spar, Filmhouse in Nigeria; Uber, Target, Airbnb in the
 * US; hundreds more). The group pays USDC into a drive locked to Earmark's wallet on the chain it picked;
 * when the drive is full, Earmark buys the item from Bitrefill with that money and nothing else.
 *
 * Bitrefill takes USDC on Base, Arbitrum and Polygon, so a drive there pays it directly. A drive on Celo
 * or Optimism is bridged to Base through Relay first, in about a second. Whatever is not spent goes back
 * to the people who paid, on the same chain; if the purchase fails, everyone is paid back.
 *
 * A gift card's code is shown only to whoever opened the drive: in a private Telegram alert, to the
 * wallet that signs for it on the website, or to the Self agent that opened it.
 */

export const SHOP = {
  /** The biggest purchase one drive may make, in dollars. */
  maxUsd: 500,
  /** Headroom on Bitrefill's price, for the dollar rate moving while the drive fills. Returned if unused. */
  headroom: 0.05,
};

export type ShopKind = "topup" | "gift";

export const kindOf = (op: Pick<bitrefill.Operator, "phone">): ShopKind => (op.phone ? "topup" : "gift");

/** Calling codes for the countries people pick most, so a local number like 0803… works. */
const CALLING: Record<string, string> = {
  NG: "234", GH: "233", KE: "254", ZA: "27", UG: "256", TZ: "255", RW: "250", CM: "237", SN: "221", CI: "225",
  EG: "20", MA: "212", ET: "251", ZM: "260", ZW: "263", US: "1", CA: "1", GB: "44", IE: "353", DE: "49",
  FR: "33", ES: "34", IT: "39", NL: "31", IN: "91", PK: "92", BD: "880", PH: "63", ID: "62", VN: "84",
  MX: "52", BR: "55", AR: "54", CO: "57", PE: "51", CL: "56", AE: "971", SA: "966", TR: "90",
};

/**
 * A phone number in the international digits Bitrefill wants, or null. "+234 803…" works anywhere; a
 * local "0803…" works for the countries in CALLING. Exported for tests.
 */
export function normalPhone(country: string, raw: string): string | null {
  const t = raw.replace(/[\s().-]/g, "");
  const cc = CALLING[country.toUpperCase()];
  let digits: string;
  if (/^\+\d+$/.test(t)) digits = t.slice(1);
  else if (/^00\d+$/.test(t)) digits = t.slice(2);
  else if (!/^\d+$/.test(t)) return null;
  else if (cc && t.startsWith(cc) && t.length > cc.length + 6) digits = t;
  else if (cc && t.startsWith("0")) digits = cc + t.slice(1);
  else if (cc && t.length >= 7 && t.length <= 10) digits = cc + t;
  else return null;
  if (cc && !digits.startsWith(cc)) return null;
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

/** The calling code for a country, when Earmark knows it: "234" for Nigeria. */
export const callingCode = (country: string): string | undefined => CALLING[country.toUpperCase()];

/** "+234 806•••9424": enough for the group to recognise the phone, not to copy it. */
export const maskPhone = (digits: string) => `+${maskNumber(digits)}`;

/** A face value with its currency: "₦500", "$25", "2,000 KES". */
export function faceValue(value: number, currency: string): string {
  const n = value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (currency === "NGN") return `₦${n}`;
  if (currency === "USD") return `$${n}`;
  if (currency === "GBP") return `£${n}`;
  if (currency === "EUR") return `€${n}`;
  return `${n} ${currency}`;
}

export type CatalogueItem = {
  id: string;
  name: string;
  brand: string;
  kind: ShopKind;
  currency: string;
  image: string | null;
  categories: string[];
  range: { min: number; max: number; step: number } | null;
  packages: { value: number; label: string }[];
};

const catCache = new Map<string, { at: number; items: CatalogueItem[] }>();

/** What a country sells through Earmark, popular first. Cached ten minutes per country. */
export async function shopCatalogue(country: string): Promise<CatalogueItem[]> {
  const cc = country.toUpperCase();
  const hit = catCache.get(cc);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.items;
  const items = (await bitrefill.catalogue(cc)).map((o) => ({
    id: o.id,
    name: o.name,
    brand: o.brand,
    kind: kindOf(o),
    currency: o.currency,
    image: o.image,
    categories: o.categories,
    range: o.range,
    packages: o.packages.map((k) => ({ value: k.value, label: k.label })).sort((a, b) => a.value - b.value),
  }));
  catCache.set(cc, { at: Date.now(), items });
  return items;
}

/** What one item costs in dollars right now, from Bitrefill's catalogue and its own dollar rate. */
export async function priceItem(productId: string, value: number) {
  const op = await bitrefill.operator(productId);
  if (!op.phone && op.categories.some((c) => c === "bill" || c === "esim")) throw new Error("Earmark does not sell that through Bitrefill.");
  const q = bitrefill.priceFor(op, value);
  if (q.value !== value) throw new Error(`${op.name} does not sell exactly ${faceValue(value, op.currency)}.`);
  const usd = q.price / (await bitrefill.satsPerUsd());
  if (!(usd > 0)) throw new Error("Bitrefill gave no price for that.");
  return { op, q, usd, kind: kindOf(op) };
}

/** What the drive collects for an item worth `usd`, in USDC's smallest units. Exported for tests. */
export function shopTarget(usd: number, chain: ChainKey): bigint {
  const fee = payRoute(chain).bridge ? 0.15 : 0.05;
  const cents = Math.ceil((usd * (1 + SHOP.headroom) + fee) * 100);
  return parseUnits((cents / 100).toFixed(2), 6);
}

/** The live chain a purchase opens on, with its USDC. */
export function shopChain(key: string | undefined): { def: ChainDef; usdc: NonNullable<ReturnType<typeof tokenOn>> } {
  const def = liveChain(key || "celo");
  const usdc = def && tokenOn(def, "USDC");
  if (!def || !usdc) throw new Error("Pick a chain Earmark is live on.");
  return { def, usdc };
}

/** Null when Earmark can buy through Bitrefill from `chain` now, otherwise why not. */
export async function shopUnavailable(chain: ChainKey): Promise<string | null> {
  if (env.BITREFILL_SPEND !== "1") return "Buying through Bitrefill is switched off right now.";
  if (!bitrefill.enabled()) return "Bitrefill is not set up on this server.";
  const from = liveChain(chain);
  if (!from) return `Earmark is not live on ${chain}.`;
  const payOn = liveChain(payRoute(chain).payOn);
  if (!payOn) return "Earmark is not live on Base, where this would be paid.";
  for (const def of new Set([from, payOn])) {
    if (!(await gasReady(def).catch(() => false))) return `Earmark is short of gas on ${def.name}. Try another chain.`;
  }
  return null;
}

export type ShopRequest = { product: string; value: number; phone?: string; chain?: string };

/** Prices a purchase and says what the drive will be. Touches no chain. */
export async function quoteShop(r: ShopRequest) {
  const { def, usdc } = shopChain(r.chain);
  const value = Number(r.value);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Give the amount to buy, in the item's own currency.");
  const { op, q, usd, kind } = await priceItem(String(r.product ?? ""), value);
  let phone: string | null = null;
  if (kind === "topup") {
    phone = normalPhone(op.country, String(r.phone ?? ""));
    if (!phone) throw new Error(`Give the phone number to top up, like +${CALLING[op.country] ?? "…"} and the number.`);
  }
  if (usd > SHOP.maxUsd) throw new Error(`One drive can buy up to $${SHOP.maxUsd}. That costs about $${usd.toFixed(2)}.`);
  const target = shopTarget(usd, def.key);
  const what = `${op.brand} ${faceValue(q.value, op.currency)}`;
  const label = (kind === "topup" ? `${what} top-up for ${maskPhone(phone!)}` : `${what} gift card`).slice(0, 80);
  const route = payRoute(def.key);
  return {
    kind,
    chain: def,
    coin: usdc,
    target,
    usd,
    label,
    what,
    phone,
    route,
    item: { productId: op.id, name: op.name, brand: op.brand, country: op.country, currency: op.currency, value: q.value, packageId: q.packageId, image: op.image },
  };
}

export type ShopQuote = Awaited<ReturnType<typeof quoteShop>>;

export async function recordPurchase(driveId: number, q: ShopQuote) {
  await insertPurchase({
    drive_id: driveId,
    kind: q.kind,
    product_id: q.item.productId,
    product_name: q.item.name,
    country: q.item.country,
    currency: q.item.currency,
    value: q.item.value,
    package_id: q.item.packageId,
    phone: q.phone,
    quoted_usd: Math.round(q.usd * 100) / 100,
  });
}

/** What the opener signs on the website to put a purchase behind the drive they just opened. */
export function shopAttachMessage(driveId: number, q: Pick<ShopQuote, "label">): string {
  return `Earmark: drive #${driveId} buys ${q.label}.`;
}

/** What the opener signs to see a gift card's code on the website. */
export function codeMessage(driveId: number): string {
  return `Earmark: show me the code for drive #${driveId}.`;
}

/** The website's way in: the opener opened an empty USDC drive to Earmark's wallet, and signs what it buys. */
export async function attachPurchase(driveId: number, r: ShopRequest, signature: Hex) {
  if (await getPurchase(driveId)) throw new Error("That drive already buys something.");
  const def = chainOfDrive(driveId);
  if (!def) throw new Error("There is no such drive.");
  const q = await quoteShop({ ...r, chain: def.key });
  const d = await readDrive(BigInt(driveId));
  if (d.destination.toLowerCase() !== account.address.toLowerCase()) throw new Error("That drive does not pay Earmark, so Earmark cannot buy from it.");
  if (d.token.toLowerCase() !== q.coin.address.toLowerCase()) throw new Error("A purchase drive collects USDC.");
  if (d.closed || d.raised > 0n) throw new Error("A purchase can only be attached to a new, empty drive.");
  const ok = await verifyMessage({ address: d.collector, message: shopAttachMessage(driveId, q), signature });
  if (!ok) throw new Error("Only the wallet that opened the drive can say what it buys.");
  // A little below the quote is fine (the rate moved while they signed); the price is checked again at payment.
  if (d.target * 100n < q.target * 97n) throw new Error("The price went up since the drive opened. Open it again for the new price.");
  await recordPurchase(driveId, q);
  return q;
}

// --- Buying -------------------------------------------------------------------------------------

export type ShopOutcome =
  | { status: "delivered"; refunds: { payer: Address; amount: bigint; tx: Hex }[]; hasCode: boolean }
  | { status: "refunded"; reason: string; refunds: { payer: Address; amount: bigint; tx: Hex }[] };

type Notify = (driveId: number, row: PurchaseRow, outcome: ShopOutcome) => Promise<void>;
let notify: Notify = async () => {};
export function onPurchaseSettled(fn: Notify) {
  notify = fn;
}

// One purchase at a time, so two never read the same wallet at once.
let queue: Promise<unknown> = Promise.resolve();
const enqueue = (fn: () => Promise<void>, what: string) => {
  queue = queue.then(fn).catch((e) => console.error(`${what}:`, (e as Error).message));
  return queue;
};

function poolOf(driveId: number) {
  const def = chainOfDrive(driveId);
  if (!def) throw new Error(`No chain owns drive ${driveId}.`);
  const usdc = tokenOn(def, "USDC")!;
  return { def, usdc, refund: (to: Address, amount: bigint) => refundOnChain(def, usdc.address, to, amount) };
}

async function payBack(driveId: number, pool: bigint, reason: string) {
  const { refund } = poolOf(driveId);
  const refunds = pool > 0n ? await returnShares(await realPayments(driveId), pool, { agent: account.address, refund }) : [];
  await setPurchaseStatus(driveId, "refunded", { note: reason });
  await notify(driveId, (await getPurchase(driveId))!, { status: "refunded", reason, refunds }).catch(() => {});
}

/** The code for a delivered gift card, fetched from Bitrefill. */
async function fetchCode(invoiceId: string): Promise<string | null> {
  const inv = await bitrefill.invoice(invoiceId);
  const texts: string[] = [];
  for (const o of inv.orders ?? []) {
    const t = bitrefill.redemptionText(await bitrefill.orderDetails(o.id));
    if (t) texts.push(t);
  }
  return texts.length ? texts.join("\n\n") : null;
}

async function delivered(row: PurchaseRow, cost: bigint) {
  const d = await readDrive(BigInt(row.drive_id));
  const { refund } = poolOf(row.drive_id);
  const code = row.kind === "gift" && row.invoice ? await fetchCode(row.invoice).catch(() => null) : null;
  const change = d.raised > cost ? d.raised - cost : 0n;
  // Recorded before the change goes back, so a crash while refunding can never buy it twice.
  await setPurchaseStatus(row.drive_id, "delivered", { cost: cost.toString(), note: "Bought through Bitrefill.", ...(code ? { code } : {}) });
  const refunds = change > 0n ? await returnShares(await realPayments(row.drive_id), change, { agent: account.address, refund }) : [];
  await notify(row.drive_id, (await getPurchase(row.drive_id))!, { status: "delivered", refunds, hasCode: row.kind === "gift" }).catch(() => {});
}

/** Called after every payment into a drive: buys the item once the drive is full. */
export function maybeSettlePurchase(driveId: number) {
  return enqueue(async () => {
    const row = await getPurchase(driveId);
    if (!row || row.status !== "collecting") return;
    const d = await readDrive(BigInt(driveId));
    // A drive closes itself the moment it fills, so a closed drive that reached its target is exactly the one to buy.
    if (d.target === 0n || d.raised < d.target) return;
    const { def, usdc } = poolOf(driveId);
    const why = await shopUnavailable(def.key);
    if (why) {
      await setPurchaseStatus(driveId, "collecting", { note: why });
      return;
    }
    await setPurchaseStatus(driveId, "buying", { note: "Buying through Bitrefill." });
    let invoiceId: string | null = null;
    let bought: bigint | null = null;
    try {
      const op = await bitrefill.operator(row.product_id);
      const q = bitrefill.priceFor(op, row.value);
      if (q.value !== row.value) throw new Error(`Bitrefill no longer sells exactly ${faceValue(row.value, row.currency)} of ${op.name}.`);
      const inv = await bitrefill.order(q, row.phone, payRoute(def.key).method, account.address);
      invoiceId = inv.id;
      await setPurchaseStatus(driveId, "buying", { invoice: inv.id });
      const { status, st } = await payBitrefill(inv, def.key, usdc, d.raised, Number(formatUnits(d.target, usdc.decimals)));
      if (status === "SUCCESS") bought = BigInt(st.cost);
      else await setPurchaseStatus(driveId, "buying", { note: "Paid. Waiting for Bitrefill to deliver." });
    } catch (e) {
      // payBitrefill throws only while nothing has left the pool, so everyone can be paid back now.
      console.error(`purchase ${driveId}:`, (e as Error).message);
      await payBack(driveId, d.raised, `Earmark could not buy it: ${(e as Error).message}`);
      return;
    }
    // Outside the try: once bought, a problem paying the change back must never refund the whole pool.
    if (bought !== null) await delivered({ ...row, invoice: invoiceId }, bought);
  }, `purchase ${driveId}`);
}

/** A purchase drive closed before it filled can never buy anything: everyone is paid back. */
export function refundClosedPurchase(driveId: number) {
  return enqueue(async () => {
    const row = await getPurchase(driveId);
    if (!row || row.status !== "collecting") return;
    const d = await readDrive(BigInt(driveId));
    if (!d.closed || d.raised >= d.target) return;
    await payBack(driveId, d.raised, "The drive was closed before it filled, so nothing was bought.");
  }, `purchase close ${driveId}`);
}

/** A purchase that was paid but not finished: carried on a step at a time. */
function resumePurchase(row: PurchaseRow) {
  return enqueue(async () => {
    const current = await getPurchase(row.drive_id);
    if (!current || current.status !== "buying") return;
    if (!current.invoice) {
      // The invoice was never created, so nothing was sent.
      const d = await readDrive(BigInt(row.drive_id));
      return payBack(row.drive_id, d.raised, "Earmark could not reach Bitrefill, so nothing was bought.");
    }
    const step = await advanceBitrefill(current.invoice);
    if (!step) {
      const d = await readDrive(BigInt(row.drive_id));
      return payBack(row.drive_id, d.raised, "Earmark could not pay Bitrefill, so nothing was bought.");
    }
    if (step.kind === "wait") {
      if (step.note && step.note !== current.note) await setPurchaseStatus(row.drive_id, "buying", { note: step.note });
      return;
    }
    if (step.kind === "delivered") return delivered(current, step.cost);
    const d = await readDrive(BigInt(row.drive_id));
    const pool = d.raised > step.lost ? d.raised - step.lost : 0n;
    await payBack(row.drive_id, pool, `Bitrefill could not deliver it. ${step.note}${step.lost > 0n ? " The bridges kept a few cents." : ""}`);
  }, `purchase resume ${row.drive_id}`);
}

export function startShopSweeper() {
  const tick = async () => {
    try {
      for (const row of await purchasesWithStatus("collecting")) {
        void maybeSettlePurchase(row.drive_id);
        void refundClosedPurchase(row.drive_id);
      }
      for (const row of await purchasesWithStatus("buying")) void resumePurchase(row);
    } catch (e) {
      console.error("shop sweeper:", (e as Error).message);
    }
  };
  void tick();
  return setInterval(tick, 90_000);
}

// --- Reading --------------------------------------------------------------------------------------

export type Opener = { tg: string } | { signature: Hex } | { agentId: number };

/** A delivered gift card's code, only for whoever opened the drive. */
export async function purchaseCode(driveId: number, who: Opener): Promise<string> {
  const row = await getPurchase(driveId);
  if (!row) throw new Error("That drive does not buy anything.");
  if (row.kind !== "gift") throw new Error("A top-up has no code: it lands on the phone.");
  if (row.status !== "delivered") throw new Error("It has not been bought yet.");
  const drive = await getDrive(driveId);
  if ("tg" in who) {
    if (!drive?.collector_tg || drive.collector_tg !== who.tg) throw new Error("Only whoever opened the drive can see the code.");
  } else if ("agentId" in who) {
    if (drive?.chat_id !== `agent:${who.agentId}`) throw new Error("Only the agent that opened the drive can see the code.");
  } else {
    const d = await readDrive(BigInt(driveId));
    // A month's drive is opened by Earmark itself; the wallet that set up the monthly repeat counts as its opener.
    const repeat = await repeatForDrive(driveId);
    const setUpBy = repeat?.created_by.startsWith("wallet:") ? (repeat.created_by.slice(7) as Address) : null;
    const signers = [d.collector, ...(setUpBy ? [setUpBy] : [])];
    let ok = false;
    for (const address of signers) {
      if (await verifyMessage({ address, message: codeMessage(driveId), signature: who.signature }).catch(() => false)) ok = true;
    }
    if (!ok) throw new Error("Only the wallet that opened the drive can see the code.");
  }
  if (row.code) return row.code;
  const code = row.invoice ? await fetchCode(row.invoice) : null;
  if (!code) throw new Error("Bitrefill has not sent the code yet. Try again in a minute.");
  await setPurchaseStatus(driveId, "delivered", { code });
  return code;
}

/** What the drive page and the API show about a purchase. Never the code, never the full number. */
export function purchasePublic(row: PurchaseRow) {
  return {
    kind: row.kind as ShopKind,
    product: row.product_name,
    productId: row.product_id,
    country: row.country,
    value: row.value,
    currency: row.currency,
    amountLabel: faceValue(row.value, row.currency),
    phone: row.phone ? maskPhone(row.phone) : null,
    status: row.status,
    note: row.note,
    hasCode: row.kind === "gift" && row.status === "delivered",
    paidOn: payRoute((chainOfDrive(row.drive_id)?.key ?? "celo") as ChainKey).payOn,
  };
}

const REGION = new Intl.DisplayNames(["en"], { type: "region" });
const NAMES: Map<string, string> = (() => {
  const m = new Map<string, string>();
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const a of A) for (const b of A) {
    const code = a + b;
    const name = REGION.of(code);
    if (name && name !== code && !m.has(name.toLowerCase())) m.set(name.toLowerCase(), code);
  }
  for (const [k, v] of Object.entries({ usa: "US", america: "US", "united states of america": "US", uk: "GB", britain: "GB", england: "GB", uae: "AE" })) m.set(k, v);
  return m;
})();

/** "Nigeria", "ng" or "NG" → "NG". Null when it is not a country. Exported for tests. */
export function countryCode(text: string): string | null {
  const t = text.trim();
  if (/^[A-Za-z]{2}$/.test(t)) {
    const code = t.toUpperCase();
    if (code === "UK") return "GB";
    return REGION.of(code) !== code ? code : null;
  }
  return NAMES.get(t.toLowerCase().replace(/\s+/g, " ")) ?? null;
}

/** "Nigeria" for "NG". */
export const countryName = (code: string) => REGION.of(code.toUpperCase()) ?? code;

/** 🇳🇬 for "NG". */
export const flag = (code: string) => String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
