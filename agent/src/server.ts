import { formatUnits, isHex, type Address, type Hex } from "viem";
import { chainOfDrive, chainPublic, liveChains, onchainId, tokenOfDrive, type ChainDef } from "./chains.js";
import express, { type Request, type Response } from "express";
import path from "node:path";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chainId, env, explorerUrl, publicRpcUrl, TOKENS, tokenByAddress, tokenBySymbol } from "./config.js";
import { account, driveCount, listDrives, readDrive, readTokenInfo } from "./chain.js";
import { counts, getDrive, hasPlan, nextInstalment, paymentsFor, planCountFor, reconcileInstalments } from "./db.js";
import { memoName } from "./format.js";
import { driveCode, parseDriveRef } from "./driveCode.js";
import { mountHooks } from "./hooksApi.js";
import { roundHandler, x402Guard, x402Handler, x402Middleware } from "./x402.js";
import { agentGate } from "./agentGate.js";
import { loadRound, roundGuard, roundPublic } from "./roundService.js";
import { linkHandler, nonceHandler, sessionHandler, statusHandler } from "./verify.js";
import { isTestDrive, pickFeatured } from "./featured.js";
import { nextOpening, repeatFromWallet, stopFromWallet } from "./recurring.js";
import { openBillDriveHandler, openDriveHandler, openShopDriveHandler, shopCodeHandler } from "./agentApi.js";
import { attachPurchase, codeMessage, purchaseCode, purchasePublic, quoteShop, shopAttachMessage, shopCatalogue, shopUnavailable, SHOP } from "./shop.js";
import { llmsTxt, openapi } from "./openapi.js";
import { offrampUrl, rampCountry } from "./ripio.js";
import { failedBuyCalls, getBill, getPurchase, orderByToken, ordersForRepeat, paidBuyCalls, repeatForDrive, selfAgentPayments } from "./db.js";
import { changeOrder, confirmGrant, orderCoin, orderLink, orderView, ordersEnabled, prepareOrder, startOrder } from "./orders.js";
import { buyEnabled, buyPausedUntil } from "./buy.js";
import { maskNumber } from "./bills.js";
import { PROVIDERS } from "./abapay.js";
import {
  attachBill,
  attachIntlMessage,
  attachMessage,
  BILL_COINS,
  billAmount,
  billReceipt,
  checkBillInput,
  foreignAmount,
  priceBill,
  priceIntlBill,
  providerLabel,
  type BillCoin,
} from "./billService.js";
import { intlCountries, intlOperators, intlPlans } from "./abapayIntl.js";
import { payOptions } from "./corridor.js";
import { corridorQuoteHandler, corridorStatusHandler, corridorSubmitHandler } from "./corridorService.js";
import { sessionConfigured } from "./altana.js";
import { vaultConfigured } from "./vaultSignin.js";
import { drivePageHtml, homepageLiveSnippet, noLiveDriveHtml } from "./publicHtml.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, "../../web/dist");

export const app = express();
app.disable("x-powered-by");
// Render terminates TLS in front of the app; trusting that one hop makes req.protocol "https", so
// the x402 challenge advertises the https URL that clients like buy actually call.
app.set("trust proxy", 1);

// The theme script in index.html is inline; hashing it keeps the CSP strict without 'unsafe-inline' for scripts.
const inlineScriptHashes = (() => {
  const file = path.join(webDist, "index.html");
  if (!fs.existsSync(file)) return [];
  // The HTML parser normalises CRLF to LF before hashing, so the hash must be taken over the same bytes.
  const html = fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n");
  return [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
  );
})();

