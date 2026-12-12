import type { Request, RequestHandler } from "express";
import { getAddress, isAddress, parseUnits, zeroAddress, type Address } from "viem";
import { verifySelfRequest } from "./agentGate.js";
import { billRow, BILL_COINS, checkBillInput, priceBill, priceIntlBill, type BillCoin } from "./billService.js";
import { account, createDriveOnchain } from "./chain.js";
import { env, tokenBySymbol } from "./config.js";
import { chainByKey, celoChain, liveChains, type ChainDef } from "./chains.js";
import { getMeta, insertBill, insertDrive, setMeta } from "./db.js";
import { driveCode, parseDriveRef } from "./driveCode.js";
import { purchaseCode, quoteShop, recordPurchase, shopUnavailable } from "./shop.js";

/**
 * Earmark for other agents. A registered Self agent can open a drive, or a bill drive, with one signed
 * request and no gas of its own: Earmark opens it on Celo and pays the gas. The drive is the same
 * contract every person's drive is: the destination is locked when it opens, and nobody can move it.
 *
 * Opening costs Earmark gas, so it is limited per agent and in total per day, and only a verified
 * Self agent may do it. Reading a drive and paying one over x402 need no identity at all.
 */

export const LIMITS = { perAgentPerDay: 5, allPerDay: 50, maxUsd: 5_000 };

const today = () => new Date().toISOString().slice(0, 10);

/** Counts one opening against the agent's and the day's limit, or throws when either is used up. */
export async function takeSlot(agentId: number): Promise<void> {
  const day = today();
  const mineKey = `agentapi:${day}:${agentId}`;
  const allKey = `agentapi:${day}:all`;
  const mine = Number((await getMeta(mineKey)) ?? 0);
  const all = Number((await getMeta(allKey)) ?? 0);
  if (mine >= LIMITS.perAgentPerDay) throw Object.assign(new Error(`An agent may open ${LIMITS.perAgentPerDay} drives a day. Try again tomorrow.`), { status: 429 });
  if (all >= LIMITS.allPerDay) throw Object.assign(new Error("Earmark has opened as many agent drives as it will today. Try again tomorrow."), { status: 429 });
  await setMeta(mineKey, String(mine + 1));
  await setMeta(allKey, String(all + 1));
}

export type DriveRequest = { coin: string; destination: string; amount: string; label: string; chain?: string };

/** The chain a request names, Celo when it names none. Only live chains are accepted. */
export function chainFor(raw: unknown): ChainDef {
  if (raw === undefined || raw === null || raw === "") return celoChain();
  const c = chainByKey(String(raw));
  const live = liveChains();
  if (!c || !c.earmark) throw new Error(`Earmark is live on ${live.map((l) => l.key).join(", ")}. Leave chain out for Celo.`);
  return c;
}

/** Checks an open-a-drive request without touching the chain. Exported for tests. */
export function checkDriveRequest(b: Partial<DriveRequest>) {
  const chain = chainFor(b.chain);
  const list = Object.values(chain.tokens);
  const token = list.find((t) => t.symbol.toLowerCase() === String(b.coin ?? "").toLowerCase());
  if (!token) throw new Error(`Name a coin Earmark offers on ${chain.name}: ${list.map((t) => t.symbol).join(", ")}.`);
  if (!b.destination || !isAddress(b.destination) || b.destination.toLowerCase() === zeroAddress) {
    throw new Error("Give the wallet the money is locked to, as a 0x address.");
  }
  const destination = getAddress(b.destination);
  if (destination.toLowerCase() === account.address.toLowerCase()) {
    throw new Error("A drive that pays Earmark's own wallet needs a bill or a purchase behind it. Use /api/agent/bill-drives or /api/agent/shop-drives.");
  }
  const label = String(b.label ?? "").trim();
  if (label.length < 3 || label.length > 80) throw new Error("Give the drive a label of 3 to 80 characters.");
  let target: bigint;
  try {
    target = parseUnits(String(b.amount ?? ""), token.decimals);
  } catch {
    throw new Error("Give the amount in the coin, like \"25\" or \"12.50\".");
  }
  if (target <= 0n) throw new Error("The amount must be more than zero.");
  // Stablecoins only, so a coin's units are close to a dollar or a local currency; cap the dollar ones.
  if (["USDT", "USDC", "USAT"].includes(token.symbol) && target > parseUnits(String(LIMITS.maxUsd), token.decimals)) {
    throw new Error(`An agent may open a drive of up to ${LIMITS.maxUsd} ${token.symbol}.`);
  }
  return { token, destination, label, target, chain };
}

function links(id: number, chain: ChainDef = celoChain()) {
  const code = driveCode(id);
  return {
    id,
    code,
    chain: chain.key,
    page: `${env.PUBLIC_URL}/d/${code}`,
    api: `${env.PUBLIC_URL}/api/drive/${code}`,
    // x402 settles on Celo; a drive elsewhere is paid from a wallet on its page.
    pay: chain.key === "celo" ? `${env.PUBLIC_URL}/x402/drive/${code}?amt=<amount>&name=<name>` : null,
  };
}

function fail(res: Parameters<RequestHandler>[1], e: unknown) {
  const status = (e as { status?: number }).status ?? 400;
  res.status(status).json({ error: (e as Error).message });
}

