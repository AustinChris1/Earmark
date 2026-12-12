import { verifyMessage, type Address, type Hex } from "viem";
import { celoChain, chainOfDrive, tokenByAddressOn } from "./chains.js";
import { PROVIDERS } from "./abapay.js";
import { billRow, checkBillInput, priceBill, priceIntlBill, type BillCoin } from "./billService.js";
import { account, createDriveOnchain, readDrive } from "./chain.js";
import { tokenByAddress } from "./config.js";
import { quoteShop, recordPurchase } from "./shop.js";
import {
  activeRepeats,
  getBill,
  getDrive,
  getPurchase,
  getRepeat,
  insertBill,
  insertDrive,
  insertRepeat,
  linkRepeatDrive,
  repeatForDrive,
  setRepeat,
  setShare,
  sharesFor,
  type DriveRow,
  type RepeatRow,
} from "./db.js";

/**
 * Monthly collections: rent, an estate's service charge, the house's electricity. A drive is set up to
 * open again on the same day every month, with the same coin, the same locked destination, the same
 * amount and the same shares. A bill drive is priced again by AbaPay each month, so the group pays
 * what the bill costs that month, not what it cost the first time.
 *
 * Earmark opens each month's drive itself. It never pays one: the group pays, as it does any drive.
 * Only whoever set it up can pause or stop it. A month that cannot be opened is skipped and explained,
 * never opened twice.
 */

const TICK_MS = 10 * 60 * 1000;
export const REPEAT_DAYS = [1, 5, 10, 15, 20, 25, 28] as const;

/** "YYYY-MM" for a date, in UTC. */
export const periodOf = (d: Date) => d.toISOString().slice(0, 7);

/** The month a repeat is due for, or null. Exported for tests. */
export function duePeriod(now: Date, day: number, hourUtc: number, lastPeriod: string): string | null {
  const period = periodOf(now);
  if (period <= lastPeriod) return null;
  const today = now.getUTCDate();
  if (today < day) return null;
  if (today === day && now.getUTCHours() < hourUtc) return null;
  return period;
}

