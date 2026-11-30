import { randomUUID } from "node:crypto";

/**
 * Agent Vault's wallet paying a buy route for Earmark. The wallet is held by Agent Vault and
 * funded by the owner; Earmark never sees its key. The owner's agent card sets the spending rules
 * (per-payment cap, daily limit, approved sellers), and Agent Vault refuses anything outside them.
 *
 * The wallet pays only routes sold on buy (https://gateway.usebuy.ai), on Celo, in USDC, USD₮ or
 * USA₮. Each payment also counts against the plan's monthly payment quota, so Earmark sends at most
 * AGENT_VAULT_DAILY of them a day and pays the rest from its own wallet as before.
 *
 * Docs: https://docs.agentvault.io/dashboard/wallet and /reference/http-api (Wallet payments).
 */

export const VAULT_NOTE = "agent vault";

/** The wallet handle from Agent Vault's token catalog, av_wallet_<userId>. */
export function vaultWallet(): string | null {
  const w = process.env.AGENT_VAULT_WALLET?.trim();
  if (!w || !/^av_wallet_[A-Za-z0-9_-]+$/.test(w)) return null;
  if (!process.env.SELF_AGENT_PAY_API_KEY || !process.env.SELF_AGENT_PAY_PROXY_URL) return null;
  return w;
}

/** How many buy calls a day may go through the vault. Default 3, about 90 a month, under Plus's 100. */
export function vaultDailyLimit(): number {
  const n = Number(process.env.AGENT_VAULT_DAILY ?? 3);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** The proxy's HTTP origin: wss://proxy.agentvault.io/v1 answers payments at https://proxy.agentvault.io. */
export function proxyOrigin(proxyUrl: string): string {
  const u = new URL(proxyUrl);
  u.protocol = u.protocol === "ws:" ? "http:" : "https:";
  return u.origin;
}

export type VaultPayment =
  | { outcome: "paid"; status: number; body: string; txHash: string | null; amount: string | null }
  | { outcome: "pending" | "unpaid" | "refused"; reason: string };

/**
 * One payment through the vault. Never throws for a refusal; the caller falls back to its own
 * wallet. A pending payment (it needs the owner's approval) is not waited for.
 */
export async function payThroughVault(req: {
  url: string;
  method: "GET" | "POST";
  body?: string;
  maxAmount: string;
  token: string;
}): Promise<VaultPayment> {
  const card = vaultWallet();
  if (!card) return { outcome: "refused", reason: "Agent Vault wallet is not set up" };
  const origin = proxyOrigin(process.env.SELF_AGENT_PAY_PROXY_URL!);
  let r: Response;
  try {
    r = await fetch(`${origin}/v1/wallet/pay`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SELF_AGENT_PAY_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        card,
        url: req.url,
        method: req.method,
        ...(req.body !== undefined ? { body: req.body, contentType: "application/json" } : {}),
        maxAmount: req.maxAmount,
        token: req.token,
        // A fresh key per call: the same key never pays twice, and a call is never repeated.
        idempotencyKey: `earmark_${randomUUID().replace(/-/g, "")}`.slice(0, 64),
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    return { outcome: "refused", reason: `Agent Vault did not answer: ${(e as Error).message}` };
  }
  const j = (await r.json().catch(() => ({}))) as {
    outcome?: string;
    code?: string;
    message?: string;
    httpStatus?: number;
    txHash?: string | null;
    amount?: string | null;
    body?: string;
  };
  if (r.status === 202 || j.outcome === "pending") return { outcome: "pending", reason: "waiting for the owner's approval" };
  if (j.outcome === "paid") {
    return { outcome: "paid", status: j.httpStatus ?? 200, body: j.body ?? "", txHash: j.txHash ?? null, amount: j.amount ?? null };
  }
  return { outcome: j.outcome === "unpaid" ? "unpaid" : "refused", reason: j.code ?? j.message ?? `HTTP ${r.status}` };
}