export const openDriveHandler: RequestHandler = async (req, res) => {
  try {
    const agent = await verifySelfRequest(req as Request & { rawBody?: Buffer });
    const d = checkDriveRequest((req.body ?? {}) as Partial<DriveRequest>);
    await takeSlot(agent.agentId);
    const { id, hash } = await createDriveOnchain({ token: d.token.address, destination: d.destination, target: d.target, deadline: 0n, label: d.label, chain: d.chain });
    await insertDrive({
      id: Number(id),
      chat_id: `agent:${agent.agentId}`,
      label: d.label,
      token: d.token.address,
      destination: d.destination,
      target: d.target.toString(),
      deadline: 0,
      collector_tg: null,
      collector_name: `Self agent ${agent.agentId}`,
      created_tx: hash,
    });
    res.json({ ...links(Number(id), d.chain), tx: hash, coin: d.token.symbol, destination: d.destination, target: d.target.toString(), openedFor: `Self agent ${agent.agentId}` });
  } catch (e) {
    fail(res, e);
  }
};

export type BillDriveRequest =
  | { coin: string; provider: string; number: string; naira: number }
  | { coin: string; country: string; operator: string; plan: string; number: string };

export const openBillDriveHandler: RequestHandler = async (req, res) => {
  try {
    const agent = await verifySelfRequest(req as Request & { rawBody?: Buffer });
    const b = (req.body ?? {}) as Record<string, unknown>;
    const coin = BILL_COINS.find((c) => c === String(b.coin ?? "USDT").toUpperCase()) as BillCoin | undefined;
    if (!coin) throw new Error("A bill drive collects USAT or USDT.");
    const q = b.country
      ? await priceIntlBill(String(b.country), String(b.operator ?? ""), String(b.plan ?? ""), String(b.number ?? ""), coin)
      : await (async () => {
          const input = checkBillInput(String(b.provider ?? ""), String(b.number ?? ""), Number(b.naira));
          if (!input.ok) throw new Error(input.error);
          return priceBill(input.provider, input.number, Number(b.naira), coin);
        })();
    await takeSlot(agent.agentId);
    const token = tokenBySymbol(coin)!;
    const destination = account.address as Address;
    const { id, hash } = await createDriveOnchain({ token: token.address, destination, target: q.target, deadline: 0n, label: q.label });
    const driveId = Number(id);
    await insertDrive({
      id: driveId,
      chat_id: `agent:${agent.agentId}`,
      label: q.label,
      token: token.address,
      destination,
      target: q.target.toString(),
      deadline: 0,
      collector_tg: null,
      collector_name: `Self agent ${agent.agentId}`,
      created_tx: hash,
    });
    await insertBill(billRow(driveId, q.bill, q.quoted, coin));
    res.json({
      ...links(driveId),
      tx: hash,
      coin,
      target: q.target.toString(),
      bill: q.label,
      note: "When the drive is full Earmark pays the bill through AbaPay. Unused money goes back to whoever paid; if the bill cannot be paid, everyone is refunded.",
      openedFor: `Self agent ${agent.agentId}`,
    });
  } catch (e) {
    fail(res, e);
  }
};

export type ShopDriveRequest = { product: string; value: number; phone?: string; chain?: string };

/**
 * A drive that buys a phone top-up or a gift card through Bitrefill once it fills, on any live chain.
 * The gift card's code is only for the agent that opened it: GET /api/agent/shop-drives/:id/code, signed.
 */
export const openShopDriveHandler: RequestHandler = async (req, res) => {
  try {
    const agent = await verifySelfRequest(req as Request & { rawBody?: Buffer });
    const b = (req.body ?? {}) as Partial<ShopDriveRequest>;
    const q = await quoteShop({ product: String(b.product ?? ""), value: Number(b.value), phone: b.phone ? String(b.phone) : undefined, chain: b.chain ? String(b.chain) : undefined });
    const why = await shopUnavailable(q.chain.key);
    if (why) throw Object.assign(new Error(why), { status: 503 });
    await takeSlot(agent.agentId);
    const destination = account.address as Address;
    const { id, hash } = await createDriveOnchain({ token: q.coin.address, destination, target: q.target, deadline: 0n, label: q.label, chain: q.chain });
    const driveId = Number(id);
    await insertDrive({
      id: driveId,
      chat_id: `agent:${agent.agentId}`,
      label: q.label,
      token: q.coin.address,
      destination,
      target: q.target.toString(),
      deadline: 0,
      collector_tg: null,
      collector_name: `Self agent ${agent.agentId}`,
      created_tx: hash,
    });
    await recordPurchase(driveId, q);
    res.json({
      ...links(driveId, q.chain),
      tx: hash,
      coin: q.coin.symbol,
      target: q.target.toString(),
      buys: q.label,
      kind: q.kind,
      paidOn: q.route.payOn,
      note:
        q.kind === "gift"
          ? "When the drive is full Earmark buys the gift card through Bitrefill. Fetch the code with a signed GET to /api/agent/shop-drives/{id}/code. Unused money goes back to whoever paid; if it cannot be bought, everyone is refunded."
          : "When the drive is full Earmark buys the top-up through Bitrefill and it lands on the phone. Unused money goes back to whoever paid; if it cannot be bought, everyone is refunded.",
      openedFor: `Self agent ${agent.agentId}`,
    });
  } catch (e) {
    fail(res, e);
  }
};

export const shopCodeHandler: RequestHandler = async (req, res) => {
  try {
    const agent = await verifySelfRequest(req as Request & { rawBody?: Buffer });
    const id = parseDriveRef(String(req.params.id ?? ""));
    if (id === null || id === undefined) throw new Error("Give the drive's number or code.");
    res.json({ code: await purchaseCode(id, { agentId: agent.agentId }) });
  } catch (e) {
    fail(res, e);
  }
};
