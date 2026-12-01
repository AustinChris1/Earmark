import { x402Client } from "@x402/core/client";
import { x402HTTPClient } from "@x402/core/http";
import { registerExactEvmScheme } from "@x402/evm/exact/client";
import { formatUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { PROVIDERS } from "./abapay.js";
import { fundFromSession, sessionConfigured } from "./altana.js";
import { dueDay } from "./autopay.js";
import { checkBillInput, priceBill, billRow } from "./billService.js";
import { vaultWallet } from "./agentVaultPay.js";
import { account, createDriveOnchain, ERC20_ABI, publicClient, readDrive, readDrivePaid } from "./chain.js";
import { env, tokenBySymbol } from "./config.js";
import { getBill, getDrive, getMeta, insertBill, insertDrive, intentCount, setMeta } from "./db.js";
import { driveCode } from "./driveCode.js";

/**
 * Daily verified top-up: the owner's standing order, run by the owner's own agents.
 *
 *   1. The owner's Altana session sends the day's USD₮ to the owner's Self agent, inside the
 *      session's daily cap. The session is the only signer of that transfer.
 *   2. The Self agent opens nothing and holds nothing else: it pays the day's USD₮ bill drive over
 *      x402, and signs the request with its Self Agent ID, which the drive checks before settling.
 *   3. Earmark pays AbaPay for the bill as it does for any full bill drive, and the airtime lands.
 *
 * It repeats one bill the owner opened (SELF_TOPUP_FROM_DRIVE) once a day until SELF_TOPUP_UNTIL.
 * Off unless both are set and the Self agent key and an Altana session are present. Each run is
 * capped, recorded before anything moves so a restart cannot pay twice, and stoppable from the chat.
 */

const TICK_MS = 10 * 60 * 1000;
const LAST_KEY = "selftopup:last";
const STOP_KEY = "selftopup:stopped";
const OPEN_KEY = "selftopup:open";
const WARNED_KEY = "selftopup:warned";

const cfg = () => ({
  fromDrive: Number(process.env.SELF_TOPUP_FROM_DRIVE ?? 0),
  until: process.env.SELF_TOPUP_UNTIL ?? "",
  hourUtc: Number(process.env.SELF_TOPUP_HOUR_UTC ?? 10),
  /** The most one run may cost, in USD₮. */
  maxUsd: Number(process.env.SELF_TOPUP_MAX_USD ?? 0.3),
});

const usdt = tokenBySymbol("USDT")!;

/** The Self agent's key, or null when it is not configured. Never logged. */
function selfKey(): Hex | null {
  const k = process.env.SELF_AGENT_KEY?.trim();
  if (!k) return null;
  const hex = (k.startsWith("0x") ? k : `0x${k}`) as Hex;
  return /^0x[0-9a-fA-F]{64}$/.test(hex) ? hex : null;
}

export function selfAgentAddress(): Address | null {
  const k = selfKey();
  return k ? privateKeyToAccount(k).address : null;
}

type Note = (chatId: string, html: string, withStop: boolean) => Promise<void>;
let note: Note = async () => {};
export function onSelfTopupNote(fn: Note) {
  note = fn;
}

export async function stopSelfTopup() {
  await setMeta(STOP_KEY, new Date().toISOString());
}

/** Headers proving the request comes from the Self agent: its signature over method, path and time. */
async function selfHeaders(key: Hex, url: string): Promise<Record<string, string>> {
  const sdk = (await import("@selfxyz/agent-sdk")) as {
    SelfAgent: new (c: { privateKey: string; network: string }) => { signRequest: (m: string, u: string) => Promise<Record<string, string>> };
  };
  return new sdk.SelfAgent({ privateKey: key, network: "mainnet" }).signRequest("GET", url);
}

/**
 * Pays `url` over x402 from the Self agent's wallet, in USD₮ only and never more than `max`. Both
 * the first request and the paying one carry a fresh Self signature.
 */
async function payAsSelfAgent(key: Hex, url: string, max: bigint) {
  const signer = privateKeyToAccount(key);
  const policy = (_v: number, accepts: { asset?: string; amount?: string; maxAmountRequired?: string }[]) =>
    accepts.filter((r) => {
      const price = BigInt(r.maxAmountRequired ?? r.amount ?? "0");
      return r.asset?.toLowerCase() === usdt.address.toLowerCase() && price > 0n && price <= max;
    });
  const h = new x402HTTPClient(
    registerExactEvmScheme(new x402Client().setSpendControls(false), { signer, policies: [policy as never] }),
  );
  const first = await fetch(url, { headers: await selfHeaders(key, url), signal: AbortSignal.timeout(30_000) });
  if (first.status !== 402) throw new Error(`Expected a 402 from the drive, got ${first.status}: ${await first.text()}`);
  const required = h.getPaymentRequiredResponse((n) => first.headers.get(n), await first.json().catch(() => undefined));
  const signed = await h.createPaymentPayload(required);
  const paid = await fetch(url, {
    headers: { ...h.encodePaymentSignatureHeader(signed), ...(await selfHeaders(key, url)) },
    signal: AbortSignal.timeout(90_000),
  });
  let tx: string | null = null;
  try {
    tx = h.getPaymentSettleResponse((n) => paid.headers.get(n)).transaction || null;
  } catch {
    // no settlement header: refused before settling
  }
  const text = await paid.text().catch(() => "");
  let body: { selfAgentId?: number | null; error?: string } | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON
  }
  // A refused settlement says why in its payment-required header, not the body.
  const why = body?.error ?? paid.headers.get("payment-required")?.slice(0, 200) ?? text.slice(0, 200);
  return { status: paid.status, tx, selfAgentId: body?.selfAgentId ?? null, error: paid.status === 200 ? "" : why || "no reason given" };
}

