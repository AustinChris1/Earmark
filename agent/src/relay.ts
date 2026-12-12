import { decodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { account } from "./chain.js";

/**
 * Relay (relay.link) moves dollars between chains in about a second, for a few cents. Earmark uses it
 * for one thing: Bitrefill cannot be paid on Celo, so a top-up's cost is bridged from the agent's
 * Celo wallet to its own wallet on Base just before paying Bitrefill there, and bridged back if
 * Bitrefill refunds. No account and no key: a quote is a list of transactions for the agent to sign.
 *
 * Relay is trusted with the money only for the second it is in flight. Every transaction it hands
 * over is checked before it is signed: the right chain, from the agent, no native value, and an
 * approval for no more than the quote says goes in.
 *
 * Docs: https://docs.relay.link
 */

const API = process.env.RELAY_API ?? "https://api.relay.link";

export type RelayTx = { to: Address; data: Hex; value: string; chainId: number; from?: Address };
export type RelayQuote = {
  requestId: Hex;
  steps: { id: string; kind: string; items: { data: RelayTx }[] }[];
  /** Smallest units of the coin that leaves. */
  amountIn: bigint;
  /** Smallest units of the coin that arrives. */
  amountOut: bigint;
  seconds: number;
};

export class RelayError extends Error {}

type Raw = {
  requestId?: Hex;
  steps?: { id: string; kind: string; requestId?: Hex; items: { data: RelayTx }[] }[];
  details?: { currencyIn?: { amount?: string }; currencyOut?: { amount?: string }; timeEstimate?: number };
  message?: string;
};

/** A quote to move `amount` of one coin to another chain, landing in the agent's own wallet. */
export async function quote(q: {
  fromChain: number;
  toChain: number;
  fromToken: Address;
  toToken: Address;
  amount: bigint;
  /** EXACT_OUTPUT: `amount` is what must arrive. EXACT_INPUT: what leaves. */
  trade: "EXACT_OUTPUT" | "EXACT_INPUT";
}): Promise<RelayQuote> {
  const r = await fetch(`${API}/quote`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      user: account.address,
      recipient: account.address,
      originChainId: q.fromChain,
      destinationChainId: q.toChain,
      originCurrency: q.fromToken,
      destinationCurrency: q.toToken,
      amount: q.amount.toString(),
      tradeType: q.trade,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await r.json().catch(() => ({}))) as Raw;
  if (!r.ok || !body.steps?.length) throw new RelayError(body.message ?? `Relay answered ${r.status}.`);
  const amountIn = BigInt(body.details?.currencyIn?.amount ?? "0");
  const amountOut = BigInt(body.details?.currencyOut?.amount ?? "0");
  if (amountIn <= 0n || amountOut <= 0n) throw new RelayError("Relay's quote has no amounts.");
  const requestId = body.requestId ?? body.steps.find((s) => s.requestId)?.requestId;
  if (!requestId) throw new RelayError("Relay's quote has no request id.");
  const out: RelayQuote = { requestId, steps: body.steps, amountIn, amountOut, seconds: body.details?.timeEstimate ?? 0 };
  checkQuote(out, q.fromChain, q.fromToken, q.amount, q.trade);
  return out;
}

/**
 * Refuses a quote that would do anything but what was asked. Exported for tests.
 * Every step is a transaction on the origin chain from the agent with no native value; an approval
 * is for the coin that leaves and for no more than leaves; an exact-output quote delivers at least
 * what was asked, an exact-input one takes no more than was offered.
 */
export function checkQuote(q: RelayQuote, fromChain: number, fromToken: Address, amount: bigint, trade: "EXACT_OUTPUT" | "EXACT_INPUT") {
  if (trade === "EXACT_OUTPUT" && q.amountOut < amount) throw new RelayError("Relay would deliver less than asked.");
  if (trade === "EXACT_INPUT" && q.amountIn > amount) throw new RelayError("Relay would take more than offered.");
  for (const s of q.steps) {
    if (s.kind !== "transaction") throw new RelayError(`Relay asked for a ${s.kind} step; only transactions are signed.`);
    for (const { data: tx } of s.items) {
      if (tx.chainId !== fromChain) throw new RelayError("A Relay step is on the wrong chain.");
      if (tx.from && tx.from.toLowerCase() !== account.address.toLowerCase()) throw new RelayError("A Relay step is from another wallet.");
      if (BigInt(tx.value || "0") !== 0n) throw new RelayError("A Relay step sends native coin.");
      if (s.id === "approve") {
        if (tx.to.toLowerCase() !== fromToken.toLowerCase()) throw new RelayError("Relay's approval is for another coin.");
        const call = decodeFunctionData({ abi: erc20Abi, data: tx.data });
        if (call.functionName !== "approve") throw new RelayError("Relay's approval step is not an approval.");
        if ((call.args[1] as bigint) > q.amountIn) throw new RelayError("Relay's approval is for more than the quote takes.");
      }
    }
  }
}

type Sender = {
  sendTransaction(tx: { to: Address; data: Hex; value: bigint }): Promise<Hex>;
  waitForTransactionReceipt(a: { hash: Hex }): Promise<{ status: "success" | "reverted" }>;
};

/**
 * Signs and sends a quote's steps in order. `onDeposit` gets the hash of the step that moves the
 * money before it is waited on, so the caller can record that money may be in flight. Throws before
 * the deposit is sent if anything fails, in which case nothing moved.
 */
export async function send(q: RelayQuote, w: Sender, onDeposit: (hash: Hex) => Promise<void>): Promise<Hex[]> {
  const hashes: Hex[] = [];
  for (const s of q.steps) {
    for (const { data: tx } of s.items) {
      const moves = s.id !== "approve";
      const hash = await w.sendTransaction({ to: tx.to, data: tx.data, value: 0n });
      if (moves) await onDeposit(hash);
      const r = await w.waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new RelayError(`Relay step ${s.id} reverted (${hash}).`);
      hashes.push(hash);
    }
  }
  return hashes;
}

export type RelayPhase = "success" | "refunded" | "pending";

/** Where a bridge stands. A failed fill is refunded to the origin by Relay, so it reads as pending until that lands. */
export async function status(requestId: Hex): Promise<RelayPhase> {
  const r = await fetch(`${API}/intents/status/v3?requestId=${requestId}`, { signal: AbortSignal.timeout(15_000) });
  const body = (await r.json().catch(() => ({}))) as { status?: string };
  return phaseOf(body.status);
}

/** Exported for tests. */
export function phaseOf(s: string | undefined): RelayPhase {
  const v = String(s ?? "").toLowerCase();
  if (v === "success") return "success";
  if (v === "refund" || v === "refunded") return "refunded";
  return "pending";
}

/** Waits for a bridge to land, up to `ms`. */
export async function settle(requestId: Hex, ms = 90_000): Promise<RelayPhase> {
  const until = Date.now() + ms;
  for (;;) {
    const p = await status(requestId).catch(() => "pending" as const);
    if (p !== "pending" || Date.now() > until) return p;
    await new Promise((r) => setTimeout(r, 3_000));
  }
}
