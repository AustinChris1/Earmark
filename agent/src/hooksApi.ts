import type { Express, Request, RequestHandler } from "express";
import { formatUnits } from "viem";
import { verifySelfRequest } from "./agentGate.js";
import { readDrive } from "./chain.js";
import { chainOfDrive, tokenOfDrive } from "./chains.js";
import { deliveriesOf, getHook, hooksForDrive, hooksOf } from "./db.js";
import { parseDriveRef } from "./driveCode.js";
import {
  addHook,
  hookMessage,
  hookSummary,
  publicHook,
  removeHook,
  sendTest,
  testHookMessage,
  unhookMessage,
  walletOwner,
} from "./webhooks.js";

type Req = Request & { rawBody?: Buffer };

function fail(res: Parameters<RequestHandler>[1], e: unknown) {
  res.status((e as { status?: number }).status ?? 400).json({ error: (e as Error).message });
}

function driveOf(raw: unknown): number {
  const id = parseDriveRef(String(raw ?? ""));
  if (!id || !chainOfDrive(id)) throw Object.assign(new Error("No such drive."), { status: 404 });
  return id;
}

async function withDeliveries(h: Awaited<ReturnType<typeof hooksOf>>[number]) {
  const recent = await deliveriesOf(h.id, 10);
  return {
    ...publicHook(h),
    deliveries: recent.map((d) => ({
      id: d.id,
      event: d.event,
      status: d.status,
      attempts: d.attempts,
      code: d.last_code,
      error: d.last_error,
      at: new Date((d.delivered_at ?? d.created_at) * 1000).toISOString(),
    })),
  };
}