const csp = [
  "default-src 'self'",
  `script-src 'self' ${inlineScriptHashes.join(" ")}`.trim(),
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  // Wallet RPC calls go to whichever public Celo node the page was told about.
  "connect-src 'self' https:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

app.use((_req, res, next) => {
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});

app.use(
  express.json({
    verify: (req, _res, buf) => {
      (req as { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);

// A cap per address on the API, so one client cannot run up AbaPay quotes, chain reads or database rows
// for everyone. Generous enough that a drive page polling every few seconds never meets it.
const RATE = { windowMs: 60_000, get: 240, post: 30 };
const hits = new Map<string, { at: number; get: number; post: number }>();
setInterval(() => {
  const cutoff = Date.now() - RATE.windowMs;
  for (const [k, v] of hits) if (v.at < cutoff) hits.delete(k);
}, RATE.windowMs).unref();
app.use(["/api", "/x402", "/badge"], (req, res, next) => {
  if (req.path === "/health") return next();
  const key = req.ip ?? "unknown";
  const t = Date.now();
  let h = hits.get(key);
  if (!h || t - h.at > RATE.windowMs) hits.set(key, (h = { at: t, get: 0, post: 0 }));
  const write = req.method !== "GET" && req.method !== "HEAD";
  const used = write ? ++h.post : ++h.get;
  if (used > (write ? RATE.post : RATE.get)) {
    res.setHeader("Retry-After", String(Math.ceil((h.at + RATE.windowMs - t) / 1000)));
    return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });
  }
  next();
});

// The round gate runs before any x402 price, so an unsigned agent gets 401 and never a 402.
app.use(agentGate);
app.use(roundGuard);

// x402 must sit ahead of the SPA fallback so the 402 challenge is not swallowed by index.html.
app.use(x402Guard);
app.use(x402Middleware());
app.get("/x402/drive/:id", x402Handler);
app.get("/x402/round", roundHandler);

app.get("/api/verify/nonce", nonceHandler);
app.post("/api/verify/link", linkHandler);
app.get("/api/verify/status", statusHandler);
app.post("/api/verify/session", sessionHandler);

/** A drive's chain for the page: no coin list, the page only needs the drive's own coin. */
function chainPublicLite(c: ChainDef) {
  const { tokens: _tokens, ...rest } = chainPublic(c);
  return rest;
}

// Everything the browser needs to talk to the contract itself.
app.get("/api/config", (_req, res) =>
  res.json({
    earmark: env.EARMARK_ADDRESS,
    tag: env.ATTRIBUTION_TAG,
    chainId,
    rpcUrl: publicRpcUrl,
    explorer: explorerUrl,
    agent: account.address,
    tokens: TOKENS,
    altana: sessionConfigured(),
    vault: vaultConfigured(),
    // Every chain with a live contract, Celo first. The web offers a choice only when there are two.
    chains: liveChains().map(chainPublic),
  }),
);

app.get("/api/drives", async (_req, res) => {
  try {
    const drives = await listDrives();
    res.json(
      drives.map((d) => ({
        id: d.id,
        chain: d.chain,
        onchainId: onchainId(d.id).toString(),
        label: d.label,
        token: tokenOfDrive(d.id, d.token) ?? { symbol: "TOKEN", address: d.token, decimals: 18, feeCurrency: null },
        destination: d.destination,
        collector: d.collector,
        target: d.target.toString(),
        raised: d.raised.toString(),
        closed: d.closed,
        test: isTestDrive(d),
      })),
    );
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

// Every service Earmark has bought through buy, with the settlement on chain, so anyone can check them.
// x402 drive payments whose request was signed by a Self agent and verified on Celo before settling.
app.get("/api/self-payments", async (_req, res) => {
  try {
    const rows = await selfAgentPayments();
    res.json(
      rows.map((r) => {
        const t = tokenByAddress(r.token as Address);
        return {
          drive: driveCode(r.drive_id),
          selfAgentId: r.self_agent_id,
          payer: r.payer,
          amount: t ? formatUnits(BigInt(r.amount), t.decimals) : r.amount,
          token: t?.symbol ?? r.token,
          forwardedTx: r.forwarded_tx,
          at: new Date(r.created_at * 1000).toISOString(),
        };
      }),
    );
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.get("/api/buy", async (_req, res) => {
  try {
    // Only what settled on chain counts as bought; refusals are listed apart so they cannot read as spend.
    const [paid, failed] = await Promise.all([paidBuyCalls(), failedBuyCalls(20)]);
    const coin = tokenBySymbol(env.BUY_TOKEN);
    const human = (a: bigint | string) => (coin ? formatUnits(BigInt(a), coin.decimals) : String(a));
    const row = (c: (typeof paid)[number]) => ({
      service: c.service,
      amount: human(c.amount),
      ok: !!c.ok,
      tx: c.tx,
      receipt: c.tx ? `https://celoscan.io/tx/${c.tx}` : null,
      note: c.note,
      at: new Date(c.created_at * 1000).toISOString(),
    });
    const byDay: Record<string, Record<string, number>> = {};
    for (const c of paid) {
      const day = new Date(c.created_at * 1000).toISOString().slice(0, 10);
      byDay[day] ??= {};
      byDay[day][c.service] = (byDay[day][c.service] ?? 0) + 1;
    }
    const paused = buyPausedUntil();
    res.json({
      enabled: buyEnabled(),
      pausedUntil: paused > Date.now() ? new Date(paused).toISOString() : null,
      payer: account.address,
      token: env.BUY_TOKEN,
      dailyCapUsd: env.BUY_DAILY_USD,
      paidCalls: paid.length,
      spent: human(paid.reduce((a, c) => a + BigInt(c.amount), 0n)),
      byDay,
      calls: paid.map(row).reverse(),
      refused: failed.map(row),
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, agent: account.address, earmark: env.EARMARK_ADDRESS }));

app.get("/api/round", async (_req, res) => {
  try {
    res.json(roundPublic(await loadRound()));
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

function wantsHtml(req: { headers: { accept?: string } }) {
  const accept = String(req.headers.accept ?? "");
  if (accept.includes("application/json") && !accept.includes("text/html")) return false;
  return true;
}

function livePayload() {
  return listDrives().then((listed) => pickFeatured(listed));
}

async function receiptsFor(driveId: number) {
  return (await paymentsFor(driveId)).map((p) => ({
    tx: p.tx_hash,
    payer: p.payer,
    amount: p.amount,
    name: memoName(p.memo, p.payer),
  }));
}

// AskBots reviewers often do not run JavaScript. /live must be real HTML, not the SPA shell.
app.get("/live", async (req, res, next) => {
  if (!wantsHtml(req)) return next();
  try {
    const featured = env.EARMARK_ADDRESS ? await livePayload() : null;
    if (!featured) {
      res.type("html").send(noLiveDriveHtml());
      return;
    }
    const token = tokenByAddress(featured.token) ?? { symbol: "TOKEN", decimals: 18 };
    res.type("html").send(
      drivePageHtml({
        id: featured.id,
        label: featured.label,
        destination: featured.destination,
        collector: featured.collector,
        tokenSymbol: token.symbol,
        decimals: token.decimals,
        target: featured.target,
        raised: featured.raised,
        deadline: Number(featured.deadline),
        closed: featured.closed,
        explorer: explorerUrl,
        receipts: await receiptsFor(featured.id),
      }),
    );
  } catch (e) {
    next(e);
  }
});

// AskBots round 2 fetched only the homepage, never /live. Put the live drive in the HTML of /.
app.get("/", async (req, res, next) => {
  if (!wantsHtml(req)) return next();
  const file = path.join(webDist, "index.html");
  if (!fs.existsSync(file)) return next();
  try {
    let html = fs.readFileSync(file, "utf8");
    const featured = env.EARMARK_ADDRESS ? await livePayload() : null;
    const token = featured ? (tokenByAddress(featured.token) ?? { symbol: "TOKEN", decimals: 18 }) : null;
    const snippet = homepageLiveSnippet(
      featured && token
        ? {
            id: featured.id,
            label: featured.label,
            destination: featured.destination,
            tokenSymbol: token.symbol,
            decimals: token.decimals,
            target: featured.target,
            raised: featured.raised,
            explorer: explorerUrl,
            receipts: await receiptsFor(featured.id),
          }
        : null,
    );
    // Inside #root, so React replaces it on hydration; crawlers that never run JS still read it.
    // Outside #root it would sit unstyled under the app for everyone.
    html = html.replace("</main>", `${snippet}\n</main>`);
    res.type("html").send(html);
  } catch (e) {
    next(e);
  }
});

app.get("/api/stats", async (_req, res) => {
  const { payments, payers } = await counts();
  const listed = env.EARMARK_ADDRESS
    ? await listDrives().catch((e) => {
        console.error("listDrives:", (e as Error).message);
        return [];
      })
    : [];
  const featuredDrive = pickFeatured(listed);
  res.json({
    drives: listed.length,
    payments,
    payers,
    featured: featuredDrive ? { id: featuredDrive.id, label: featuredDrive.label } : null,
    agent: account.address,
    earmark: env.EARMARK_ADDRESS,
    chains: liveChains().map((c) => c.name),
  });
});

// Bill drives from the website: the providers, a live price, attaching the bill to a drive the person
// just opened from their own wallet, and the receipt for that same wallet.
app.get("/api/bills/providers", (_req, res) =>
  res.json(Object.entries(PROVIDERS).map(([key, p]) => ({ key, label: p.label, category: p.category }))),
);

// AbaPay's international catalogue, a level at a time: countries, then a country's networks, then
// a network's fixed-price top-ups.
app.get("/api/bills/intl", async (req, res) => {
  try {
    const { country, operator } = req.query as Record<string, string | undefined>;
    if (operator) return res.json(await intlPlans(operator));
    if (country) return res.json(await intlOperators(country));
    res.json(await intlCountries());
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

app.get("/api/bills/quote", async (req, res) => {
  try {
    const coin = BILL_COINS.find((c) => c === req.query.coin) ?? "USAT";
    if (req.query.country) {
      const { country, operator, plan, number } = req.query as Record<string, string>;
      const t = tokenBySymbol(coin)!;
      const q = await priceIntlBill(country, operator, plan, number ?? "", coin);
      return res.json({
        coin,
        token: t.address,
        decimals: t.decimals,
        quoted: q.quoted.toString(),
        target: q.target.toString(),
        targetHuman: formatUnits(q.target, t.decimals),
        label: q.label,
        payee: account.address,
        number: q.number,
        amountLabel: foreignAmount(q.plan),
        sign: attachIntlMessage(0, q.operator.name, q.number, q.plan).replace("#0", "#{id}"),
      });
    }
    const naira = Number(req.query.naira);
    const input = checkBillInput(String(req.query.provider ?? ""), String(req.query.number ?? ""), naira);
    if (!input.ok) return res.status(400).json({ error: input.error });
    const t = tokenBySymbol(coin)!;
    const q = await priceBill(input.provider, input.number, naira, coin);
    res.json({
      coin,
      token: t.address,
      decimals: t.decimals,
      quoted: q.quoted.toString(),
      target: q.target.toString(),
      targetHuman: formatUnits(q.target, t.decimals),
      label: q.label,
      payee: account.address,
      number: input.number,
      amountLabel: `₦${naira.toLocaleString("en-US")}`,
      // The exact text the opener signs once the drive exists, with its id in place of {id}.
      sign: attachMessage(0, input.provider, input.number, naira).replace("#0", "#{id}"),
    });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.post("/api/bills", async (req, res) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!isHex(b.signature)) return res.status(400).json({ error: "Sign the message in your wallet." });
    const common = {
      driveId: Number(b.driveId),
      number: String(b.number ?? ""),
      coin: String(b.coin ?? "") as BillCoin,
      signature: b.signature as Hex,
    };
    await attachBill(
      b.country
        ? { ...common, country: String(b.country), operator: String(b.operator ?? ""), plan: String(b.plan ?? "") }
        : { ...common, provider: String(b.provider ?? ""), naira: Number(b.naira) },
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.post("/api/drive/:id/receipt", async (req, res) => {
  try {
    const sig = (req.body ?? {}).signature;
    if (!isHex(sig)) return res.status(400).json({ error: "Sign the message in your wallet." });
    res.json(await billReceipt(parseDriveRef(String(req.params.id)) ?? 0, sig as Hex));
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// Buying together through Bitrefill, on any live chain: the catalogue, a live price, attaching the
// purchase to the drive the opener just made from their wallet, and the gift card's code for that wallet.
app.get("/api/shop/catalogue", async (req, res) => {
  try {
    const country = String(req.query.country ?? "").toUpperCase();
    res.json({ country, items: await shopCatalogue(country) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.get("/api/shop/quote", async (req, res) => {
  try {
    const r = req.query as Record<string, string | undefined>;
    const q = await quoteShop({ product: r.product ?? "", value: Number(r.value), phone: r.phone, chain: r.chain });
    const why = await shopUnavailable(q.chain.key);
    res.json({
      kind: q.kind,
      chain: q.chain.key,
      chainName: q.chain.name,
      token: q.coin.address,
      decimals: q.coin.decimals,
      coin: q.coin.symbol,
      target: q.target.toString(),
      targetHuman: formatUnits(q.target, q.coin.decimals),
      usd: Math.round(q.usd * 100) / 100,
      label: q.label,
      what: q.what,
      phone: q.phone,
      payee: account.address,
      paidOn: q.route.payOn,
      bridged: q.route.bridge,
      maxUsd: SHOP.maxUsd,
      unavailable: why,
      // The exact text the opener signs once the drive exists, with its id in place of {id}.
      sign: shopAttachMessage(0, q).replace("#0", "#{id}"),
    });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.post("/api/shop", async (req, res) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!isHex(b.signature)) return res.status(400).json({ error: "Sign the message in your wallet." });
    const q = await attachPurchase(
      Number(b.driveId),
      { product: String(b.product ?? ""), value: Number(b.value), phone: b.phone ? String(b.phone) : undefined },
      b.signature as Hex,
    );
    res.json({ ok: true, label: q.label });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.post("/api/drive/:id/code", async (req, res) => {
  try {
    const sig = (req.body ?? {}).signature;
    const id = parseDriveRef(String(req.params.id)) ?? 0;
    if (!isHex(sig)) return res.status(400).json({ error: "Sign the message in your wallet.", sign: codeMessage(id) });
    res.json({ code: await purchaseCode(id, { signature: sig as Hex }) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// Earmark for other agents: a machine-readable description, and opening drives for verified Self agents.
app.get("/api/openapi.json", (_req, res) => res.json(openapi(env.PUBLIC_URL)));
app.get("/llms.txt", (_req, res) => res.type("text/plain").send(llmsTxt(env.PUBLIC_URL)));
app.post("/api/agent/drives", openDriveHandler);
app.post("/api/agent/bill-drives", openBillDriveHandler);
app.post("/api/agent/shop-drives", openShopDriveHandler);
app.get("/api/agent/shop-drives/:id/code", shopCodeHandler);
// Webhooks, and a progress badge any website can show.
mountHooks(app);

// Monthly collections set up from the website: the wallet that opened the drive signs.
app.post("/api/drive/:id/repeat", async (req, res) => {
  try {
    const sig = (req.body ?? {}).signature;
    if (!isHex(sig)) return res.status(400).json({ error: "Sign the message in your wallet." });
    const r = await repeatFromWallet(parseDriveRef(String(req.params.id)) ?? 0, Number((req.body ?? {}).day), sig as Hex);
    res.json({ ok: true, day: r.day, nextOn: nextOpening(new Date(), r.day, r.hour_utc, r.last_period) });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

app.post("/api/drive/:id/repeat/stop", async (req, res) => {
  try {
    const sig = (req.body ?? {}).signature;
    if (!isHex(sig)) return res.status(400).json({ error: "Sign the message in your wallet." });
    await stopFromWallet(parseDriveRef(String(req.params.id)) ?? 0, sig as Hex);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
});

// --- Standing orders: a member's own wallet pays their share every month ---------------------------
// The order's link is its credential: it is only ever given to the member who started it.
const orderRoute = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req, res);
    if (!res.headersSent) res.json(out);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};
const orderOf = async (req: Request) => {
  const o = await orderByToken(String(req.params.token));
  if (!o) throw new Error("That link is not a standing order.");
  return o;
};

app.post(
  "/api/orders",
  orderRoute(async (req) => {
    const { drive, name } = req.body ?? {};
    const r = await repeatForDrive(parseDriveRef(String(drive ?? "")) ?? 0);
    if (!r) throw new Error("That drive is not a monthly collection.");
    const o = await startOrder(r.id, { tgId: null, name: String(name ?? "") });
    return { token: o.token, link: orderLink(env.PUBLIC_URL, o) };
  }),
);
app.get("/api/orders/:token", orderRoute(async (req) => orderView(await orderOf(req))));
app.post(
  "/api/orders/:token/prepare",
  orderRoute(async (req) => {
    const { wallet, amount } = req.body ?? {};
    return orderView(await prepareOrder(String(req.params.token), String(wallet ?? ""), String(amount ?? "")));
  }),
);
app.post("/api/orders/:token/granted", orderRoute(async (req) => orderView(await confirmGrant(String(req.params.token)))));
app.post(
  "/api/orders/:token/:action",
  orderRoute(async (req) => {
    const action = String(req.params.action);
    if (action !== "pause" && action !== "resume" && action !== "stop") throw new Error("Pause, resume or stop.");
    return orderView(await changeOrder(await orderOf(req), action));
  }),
);

app.get("/api/drive/:id/corridor-quote", corridorQuoteHandler);
app.post("/api/corridor", corridorSubmitHandler);
app.get("/api/corridor/:id", corridorStatusHandler);

app.get("/api/drive/:id", async (req, res) => {
  // a code ("5SgW6W") or, for links shared before codes, a plain number
  const id = parseDriveRef(String(req.params.id)) ?? 0;
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Bad drive id." });
  try {
    const onchain = await readDrive(BigInt(id));
    if (onchain.destination === "0x0000000000000000000000000000000000000000") {
      return res.status(404).json({ error: "No such drive." });
    }
    const home = chainOfDrive(id)!;
    const onCelo = home.key === "celo";
    const local = await getDrive(id);
    const bill = await getBill(id);
    const purchase = await getPurchase(id);
    const toAgent = onchain.destination.toLowerCase() === account.address.toLowerCase();
    const u = typeof req.query.u === "string" ? req.query.u : "";
    let you = null as null | { seq: number; count: number; paid: number; amount: string; dueAt: number };
    if (u && await hasPlan(id)) {
      await reconcileInstalments(id);
      const next = await nextInstalment(id, u);
      const { total, paid } = await planCountFor(id, u);
      if (next && total) you = { seq: next.seq, count: total, paid, amount: next.amount, dueAt: next.due_at };
    }
    res.json({
      you,
      id,
      code: driveCode(id),
      label: onchain.label,
      token: tokenOfDrive(id, onchain.token) ?? (await readTokenInfo(onchain.token, home)),
      destination: onchain.destination,
      collector: onchain.collector,
      target: onchain.target.toString(),
      raised: onchain.raised.toString(),
      deadline: Number(onchain.deadline),
      closed: onchain.closed,
      // The chain the drive lives on, and the number its own contract knows it by.
      chain: chainPublicLite(home),
      onchainId: onchainId(id).toString(),
      earmark: home.earmark,
      tag: onCelo ? env.ATTRIBUTION_TAG : "",
      chainId: home.id,
      rpcUrl: home.publicRpc,
      explorer: home.explorer,
      chat: local ? { collectorName: local.collector_name } : null,
      // A bill drive: the provider, a masked number, and how the payment went. The electricity token is
      // only posted to the group that paid for it, or shown to the wallet that opened the drive.
      bill: bill
        ? {
            provider: providerLabel(bill),
            category: bill.category,
            number: maskNumber(bill.billers_code),
            naira: bill.naira_amount,
            amountLabel: billAmount(bill),
            status: bill.status,
            settleTx: bill.settle_tx || null,
            // Opened from a wallet on the website, not by the bot in a group: the opener signs to see the receipt.
            openedOnWeb: onchain.collector.toLowerCase() !== account.address.toLowerCase(),
          }
        : null,
      // A purchase through Bitrefill: what, for whom (masked), and how it went. Never the gift card code.
      purchase: purchase
        ? { ...purchasePublic(purchase), openedOnWeb: onchain.collector.toLowerCase() !== account.address.toLowerCase() }
        : null,
      // A drive that pays Earmark's wallet with nothing behind it: nothing would ever pay it out.
      unattached: toAgent && !bill && !purchase,
      // Other coins this drive can be paid in; Earmark swaps them into the drive's coin on Textile.
      payOptions: onCelo ? payOptions(tokenByAddress(onchain.token)) : [],
      // Ripio serves this coin: the page builds the payer's on-ramp link with their own wallet, and
      // the payee gets an off-ramp link for what the drive has paid them.
      ramp: (() => {
        const t = onCelo ? tokenByAddress(onchain.token) : undefined;
        if (!t || !rampCountry(t.symbol)) return null;
        return { country: rampCountry(t.symbol), offramp: offrampUrl(t.symbol, formatUnits(onchain.raised, t.decimals)) };
      })(),
      // Opens again every month: which day, whether paused, and this month's drive.
      repeat: await (async () => {
        const r = await repeatForDrive(id);
        if (!r) return null;
        return {
          day: r.day,
          paused: !!r.paused,
          nextOn: r.paused ? null : nextOpening(new Date(), r.day, r.hour_utc, r.last_period),
          latest: driveCode(r.last_drive),
          setUpOn: r.created_by.startsWith("wallet:") ? "web" : "telegram",
          note: r.note,
          // Members paying automatically from their own wallets, and whether new ones can join.
          orders: {
            enabled: onCelo && ordersEnabled() && !!orderCoin(onchain.token),
            count: (await ordersForRepeat(r.id)).filter((o) => o.status === "active").length,
          },
        };
      })(),
      payments: (await paymentsFor(id)).map((p) => ({
        tx: p.tx_hash,
        payer: p.payer,
        name: memoName(p.memo, p.payer),
        amount: p.amount,
        block: p.block,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: (e as Error).message });
  }
});

if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(path.join(webDist, "index.html"));
  });
}

export function startServer() {
  return app.listen(env.PORT, () => console.log(`server on :${env.PORT} (${env.PUBLIC_URL})`));
}
