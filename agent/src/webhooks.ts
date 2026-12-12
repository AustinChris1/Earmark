import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { lookup as lookupCb, type LookupAddress } from "node:dns";
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { verifyMessage, type Address, type Hex } from "viem";
import { readDrive } from "./chain.js";
import { env, isLocal } from "./config.js";
import { chainOfDrive, tokenOfDrive } from "./chains.js";
import {
  deleteHook,
  dueDeliveries,
  getDrive,
  getHook,
  getMeta,
  hooksForDrive,
  hooksOf,
  insertDelivery,
  insertHook,
  setDelivery,
  setHookHealth,
  setMeta,
  type HookEvent,
  type HookRow,
} from "./db.js";
import { driveCode } from "./driveCode.js";

/**
 * Webhooks: an app or an agent gives Earmark a URL, and Earmark POSTs to it when a drive is paid, fills
 * or closes. Each request is signed with a secret only the owner was shown, so the receiver can tell it
 * came from Earmark.
 *
 * Who may ask. A Self agent, for one drive or for every drive it opens over the agent API; or the wallet
 * that opened a drive, for that drive. What a drive receives is public on chain anyway; the limit is
 * there so nobody can point Earmark at someone else's server.
 */

export const EVENTS: HookEvent[] = ["drive.payment", "drive.filled", "drive.closed"];
export const LIMITS = { hooksPerOwner: 10, timeoutMs: 8_000, disableAfter: 50 };
/** Seconds to wait after each failed attempt. A delivery is given up after the last one. */
export const BACKOFF = [30, 120, 600, 3_600, 21_600];

const err = (message: string, status = 400) => Object.assign(new Error(message), { status });
const now = () => Math.floor(Date.now() / 1000);

// --- Where Earmark may send -----------------------------------------------------------------------

/** True for an address on the public internet: never loopback, private, link-local or cloud metadata. */
export function isPublicIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    if (s === "::" || s === "::1") return false;
    if (s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe8") || s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb")) return false;
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicIp(mapped[1]);
    // Any other IPv4-mapped or -translated form (::ffff:7f00:1, NAT64, 6to4, IPv4-compatible) can hide a private address.
    if (s.startsWith("::ffff:") || s.startsWith("64:ff9b:") || s.startsWith("2002:") || /^::\d/.test(s)) return false;
    return true;
  }
  return false;
}

/** Checks a URL Earmark is asked to POST to, and every address its host resolves to. */
export async function checkHookUrl(raw: unknown): Promise<string> {
  let url: URL;
  try {
    url = new URL(String(raw ?? ""));
  } catch {
    throw err("Give the full URL Earmark should POST to, starting with https://.");
  }
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) throw err("The URL must start with https://.");
  if (url.username || url.password) throw err("Leave credentials out of the URL; check the signature instead.");
  if (String(raw).length > 500) throw err("That URL is too long.");
  if (isLocal) return url.toString();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw err(`${host} does not resolve.`);
  if (!addrs.every((a) => isPublicIp(a.address))) throw err("That URL points at a private address. Earmark only sends to the public internet.");
  return url.toString();
}

/**
 * The address check again, inside the connection itself: the socket only ever opens to an address
 * that was checked in this same lookup, so a hostname that changes its answer between the check above
 * and the request (DNS rebinding) still cannot reach a private address.
 */
const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  lookupCb(hostname, { ...options, all: true }, (e, addresses) => {
    const list = (addresses ?? []) as LookupAddress[];
    if (e) return (callback as (err: Error) => void)(e);
    if (!list.length || !list.every((a) => isPublicIp(a.address))) {
      return (callback as (err: Error) => void)(Object.assign(new Error("resolves to a private address"), { code: "EPRIVATE" }));
    }
    if (options.all) return (callback as (err: null, a: LookupAddress[]) => void)(null, list);
    (callback as (err: null, a: string, f: number) => void)(null, list[0].address, list[0].family);
  });
};

/** POSTs a delivery and returns the status code. No redirects are followed, and the body is not read. */
function post(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const send = u.protocol === "http:" ? httpRequest : httpsRequest;
    const req = send(
      u,
      {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(body).toString() },
        timeout: timeoutMs,
        ...(isLocal ? {} : { lookup: publicOnlyLookup }),
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
    req.end(body);
  });
}