/** Webhooks for Self agents (signed requests) and for the wallet that opened a drive (signed messages). */
export function mountHooks(app: Express) {
  // --- Self agents ---
  app.get("/api/agent/hooks", async (req, res) => {
    try {
      const agent = await verifySelfRequest(req as Req);
      res.json({ hooks: await Promise.all((await hooksOf(`agent:${agent.agentId}`)).map(withDeliveries)) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post("/api/agent/hooks", async (req, res) => {
    try {
      const agent = await verifySelfRequest(req as Req);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const driveId = b.drive === undefined || b.drive === null || b.drive === "" || b.drive === "all" ? null : driveOf(b.drive);
      res.status(201).json(await addHook(`agent:${agent.agentId}`, driveId, b.url, b.events));
    } catch (e) {
      fail(res, e);
    }
  });

  app.delete("/api/agent/hooks/:id", async (req, res) => {
    try {
      const agent = await verifySelfRequest(req as Req);
      await removeHook(`agent:${agent.agentId}`, String(req.params.id));
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post("/api/agent/hooks/:id/test", async (req, res) => {
    try {
      const agent = await verifySelfRequest(req as Req);
      const h = await getHook(String(req.params.id));
      if (!h || h.owner !== `agent:${agent.agentId}`) throw Object.assign(new Error("No such webhook."), { status: 404 });
      const driveId = h.drive_id ?? driveOf((req.body ?? {}).drive);
      await sendTest(h, driveId);
      res.json({ ok: true, note: "A test event is on its way; it shows under deliveries within a few seconds." });
    } catch (e) {
      fail(res, e);
    }
  });

  // --- The wallet that opened a drive ---
  app.get("/api/drive/:id/hooks", async (req, res) => {
    try {
      const id = driveOf(req.params.id);
      res.json({ hooks: (await hooksForDrive(id, null)).filter((h) => h.owner.startsWith("wallet:")).map(hookSummary) });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post("/api/drive/:id/hooks", async (req, res) => {
    try {
      const id = driveOf(req.params.id);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const owner = await walletOwner(id, hookMessage(id, String(b.url ?? "")), b.signature);
      res.status(201).json(await addHook(owner, id, b.url, b.events));
    } catch (e) {
      fail(res, e);
    }
  });

  app.post("/api/hooks/:id/remove", async (req, res) => {
    try {
      const h = await getHook(String(req.params.id));
      if (!h || h.drive_id === null) throw Object.assign(new Error("No such webhook."), { status: 404 });
      const owner = await walletOwner(h.drive_id, unhookMessage(h.drive_id, h.url), (req.body ?? {}).signature);
      await removeHook(owner, h.id);
      res.json({ ok: true });
    } catch (e) {
      fail(res, e);
    }
  });

  app.post("/api/hooks/:id/test", async (req, res) => {
    try {
      const h = await getHook(String(req.params.id));
      if (!h || h.drive_id === null) throw Object.assign(new Error("No such webhook."), { status: 404 });
      const owner = await walletOwner(h.drive_id, testHookMessage(h.drive_id, h.url), (req.body ?? {}).signature);
      if (owner !== h.owner) throw Object.assign(new Error("No such webhook."), { status: 404 });
      await sendTest(h, h.drive_id);
      res.json({ ok: true, hook: await withDeliveries(h) });
    } catch (e) {
      fail(res, e);
    }
  });

  // --- A badge for any website: the drive's progress, linking to its page ---
  app.get("/badge/:code.svg", async (req, res) => {
    const id = parseDriveRef(String(req.params.code ?? ""));
    const theme = req.query.theme === "light" ? "light" : "dark";
    try {
      if (!id || !chainOfDrive(id)) throw new Error("no drive");
      const d = await readDrive(BigInt(id));
      if (/^0x0+$/.test(d.collector)) throw new Error("no drive");
      const t = tokenOfDrive(id, d.token);
      res.set("cache-control", "public, max-age=60").type("image/svg+xml").send(
        badgeSvg({
          label: d.label,
          raised: Number(formatUnits(d.raised, t?.decimals ?? 18)),
          target: Number(formatUnits(d.target, t?.decimals ?? 18)),
          coin: t?.symbol ?? "",
          chain: chainOfDrive(id)!.name,
          closed: d.closed,
          theme,
        }),
      );
    } catch {
      res.status(404).set("cache-control", "public, max-age=60").type("image/svg+xml").send(badgeSvg({ label: "No such drive", raised: 0, target: 0, coin: "", chain: "", closed: true, theme }));
    }
  });
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const amount = (n: number) => (n >= 1000 ? n.toLocaleString("en-US", { maximumFractionDigits: 0 }) : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));

/** 360 × 76, readable on light and dark pages. Text only in system fonts so it renders in any <img>. */
export function badgeSvg(b: { label: string; raised: number; target: number; coin: string; chain: string; closed: boolean; theme: "light" | "dark" }) {
  const dark = b.theme === "dark";
  const bg = dark ? "#0a0a08" : "#ffffff";
  const line = dark ? "#2a2a22" : "#e4e4d8";
  const text = dark ? "#f7f7f2" : "#0a0a08";
  const muted = dark ? "#9d9d90" : "#5b5b52";
  const accent = dark ? "#56df7c" : "#476520";
  const pct = b.target > 0 ? Math.min(1, b.raised / b.target) : 0;
  const label = b.label.length > 30 ? `${b.label.slice(0, 29)}…` : b.label;
  const status = b.closed ? "Closed" : b.target > 0 && b.raised >= b.target ? "Full" : "Pay";
  const figures = b.target > 0 ? `${amount(b.raised)} of ${amount(b.target)} ${b.coin}` : "";
  const barW = 268;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="76" viewBox="0 0 360 76" role="img" aria-label="${esc(`${b.label}: ${figures}. ${status}`)}">
<rect x="0.5" y="0.5" width="359" height="75" rx="14" fill="${bg}" stroke="${line}"/>
<rect x="14" y="16" width="44" height="44" rx="12" fill="#fcff52"/>
<g transform="translate(20 22) scale(1)" fill="none" stroke="#0a0a08" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
<path d="M16.5 4.5C21 5 23.6 8 23 11.5L16.6 12.4L22.6 17.4C21.5 21 17.5 24 14 28C10 26 6 21 5.5 15C5 9 10 4 16.5 4.5Z"/>
<path d="M11.8 20C10.5 18 10.6 14.8 12.3 13.3C13.8 12 16 12.2 17 13.9"/>
</g>
<g font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif">
<text x="72" y="30" font-size="14" font-weight="600" fill="${text}">${esc(label)}</text>
<text x="346" y="30" font-size="11" fill="${muted}" text-anchor="end">Earmark</text>
<text x="72" y="64" font-size="11.5" fill="${muted}">${esc(figures)}${b.chain ? ` · ${esc(b.chain)}` : ""}</text>
<text x="346" y="64" font-size="11.5" font-weight="600" fill="${accent}" text-anchor="end">${esc(status)}${status === "Pay" ? " →" : ""}</text>
</g>
<rect x="72" y="40" width="${barW}" height="8" rx="4" fill="${line}"/>
<rect x="72" y="40" width="${Math.max(pct > 0 ? 8 : 0, Math.round(barW * pct))}" height="8" rx="4" fill="${accent}"/>
</svg>`;
}