/** The first date a repeat set up now will open, as "5 Jan 2027". Exported for tests. */
export function nextOpening(now: Date, day: number, hourUtc: number, lastPeriod: string): string {
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth();
  for (let i = 0; i < 3; i++) {
    const at = new Date(Date.UTC(y, m, day, hourUtc));
    if (periodOf(at) > lastPeriod && at.getTime() > now.getTime() - 60_000) return monthDay(at);
    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }
  return monthDay(new Date(Date.UTC(y, m, day, hourUtc)));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthDay = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const monthLabel = (period: string) => `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(0, 4)}`;

/** The label without a month already on it, so a drive opened by a repeat can be repeated cleanly. */
export function baseLabel(label: string): string {
  return label.replace(/\s·\s[A-Z][a-z]{2} \d{4}$/, "").trim();
}

/** "<label> · Jan 2027", kept inside the contract's label length. */
export function labelFor(base: string, period: string): string {
  const tail = ` · ${monthLabel(period)}`;
  return `${base.slice(0, 80 - tail.length)}${tail}`;
}

export const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

// --- Telling the group --------------------------------------------------------------------------

type Opened = { repeat: RepeatRow; drive: DriveRow; billNote: string | null };
type Skipped = { repeat: RepeatRow; reason: string };
let onOpened: (o: Opened) => Promise<void> = async () => {};
let onSkipped: (s: Skipped) => Promise<void> = async () => {};
/** The bot registers how to post into the chat; kept as callbacks so this file does not import the bot. */
export function onRepeatNotes(opened: typeof onOpened, skipped: typeof onSkipped) {
  onOpened = opened;
  onSkipped = skipped;
}

// --- Setting one up -----------------------------------------------------------------------------

function checkDay(day: number) {
  if (!Number.isInteger(day) || day < 1 || day > 28) throw new Error("Pick a day from the 1st to the 28th, so every month has it.");
}

async function setUp(sourceId: number, chatId: string, day: number, createdBy: string): Promise<RepeatRow> {
  checkDay(day);
  const live = await repeatForDrive(sourceId);
  if (live) throw new Error(`This drive already opens again on the ${ordinal(live.day)} of every month.`);
  const src = await getDrive(sourceId);
  const label = baseLabel(src?.label ?? (await readDrive(BigInt(sourceId))).label);
  const id = await insertRepeat({
    source_drive: sourceId,
    chat_id: chatId,
    label,
    day,
    hour_utc: 8,
    created_by: createdBy,
    // The drive it is set up on counts as this month's.
    last_period: periodOf(new Date()),
    last_drive: sourceId,
  });
  await linkRepeatDrive(id, sourceId);
  return (await getRepeat(id))!;
}

/** From Telegram: only whoever opened the drive may make it monthly. */
export async function repeatFromChat(sourceId: number, chatId: string, tgId: string, day: number): Promise<RepeatRow> {
  const src = await getDrive(sourceId);
  if (!src || src.chat_id !== chatId) throw new Error("That drive was not opened in this chat.");
  if (src.collector_tg && src.collector_tg !== tgId) throw new Error("Only whoever opened the drive can make it monthly.");
  return setUp(sourceId, chatId, day, `tg:${tgId}`);
}

export function repeatMessage(driveId: number, day: number): string {
  return `Earmark: open drive #${driveId} again on the ${ordinal(day)} of every month.`;
}
export function stopRepeatMessage(driveId: number): string {
  return `Earmark: stop opening drive #${driveId} every month.`;
}

/** From the website: the wallet that opened the drive signs, as it does to attach a bill. */
export async function repeatFromWallet(sourceId: number, day: number, signature: Hex): Promise<RepeatRow> {
  checkDay(day);
  const d = await readDrive(BigInt(sourceId));
  const ok = await verifyMessage({ address: d.collector, message: repeatMessage(sourceId, day), signature });
  if (!ok) throw new Error("Only the wallet that opened the drive can make it monthly.");
  const src = await getDrive(sourceId);
  return setUp(sourceId, src?.chat_id ?? "web", day, `wallet:${d.collector.toLowerCase()}`);
}

export async function stopFromWallet(driveId: number, signature: Hex): Promise<void> {
  const r = await repeatForDrive(driveId);
  if (!r) throw new Error("That drive does not open every month.");
  if (!r.created_by.startsWith("wallet:")) throw new Error("This one was set up in Telegram. Stop it there.");
  const who = r.created_by.slice("wallet:".length) as Address;
  const ok = await verifyMessage({ address: who, message: stopRepeatMessage(driveId), signature });
  if (!ok) throw new Error("Only the wallet that set it up can stop it.");
  await setRepeat(r.id, { stopped_at: Math.floor(Date.now() / 1000) });
}

/** Pause, resume or stop from Telegram. Only whoever set it up. */
export async function changeFromChat(repeatId: number, tgId: string, action: "pause" | "resume" | "stop"): Promise<RepeatRow> {
  const r = await getRepeat(repeatId);
  if (!r || r.stopped_at) throw new Error("That monthly collection has already stopped.");
  if (r.created_by !== `tg:${tgId}`) throw new Error("Only whoever set it up can change it.");
  if (action === "stop") await setRepeat(r.id, { stopped_at: Math.floor(Date.now() / 1000) });
  else await setRepeat(r.id, { paused: action === "pause" ? 1 : 0 });
  return (await getRepeat(r.id))!;
}

// --- Opening a month's drive --------------------------------------------------------------------

/** This month's price for the bill a drive pays, and the target to collect. */
async function repriceBill(sourceId: number) {
  const b = await getBill(sourceId);
  if (!b) return null;
  const coin = b.token as BillCoin;
  if (b.intl) {
    const intl = JSON.parse(b.intl) as { countryCode: string; operatorId: string; variationCode: string };
    const q = await priceIntlBill(intl.countryCode, intl.operatorId, intl.variationCode, b.billers_code, coin);
    return { q, coin, what: `${q.label}` };
  }
  const key = Object.entries(PROVIDERS).find(([, p]) => p.serviceID === b.service_id)?.[0];
  const input = checkBillInput(key ?? "", b.billers_code, b.naira_amount);
  if (!input.ok) throw new Error(input.error);
  const q = await priceBill(input.provider, input.number, b.naira_amount, coin);
  return { q, coin, what: q.label };
}

/** Opens the month's drive. Records the month first, so a crash skips a month rather than opening two. */
export async function openMonth(r: RepeatRow, period: string): Promise<DriveRow> {
  const src = await getDrive(r.source_drive);
  const chain = await readDrive(BigInt(r.source_drive));
  // Every month opens on the chain the first drive is on, with that chain's coin.
  const home = chainOfDrive(r.source_drive) ?? celoChain();
  if (!home.earmark) throw new Error(`Earmark is not on ${home.name} any more.`);
  const token = home.key === "celo" ? tokenByAddress(chain.token) : tokenByAddressOn(home, chain.token);
  if (!token) throw new Error("The drive's coin is no longer one Earmark offers.");

  const bill = await repriceBill(r.source_drive);
  // A purchase is priced again too, so the group pays what it costs at Bitrefill this month.
  const bought = await getPurchase(r.source_drive);
  const shop = bought
    ? await quoteShop({ product: bought.product_id, value: bought.value, phone: bought.phone ?? undefined, chain: home.key })
    : null;
  await setRepeat(r.id, { last_period: period, note: null });

  const label = labelFor(r.label, period);
  const destination = bill || shop ? account.address : chain.destination;
  const target = bill ? bill.q.target : shop ? shop.target : chain.target;
  const { id, hash } = await createDriveOnchain({ token: token.address, destination, target, deadline: 0n, label, chain: home });
  const driveId = Number(id);
  await insertDrive({
    id: driveId,
    chat_id: r.chat_id,
    label,
    token: token.address,
    destination,
    target: target.toString(),
    deadline: 0,
    collector_tg: src?.collector_tg ?? null,
    collector_name: src?.collector_name ?? null,
    created_tx: hash,
  });
  if (bill) await insertBill(billRow(driveId, bill.q.bill, bill.q.quoted, bill.coin));
  if (shop) await recordPurchase(driveId, shop);
  for (const s of await sharesFor(r.source_drive)) await setShare({ ...s, drive_id: driveId });
  await setRepeat(r.id, { last_drive: driveId });
  await linkRepeatDrive(r.id, driveId);
  return (await getDrive(driveId))!;
}

async function tick() {
  const now = new Date();
  for (const r of await activeRepeats()) {
    const period = duePeriod(now, r.day, r.hour_utc, r.last_period);
    if (!period) continue;
    try {
      const drive = await openMonth(r, period);
      const fresh = (await getRepeat(r.id))!;
      const bill = await getBill(drive.id);
      const bought = bill ? null : await getPurchase(drive.id);
      const billNote = bill ? "priced again by AbaPay for this month" : bought ? "priced again at Bitrefill for this month" : null;
      await onOpened({ repeat: fresh, drive, billNote }).catch(console.error);
    } catch (e) {
      const reason = (e as Error).message;
      console.error(`repeat ${r.id}:`, reason);
      // A failed price leaves the month open, so it is tried again next tick. A failure after the month
      // was recorded (the chain refused the drive) skips the month rather than risk opening two.
      // Either way the group hears about it once, not every ten minutes.
      const fresh = (await getRepeat(r.id)) ?? r;
      if (fresh.note !== reason) {
        await setRepeat(r.id, { note: reason });
        await onSkipped({ repeat: fresh, reason }).catch(console.error);
      }
    }
  }
}

let started = false;
export function startRepeats() {
  if (started) return;
  started = true;
  setTimeout(() => void tick().catch(console.error), 30_000);
  setInterval(() => void tick().catch(console.error), TICK_MS);
}