/** How a delivery goes out; tests swap it for a recorder. */
export const transport = { post, lookup: publicOnlyLookup };

// --- Signing ---------------------------------------------------------------------------------------

export const newSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

/** The header value: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, as Stripe-style receivers expect. */
export function signBody(secret: string, body: string, t = now()): string {
  const v1 = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return `t=${t},v1=${v1}`;
}

/** What a receiver runs. Exported so the docs' example and the tests use the same code. */
export function verifySignature(secret: string, body: string, header: string, toleranceSec = 300, at = now()): boolean {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(at - t) > toleranceSec || !parts.v1) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(`${t}.${body}`).digest("hex"));
  const got = Buffer.from(parts.v1);
  return want.length === got.length && timingSafeEqual(want, got);
}

// --- Who owns a hook -------------------------------------------------------------------------------

export const hookMessage = (driveId: number, url: string) => `Earmark: send drive #${driveId}'s events to ${url}`;
/** Remove and test name the hook by id: the drive page shows only a hook's host, never its full URL. */
export const unhookMessage = (driveId: number, hookId: string) => `Earmark: stop sending drive #${driveId}'s events to webhook ${hookId}`;
export const testHookMessage = (driveId: number, hookId: string) => `Earmark: send a test event for drive #${driveId} to webhook ${hookId}`;

/** The wallet that opened the drive, proven by a signature over `message`. Returns the owner key. */
export async function walletOwner(driveId: number, message: string, signature: unknown): Promise<string> {
  if (typeof signature !== "string" || !signature.startsWith("0x")) throw err("Sign with the wallet that opened the drive.", 401);
  const d = await readDrive(BigInt(driveId));
  if (/^0x0+$/.test(d.collector)) throw err("No such drive.", 404);
  const ok = await verifyMessage({ address: d.collector as Address, message, signature: signature as Hex }).catch(() => false);
  if (!ok) throw err("Only the wallet that opened this drive can do that.", 403);
  return `wallet:${d.collector.toLowerCase()}`;
}

function parseEvents(raw: unknown): HookEvent[] {
  if (raw === undefined || raw === null || raw === "") return EVENTS;
  const list = (Array.isArray(raw) ? raw : String(raw).split(",")).map((e) => String(e).trim()).filter(Boolean);
  const bad = list.filter((e) => !EVENTS.includes(e as HookEvent));
  if (bad.length || !list.length) throw err(`Events are ${EVENTS.join(", ")}.`);
  return [...new Set(list)] as HookEvent[];
}

/** Adds a hook for `owner`. `driveId` null means every drive the agent opens. Returns the secret once. */
export async function addHook(owner: string, driveId: number | null, rawUrl: unknown, rawEvents?: unknown) {
  const url = await checkHookUrl(rawUrl);
  const events = parseEvents(rawEvents);
  if (driveId === null && !owner.startsWith("agent:")) throw err("Name the drive.");
  if (driveId !== null && !chainOfDrive(driveId)) throw err("No such drive.", 404);
  const mine = await hooksOf(owner);
  if (mine.length >= LIMITS.hooksPerOwner) throw err(`Up to ${LIMITS.hooksPerOwner} webhooks each. Remove one first.`, 429);
  if (mine.some((h) => h.url === url && h.drive_id === driveId)) throw err("That URL already gets this drive's events.", 409);
  const hook = { id: `hk_${randomBytes(9).toString("base64url")}`, owner, drive_id: driveId, url, secret: newSecret(), events: events.join(",") };
  await insertHook(hook);
  return { ...publicHook({ ...hook, fails: 0, disabled_at: null, created_at: now() }), secret: hook.secret };
}

export async function removeHook(owner: string, id: string) {
  const h = await getHook(id);
  if (!h || h.owner !== owner) throw err("No such webhook.", 404);
  await deleteHook(id);
}

/** A hook as its owner sees it: never the secret again. */
export function publicHook(h: HookRow) {
  return {
    id: h.id,
    drive: h.drive_id === null ? "all" : driveCode(h.drive_id),
    url: h.url,
    events: h.events.split(","),
    status: h.disabled_at ? "disabled" : h.fails ? "failing" : "ok",
    failures: h.fails,
    created: new Date(h.created_at * 1000).toISOString(),
  };
}