async function usdtOf(a: Address): Promise<bigint> {
  return (await publicClient.readContract({ address: usdt.address, abi: ERC20_ABI, functionName: "balanceOf", args: [a] })) as bigint;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function untilFunded(agent: Address, target: bigint) {
  for (let i = 0; i < 12 && (await usdtOf(agent)) < target; i++) await pause(5_000);
  await pause(10_000);
}

/**
 * The first read-back goes to a second node, Chainstack's, bought per call on buy and paid from the
 * owner's Agent Vault wallet under the spending rules set there. Only when the vault is set up; any
 * failure there falls back to the public node, so the run never depends on it.
 */
async function readThroughVault(driveId: number) {
  if (!vaultWallet()) return null;
  try {
    return await readDrivePaid(BigInt(driveId));
  } catch (e) {
    console.log(`daily top-up: paid read of drive ${driveId} unavailable: ${(e as Error).message}`);
    return null;
  }
}

/** A drive's on-chain state once it reads back with the target it was opened with. */
async function readOpened(driveId: number, target: bigint) {
  const paid = await readThroughVault(driveId);
  if (paid && paid.target === target && target > 0n) return paid;
  for (let i = 0; ; i++) {
    const onchain = await readDrive(BigInt(driveId));
    if (onchain.target === target && target > 0n) return onchain;
    if (i >= 12) throw new Error(`Drive ${driveId} does not read back from the chain yet.`);
    await pause(5_000);
  }
}

/** How much the session must send today: what the bill costs, less what the Self agent already holds. Exported for tests. */
export function shortfall(target: bigint, held: bigint): bigint {
  return held >= target ? 0n : target - held;
}

/** One run: fund the Self agent from the session, open today's bill drive, and have the agent pay it. */
export async function runSelfTopup(day: string): Promise<string> {
  const c = cfg();
  const key = selfKey();
  if (!key) throw new Error("SELF_AGENT_KEY is not set.");
  if (!sessionConfigured()) throw new Error("No Altana session is stored.");
  const agent = privateKeyToAccount(key).address;
  const src = await getDrive(c.fromDrive);
  const srcBill = await getBill(c.fromDrive);
  if (!src || !srcBill || srcBill.intl) throw new Error(`Drive ${c.fromDrive} is not a Nigerian bill drive to repeat.`);
  const providerKey = Object.entries(PROVIDERS).find(([, p]) => p.serviceID === srcBill.service_id)?.[0];
  const input = checkBillInput(providerKey ?? "", srcBill.billers_code, srcBill.naira_amount);
  if (!input.ok) throw new Error(input.error);

  const q = await priceBill(input.provider, input.number, srcBill.naira_amount, "USDT");
  const cap = BigInt(Math.round(c.maxUsd * 10 ** usdt.decimals));
  if (q.target > cap) throw new Error(`Today's price, ${formatUnits(q.target, usdt.decimals)} USD₮, is over the ${c.maxUsd} USD₮ cap.`);

  // Recorded before anything moves: a crash after this line skips the day rather than paying twice.
  // Money already sent to the Self agent stays there and is used first the next day.
  await setMeta(LAST_KEY, day);

  const need = shortfall(q.target, await usdtOf(agent));
  let sessionTx: string | null = null;
  if (need > 0n) {
    sessionTx = (await fundFromSession(need, agent)).tx;
    // The facilitator checks the payer's balance on its own node, which can lag the transfer that
    // just confirmed. Wait until the agent's balance reads as funded, then a little longer.
    await untilFunded(agent, q.target);
  }

  const { id, hash } = await createDriveOnchain({ token: usdt.address, destination: account.address, target: q.target, deadline: 0n, label: q.label });
  const driveId = Number(id);
  await insertDrive({
    id: driveId,
    chat_id: src.chat_id,
    label: q.label,
    token: usdt.address,
    destination: account.address,
    target: q.target.toString(),
    deadline: 0,
    collector_tg: src.collector_tg,
    collector_name: src.collector_name,
    created_tx: hash,
  });
  await insertBill(billRow(driveId, q.bill, q.quoted, "USDT"));
  await setMeta(OPEN_KEY, JSON.stringify({ driveId, sessionTx }));
  return payOpenDrive(driveId, sessionTx);
}

/** Pays a run's drive as the Self agent. Never pays twice: a drive already paid into is left alone. */
export async function payOpenDrive(driveId: number, sessionTx: string | null): Promise<string> {
  const key = selfKey();
  if (!key) throw new Error("SELF_AGENT_KEY is not set.");
  const d = await getDrive(driveId);
  if (!d) throw new Error(`Drive ${driveId} is not in the database.`);
  // Read back from the chain, waiting for a node that has seen the drive: straight after it opens, a
  // lagging node reads it as empty, and an empty target would ask the drive for nothing.
  const onchain = await readOpened(driveId, BigInt(d.target));
  if ((await intentCount(driveId)) > 0 || onchain.raised > 0n || onchain.closed) {
    await setMeta(OPEN_KEY, "");
    return `drive ${driveId} already paid`;
  }
  const amt = formatUnits(onchain.target, usdt.decimals);
  const params = new URLSearchParams({ amt, name: "Self agent" });
  if (d.collector_tg) params.set("u", d.collector_tg);
  const url = `${env.PUBLIC_URL}/x402/drive/${driveCode(driveId)}?${params}`;
  // A refusal is retried a few times, each with a fresh authorisation. Only one can settle: the agent
  // holds about one day's amount, and a payment the drive has recorded is never sent again.
  let r = await payAsSelfAgent(key, url, onchain.target);
  for (let attempt = 1; r.status !== 200 && attempt < 3; attempt++) {
    console.error(`daily top-up: payment for drive ${driveId} refused (${r.status}: ${r.error}), retrying`);
    await pause(20_000);
    if ((await intentCount(driveId)) > 0) break;
    r = await payAsSelfAgent(key, url, onchain.target);
  }
  if (r.status !== 200) {
    throw new Error(`Drive ${driveCode(driveId)} is open but the Self agent's payment was refused (${r.status}: ${r.error}).`);
  }
  await setMeta(OPEN_KEY, "");

  const bill = await getBill(driveId);
  const what = bill ? `₦${bill.naira_amount.toLocaleString("en-US")} airtime` : "today's bill";
  const links = [
    sessionTx ? `<a href="https://celoscan.io/tx/${sessionTx}">Altana session</a>` : "",
    r.tx ? `<a href="https://celoscan.io/tx/${r.tx}">x402 payment</a>` : "",
  ].filter(Boolean);
  await note(
    d.chat_id,
    `🔁 <b>Daily top-up</b>: drive <code>${driveCode(driveId)}</code>, ${what}. Your Altana session funded it and ` +
      `Self agent ${r.selfAgentId ?? "?"} paid it over x402 in USD₮ (${amt}), its Self Agent ID checked before settling. ` +
      `Earmark now pays AbaPay; the receipt follows here.${links.length ? `\n${links.join(" · ")}` : ""}`,
    true,
  );
  return `drive ${driveId} paid by Self agent ${r.selfAgentId}, settlement ${r.tx ?? "pending"}`;
}

export function startSelfTopup() {
  const c = cfg();
  if (!c.fromDrive || !c.until) return;
  const agent = selfAgentAddress();
  if (!agent || !sessionConfigured()) {
    console.log("daily top-up: off, it needs SELF_AGENT_KEY and an Altana session");
    return;
  }
  console.log(`daily top-up: repeats drive ${c.fromDrive} until ${c.until}, Self agent ${agent}`);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      if (await getMeta(STOP_KEY)) return;
      const open = (await getMeta(OPEN_KEY)) || "";
      if (open) {
        const o = JSON.parse(open) as { driveId: number; sessionTx: string | null };
        console.log("daily top-up:", await payOpenDrive(o.driveId, o.sessionTx));
        return;
      }
      const day = dueDay(new Date(), c.until, c.hourUtc, await getMeta(LAST_KEY));
      if (!day) return;
      console.log("daily top-up:", await runSelfTopup(day));
    } catch (e) {
      const msg = (e as Error).message;
      console.error("daily top-up:", msg);
      const src = await getDrive(c.fromDrive).catch(() => undefined);
      const today = new Date().toISOString().slice(0, 10);
      if (src && (await getMeta(WARNED_KEY)) !== today) {
        await setMeta(WARNED_KEY, today);
        await note(src.chat_id, `🔁 Daily top-up did not run today: ${msg}`, true).catch(() => {});
      }
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, TICK_MS);
}
