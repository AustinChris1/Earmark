import { formatUnits, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import { fundFromSession, sessionConfigured } from "./altana.js";
import { dueDay } from "./autopay.js";
import { createDriveOnchain, readDrive } from "./chain.js";
import { tokenBySymbol } from "./config.js";
import { corridorQuote, settleIntent } from "./corridorService.js";
import { addCorridorIntent, getCorridorIntent, getDrive, getMeta, insertDrive, setMeta } from "./db.js";
import { driveCode } from "./driveCode.js";

/**
 * A nightly naira standing order: the owner's Altana session pays a named person in cNGN.
 *
 *   1. Earmark opens a cNGN drive locked to the recipient's wallet, for the night's amount.
 *   2. The owner's Altana session sends USD₮ to Earmark, inside the session's daily cap.
 *   3. Earmark swaps it on Textile into cNGN and pays the drive, so the naira lands at the locked
 *      wallet. Whatever the swap did not use goes back to the session; a failed swap returns it all.
 *
 * Off unless CNGN_ORDER_TO and CNGN_ORDER_UNTIL are set and an Altana session is stored. Each run
 * is capped, recorded before anything moves so a restart cannot pay twice, and stoppable from the chat.
 */

const TICK_MS = 10 * 60 * 1000;
const LAST_KEY = "cngnorder:last";
const STOP_KEY = "cngnorder:stopped";
const WARNED_KEY = "cngnorder:warned";

const cfg = () => ({
  to: process.env.CNGN_ORDER_TO ?? "",
  name: (process.env.CNGN_ORDER_NAME ?? "").trim().slice(0, 30),
  naira: Number(process.env.CNGN_ORDER_NAIRA ?? 1600),
  until: process.env.CNGN_ORDER_UNTIL ?? "",
  hourUtc: Number(process.env.CNGN_ORDER_HOUR_UTC ?? 1),
  /** The most one night may take from the session, in USD₮, headroom included. */
  maxUsd: Number(process.env.CNGN_ORDER_MAX_USD ?? 1.6),
  /** Where the nightly message goes: the chat of this drive (the airtime top-up's, by default). */
  chatDrive: Number(process.env.CNGN_ORDER_CHAT_DRIVE ?? process.env.SELF_TOPUP_FROM_DRIVE ?? 0),
});

const usdt = tokenBySymbol("USDT")!;
const cngn = tokenBySymbol("cNGN")!;

type Note = (chatId: string, html: string, withStop: boolean) => Promise<void>;
let note: Note = async () => {};
export function onStandingOrderNote(fn: Note) {
  note = fn;
}

export async function stopStandingOrder() {
  await setMeta(STOP_KEY, new Date().toISOString());
}

/** Whether the recipient settings can run: a real address and a name. Exported for tests. */
export function orderConfigError(to: string, name: string, naira: number): string | null {
  if (!isAddress(to)) return "CNGN_ORDER_TO is not a wallet address.";
  if (!name) return "CNGN_ORDER_NAME is empty.";
  if (!Number.isFinite(naira) || naira <= 0) return "CNGN_ORDER_NAIRA must be a positive amount.";
  return null;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A drive read straight after creation can hit a node that has not seen it yet. */
async function readOpened(id: number, target: bigint) {
  for (let i = 0; ; i++) {
    const d = await readDrive(BigInt(id)).catch(() => null);
    if (d && d.target === target) return d;
    if (i >= 12) throw new Error(`Drive ${driveCode(id)} does not read back from the chain yet.`);
    await pause(5_000);
  }
}

const scan = (tx: string | null | undefined, label: string) => (tx ? `<a href="https://celoscan.io/tx/${tx}">${label}</a>` : "");

/** One night: open the drive, fund it from the session, swap on Textile, deliver. */
export async function runStandingOrder(day: string): Promise<string> {
  const c = cfg();
  const bad = orderConfigError(c.to, c.name, c.naira);
  if (bad) throw new Error(bad);
  if (!sessionConfigured()) throw new Error("No Altana session is stored.");
  const to = getAddress(c.to);
  const want = parseUnits(String(c.naira), cngn.decimals);

  const { maxPay } = await corridorQuote(cngn, want, usdt);
  const cap = parseUnits(String(c.maxUsd), usdt.decimals);
  if (maxPay > cap) throw new Error(`Tonight's price, ${formatUnits(maxPay, usdt.decimals)} USD₮, is over the ${c.maxUsd} USD₮ cap.`);

  // Recorded before anything moves: a crash after this line skips the night rather than paying twice.
  await setMeta(LAST_KEY, day);

  const label = `${c.name}'s naira, ${day}`;
  const { id, hash } = await createDriveOnchain({ token: cngn.address, destination: to, target: want, deadline: 0n, label });
  const driveId = Number(id);
  const chat = (await getDrive(c.chatDrive).catch(() => undefined))?.chat_id ?? "";
  await insertDrive({
    id: driveId,
    chat_id: chat,
    label,
    token: cngn.address,
    destination: to,
    target: want.toString(),
    deadline: 0,
    collector_tg: null,
    collector_name: "Altana standing order",
    created_tx: hash,
  });
  await readOpened(driveId, want);

  const funded = await fundFromSession(maxPay);
  const intentId = `cngnorder-${day}`;
  await addCorridorIntent({
    id: intentId,
    drive_id: driveId,
    payer: getAddress(funded.from),
    pay_token: usdt.address,
    pay_amount: maxPay.toString(),
    pay_tx: funded.tx as Hex,
    want_local: want.toString(),
    memo: "Altana standing order",
  });
  await settleIntent(intentId);
  const r = await getCorridorIntent(intentId);

  const naira = `₦${c.naira.toLocaleString("en-US")}`;
  if (r?.status === "contributed") {
    const links = [scan(funded.tx, "Altana session"), scan(r.swap_tx, "Textile swap"), scan(r.contribute_tx, "delivered"), scan(r.refund_tx, "change back")].filter(Boolean);
    if (chat) {
      await note(
        chat,
        `🇳🇬 <b>Standing order</b>: ${naira} in cNGN to ${c.name}, drive <code>${driveCode(driveId)}</code>. ` +
          `Your Altana session paid in USD₮, Earmark swapped it on Textile, and it landed at ${c.name}'s locked wallet.\n${links.join(" · ")}`,
        true,
      );
    }
    return `drive ${driveId}: ${naira} cNGN delivered to ${to}, swap ${r.swap_tx}`;
  }
  const why = r?.note ?? r?.status ?? "unknown";
  if (chat) {
    await note(chat, `🇳🇬 Standing order to ${c.name} did not deliver tonight: ${why}. ${scan(r?.refund_tx, "Money returned to the session")}`, true);
  }
  throw new Error(`drive ${driveId} not delivered: ${why}`);
}

export function startStandingOrder() {
  const c = cfg();
  if (!c.to || !c.until) return;
  const bad = orderConfigError(c.to, c.name, c.naira);
  if (bad || !sessionConfigured()) {
    console.log(`standing order: off, ${bad ?? "it needs an Altana session"}`);
    return;
  }
  console.log(`standing order: ₦${c.naira} cNGN to ${c.name} (${c.to}) each night until ${c.until}`);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (await getMeta(STOP_KEY)) return;
      const day = dueDay(new Date(), c.until, c.hourUtc, await getMeta(LAST_KEY));
      if (!day) return;
      console.log("standing order:", await runStandingOrder(day));
    } catch (e) {
      const msg = (e as Error).message;
      console.error("standing order:", msg);
      const today = new Date().toISOString().slice(0, 10);
      const chat = (await getDrive(c.chatDrive).catch(() => undefined))?.chat_id;
      if (chat && (await getMeta(WARNED_KEY)) !== today) {
        await setMeta(WARNED_KEY, today);
        await note(chat, `🇳🇬 Standing order did not run today: ${msg}`, false).catch(() => {});
      }
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, TICK_MS);
}