/** For a drive page: enough to see that something listens, never where. */
export function hookSummary(h: HookRow) {
  return { id: h.id, host: new URL(h.url).host, events: h.events.split(","), status: publicHook(h).status };
}

// --- Events ----------------------------------------------------------------------------------------

async function drivePart(driveId: number) {
  const d = await readDrive(BigInt(driveId));
  const chain = chainOfDrive(driveId);
  const token = tokenOfDrive(driveId, d.token);
  const code = driveCode(driveId);
  return {
    id: driveId,
    code,
    chain: chain?.key ?? "celo",
    label: d.label,
    coin: token?.symbol ?? null,
    decimals: token?.decimals ?? null,
    token: d.token,
    destination: d.destination,
    target: d.target.toString(),
    raised: d.raised.toString(),
    closed: d.closed,
    page: `${env.PUBLIC_URL}/d/${code}`,
  };
}

async function queue(hooks: HookRow[], type: string, data: Record<string, unknown>) {
  for (const h of hooks) {
    const id = `ev_${randomBytes(9).toString("base64url")}`;
    const body = JSON.stringify({ id, type, created: new Date().toISOString(), ...data });
    await insertDelivery({ id, hook_id: h.id, event: type, body });
  }
}

/**
 * Called by the watcher for each new payment and each close. Does nothing, and reads nothing from the
 * chain, unless something listens to this drive.
 */
export async function emitDriveEvent(driveId: number, type: "drive.payment" | "drive.closed", payment?: { tx: string; payer: string; amount: string; name: string }) {
  const opener = (await getDrive(driveId))?.chat_id ?? null;
  const hooks = await hooksForDrive(driveId, opener?.startsWith("agent:") ? opener : null);
  if (!hooks.length) return;
  const drive = await drivePart(driveId);
  const wants = (e: HookEvent) => hooks.filter((h) => h.events.split(",").includes(e));
  await queue(wants(type), type, payment ? { drive, payment } : { drive });
  if (type === "drive.payment" && BigInt(drive.target) > 0n && BigInt(drive.raised) >= BigInt(drive.target)) {
    const key = `hook_filled:${driveId}`;
    if (!(await getMeta(key))) {
      await setMeta(key, String(now()));
      await queue(wants("drive.filled"), "drive.filled", { drive });
    }
  }
}

/** A sample event, so a receiver can be checked before any money moves. */
export async function sendTest(h: HookRow, driveId: number) {
  await queue([h], "test", { drive: await drivePart(driveId) });
}

// --- Delivery --------------------------------------------------------------------------------------

async function deliverOne(d: Awaited<ReturnType<typeof dueDeliveries>>[number]) {
  const hook = await getHook(d.hook_id);
  if (!hook || hook.disabled_at) {
    await setDelivery(d.id, { status: "failed", last_error: "webhook removed or disabled" });
    return;
  }
  let code: number | null = null;
  let error: string | null = null;
  try {
    await checkHookUrl(hook.url);
    code = await transport.post(
      hook.url,
      {
        "content-type": "application/json",
        "user-agent": "Earmark-Webhooks/1",
        "earmark-event": d.event,
        "earmark-delivery": d.id,
        "earmark-signature": signBody(hook.secret, d.body),
      },
      d.body,
      LIMITS.timeoutMs,
    );
    if (code >= 200 && code < 300) {
      await setDelivery(d.id, { status: "delivered", attempts: d.attempts + 1, last_code: code, last_error: null, delivered_at: now() });
      if (hook.fails) await setHookHealth(hook.id, 0, false);
      return;
    }
    error = `answered ${code}`;
  } catch (e) {
    error = (e as Error).message.slice(0, 200);
  }
  const attempts = d.attempts + 1;
  const wait = BACKOFF[attempts - 1];
  await setDelivery(d.id, wait === undefined
    ? { status: "failed", attempts, last_code: code, last_error: error }
    : { attempts, next_at: now() + wait, last_code: code, last_error: error });
  const fails = hook.fails + 1;
  await setHookHealth(hook.id, fails, fails >= LIMITS.disableAfter);
}

let running = false;
export async function deliverDue() {
  if (running) return;
  running = true;
  try {
    for (const d of await dueDeliveries(now())) await deliverOne(d).catch((e) => console.error("webhook:", (e as Error).message));
  } finally {
    running = false;
  }
}

export function startHookDelivery() {
  return setInterval(() => void deliverDue(), 5_000);
}
