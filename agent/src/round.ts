import { formatUnits, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import { tokenBySymbol } from "./config.js";
import { routeFor, TEXTILE_MIN_BUY } from "./corridor.js";

/**
 * One thrift round: on a set date, tracked USD₮ is swapped to the round's coin and sent to the
 * address locked when the round opened. A USD₮ round needs no swap. Nothing else in the agent wallet is eligible. A restart
 * after the swap only retries the payout.
 */

/** Public attribution code for Agents Open for Business. Not a secret. */
export const OPEN_BUSINESS_TAG = "celo_75d27c717f3d";

/** Passed to Altana beside its own code. Lowercase, digits and underscores, each at most 32. */
export const ALTANA_APP_CODE = ["earmark", OPEN_BUSINESS_TAG] as const;

/**
 * Wallets that are this team, or that this team funded. A round that pays one of these is not an
 * outside payment. 0x909e is a historical demo payee; remove it only if that person is named.
 */
export const KNOWN_TEAM: readonly Address[] = [
  "0xc4f8f7507f4d573830f09b73086ce3ffdc0e4787",
  "0x178977E82c4Df50D5a7465F4495170DFF9275363",
  "0xBE4361D24d578996B460bCf2751Eb499006241F2",
  "0x93316de31b4f891c56cf3b65a3f96aa6b04192ae",
  "0xdce4E8055617d613B4311BD97fba0FE2926602B0",
  "0x909e4e085Ea683194b8611b721b94EF9DE1e45cA",
];

/** A seat is one x402 payment into the round. Sized so it can clear Textile's 1-unit floor. */
export const SEAT_MIN = 1_000_000n;
/** One request cannot ask for more than this. */
export const SEAT_MAX = 5_000_000n;
/** Recorded seats plus a confirmed session pull cannot pass this. Stops a bug requesting thousands. */
export const SEAT_HARD_TOTAL = 100_000_000n;

const TEAM = new Set(KNOWN_TEAM.map((a) => a.toLowerCase()));

export function isTeamRecipient(addr: string, extra: readonly Address[] = []): boolean {
  const k = addr.toLowerCase();
  if (TEAM.has(k)) return true;
  return extra.some((a) => a.toLowerCase() === k);
}

/** USD₮ plus every coin Textile quotes directly for USD₮, so a payout is one swap at most. */
export const ROUND_COINS = ["USDT", "USAT", "USDC", "cNGN", "wARS", "wBRL", "wCOP", "IDRX"].filter(
  (c) => c === "USDT" || routeFor(tokenBySymbol("USDT"), tokenBySymbol(c)) === "direct",
);

/** The coin a person would recognise: USD₮ and USA₮ rather than their tickers. */
export function coinLabel(symbol: string): string {
  return symbol === "USDT" ? "USD₮" : symbol === "USAT" ? "USA₮" : symbol;
}

/** Finds a payout coin from what someone typed, in any case, with or without the ₮. */
export function roundCoin(typed: string): string | null {
  const t = typed.replace(/₮/g, "T").toLowerCase();
  return ROUND_COINS.find((c) => c.toLowerCase() === t) ?? null;
}

export type RoundPhase = "new" | "funded" | "swapping" | "swapped" | "paid";

export type Seat = { nonce: Hex; payer: Address; amount: bigint };

export type RefundLine = { to: Address; amount: bigint; tx?: Hex };

export type RoundState = {
  phase: RoundPhase;
  stopped?: boolean;
  recipient: Address;
  /** The coin the recipient receives. Rounds opened before this field paid cNGN. */
  coin: string;
  /** Exact amount of `coin` the recipient receives, in its atomic units. */
  amount: bigint;
  due: string;
  label: string;
  chatId: string;
  openerTg: string;
  sessionFrom?: Address;
  sessionPull?: bigint;
  sessionTx?: Hex;
  /** Set before the session transfer is sent. Cleared only when that transfer is confirmed or has thrown. */
  pullPending?: boolean;
  seats: Seat[];
  /** USD₮ the quote said the swap would spend. Leftover tracked funds are refunded against this. */
  spend?: bigint;
  swapTx?: Hex;
  received?: bigint;
  payoutTx?: Hex;
  refunds?: RefundLine[];
};

export type RoundDeps = {
  tagOk: boolean;
  /** Runtime addresses (the agent, the auto-pay wallet) added to the denylist. */
  team: Address[];
  hourUtc: number;
  balanceOf: () => Promise<bigint>;
  /** The round pays out in USD₮ itself, so there is nothing to swap. */
  direct: boolean;
  quoteExactOut: (amount: bigint) => Promise<{ takerPays: bigint }>;
  swapExactOut: (amount: bigint, onSent: (hash: Hex) => Promise<void>) => Promise<{ swapHash: Hex; received: bigint }>;
  readSwap: (hash: Hex) => Promise<{ ok: boolean; received: bigint }>;
  transferPayout: (to: Address, amount: bigint, onSent: (hash: Hex) => Promise<void>) => Promise<Hex>;
  transferUsdt: (to: Address, amount: bigint, onSent: (hash: Hex) => Promise<void>) => Promise<Hex>;
  seatSettled: (seat: Seat) => Promise<boolean>;
  persist: (state: RoundState) => Promise<void>;
};

export type RoundOutcome = {
  status: "idle" | "refused" | "short" | "paid";
  reason: string;
  have?: bigint;
  need?: bigint;
  payoutTx?: Hex;
  received?: bigint;
  state: RoundState;
};

export function roundDue(now: Date, due: string, hourUtc: number): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return false;
  const day = now.toISOString().slice(0, 10);
  if (day < due) return false;
  if (day === due && now.getUTCHours() < hourUtc) return false;
  return true;
}

/** USD₮ already recorded for this round. A session pull counts only after its transaction is known. */
export function trackedRecorded(state: RoundState): bigint {
  const session = state.sessionTx && state.sessionPull ? state.sessionPull : 0n;
  return state.seats.reduce((sum, s) => sum + s.amount, session);
}

export function parseSeatAmount(amt: string | undefined): bigint {
  const human = amt && amt.trim() ? amt.trim() : "5";
  if (!/^\d+(\.\d{1,6})?$/.test(human)) throw new Error("The seat amount must be a number of USD₮.");
  const amount = parseUnits(human, 6);
  if (amount < SEAT_MIN) throw new Error("A round seat is at least 1 USD₮.");
  if (amount > SEAT_MAX) throw new Error("A round seat is at most 5 USD₮.");
  return amount;
}

/** Remembers a seat. The same nonce is a no-op, so a replay cannot be counted twice. */
export function recordSeat(state: RoundState, seat: Seat, enforceCap = true): { state: RoundState; error?: string } {
  if (state.seats.some((s) => s.nonce.toLowerCase() === seat.nonce.toLowerCase())) return { state };
  if (seat.amount < SEAT_MIN) return { state, error: "A round seat is at least 1 USD₮." };
  if (seat.amount > SEAT_MAX) return { state, error: "A round seat is at most 5 USD₮." };
  if (enforceCap && trackedRecorded(state) + seat.amount > SEAT_HARD_TOTAL) {
    return { state, error: "This seat would put the round over its cap." };
  }
  return { state: { ...state, seats: [...state.seats, seat] } };
}

/**
 * Splits leftover tracked USD₮ back to the addresses it came from. Dust goes to the largest source.
 * A zero line is dropped. Earmark keeps none of it.
 */
export function refundShares(
  tracked: bigint,
  spend: bigint,
  sources: { to: Address; amount: bigint }[],
): RefundLine[] {
  if (tracked <= 0n || spend > tracked || sources.length === 0) return [];
  const leftover = tracked - spend;
  if (leftover === 0n) return [];
  const lines = sources.map((s) => ({ to: s.to, amount: (leftover * s.amount) / tracked }));
  const given = lines.reduce((sum, l) => sum + l.amount, 0n);
  const dust = leftover - given;
  if (dust > 0n) {
    let i = 0;
    for (let k = 1; k < sources.length; k++) if (sources[k].amount > sources[i].amount) i = k;
    lines[i].amount += dust;
  }
  const merged = new Map<string, bigint>();
  for (const line of lines) {
    if (line.amount <= 0n) continue;
    const key = line.to.toLowerCase();
    merged.set(key, (merged.get(key) ?? 0n) + line.amount);
  }
  return [...merged.entries()].map(([to, amount]) => ({ to: getAddress(to), amount }));
}

export type ParsedRound =
  | { kind: "status" }
  | { kind: "stop" }
  | { kind: "open"; recipient: Address; amount: bigint; coin: string; due: string; label: string }
  | { kind: "error"; error: string };

const USAGE = "Send /round <address> <amount> <coin> <YYYY-MM-DD> [label], for example /round 0x… 100 USDT 2026-12-15 Maya.";

export function parseRound(raw: string): ParsedRound {
  const text = raw.trim();
  if (!text) return { kind: "status" };
  if (/^stop$/i.test(text)) return { kind: "stop" };
  const parts = text.split(/\s+/);
  const [recipient, amountStr] = parts;
  // The coin is optional: "/round 0x… 1500 2026-12-01" is the original naira form.
  const coinGiven = parts[2] !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(parts[2]);
  const coinTyped = coinGiven ? parts[2] : "cNGN";
  const due = coinGiven ? parts[3] : parts[2];
  const labelParts = parts.slice(coinGiven ? 4 : 3);
  if (!recipient || !amountStr || !due) return { kind: "error", error: USAGE };
  if (!isAddress(recipient, { strict: false })) return { kind: "error", error: "That is not a wallet address." };
  const coin = roundCoin(coinTyped);
  if (!coin) {
    return { kind: "error", error: `A round can pay out in ${ROUND_COINS.map(coinLabel).join(", ")}.` };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !realDate(due)) {
    return { kind: "error", error: "The date must be YYYY-MM-DD." };
  }
  const token = tokenBySymbol(coin)!;
  let amount: bigint;
  try {
    if (!/^\d+(\.\d+)?$/.test(amountStr)) throw new Error("bad");
    amount = parseUnits(amountStr, token.decimals);
  } catch {
    return { kind: "error", error: `The amount must be a number of ${coinLabel(coin)}, for example 100.` };
  }
  if (amount <= 0n) return { kind: "error", error: "The amount must be more than zero." };
  if (coin !== "USDT" && amount < TEXTILE_MIN_BUY) {
    return { kind: "error", error: `Textile will not swap that little ${coinLabel(coin)}.` };
  }
  const label = (labelParts.join(" ").trim() || "Thrift round").slice(0, 80);
  return { kind: "open", recipient: getAddress(recipient), amount, coin, due, label };
}

function realDate(due: string): boolean {
  const [y, m, d] = due.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function clone(state: RoundState): RoundState {
  return {
    ...state,
    seats: state.seats.map((s) => ({ ...s })),
    refunds: state.refunds?.map((r) => ({ ...r })),
  };
}

async function confirmedSources(state: RoundState, deps: RoundDeps): Promise<{ to: Address; amount: bigint }[]> {
  const sources: { to: Address; amount: bigint }[] = [];
  if (state.sessionPull && state.sessionTx && state.sessionFrom) {
    sources.push({ to: state.sessionFrom, amount: state.sessionPull });
  }
  for (const seat of state.seats) {
    if (await deps.seatSettled(seat)) sources.push({ to: seat.payer, amount: seat.amount });
  }
  return sources;
}

async function finish(state: RoundState, deps: RoundDeps): Promise<RoundOutcome> {
  const received = state.received ?? 0n;
  if (received <= 0n) {
    return {
      status: "refused",
      reason: `The swap delivered no ${coinLabel(state.coin)}. The round will not swap again.`,
      state,
    };
  }
  if (state.spend === undefined) {
    if (!state.payoutTx) {
      await deps.transferPayout(state.recipient, received, async (hash) => {
        state.payoutTx = hash;
        await deps.persist(state);
      });
    }
    return {
      status: "refused",
      reason: "The swap spend was not recorded, so unused USD₮ stayed put.",
      state,
    };
  }
  if (!state.payoutTx) {
    await deps.transferPayout(state.recipient, received, async (hash) => {
      state.payoutTx = hash;
      await deps.persist(state);
    });
  }
  const sources = await confirmedSources(state, deps);
  const tracked = sources.reduce((sum, s) => sum + s.amount, 0n);
  const spend = state.spend ?? 0n;
  if (!state.refunds) {
    state.refunds = refundShares(tracked, spend > tracked ? tracked : spend, sources);
    await deps.persist(state);
  }
  for (const line of state.refunds) {
    if (line.tx || line.amount <= 0n) continue;
    await deps.transferUsdt(line.to, line.amount, async (hash) => {
      line.tx = hash;
      await deps.persist(state);
    });
  }
  state.phase = "paid";
  await deps.persist(state);
  const human = formatUnits(received, tokenBySymbol(state.coin)?.decimals ?? 6);
  return {
    status: "paid",
    reason: `${human} ${coinLabel(state.coin)} went to the locked address.`,
    payoutTx: state.payoutTx,
    received,
    state,
  };
}

/**
 * Pays the round, or explains why it did not. Never swaps twice, and never spends a balance that
 * is larger than the funds this round has actually tracked.
 */
export async function settleRound(input: RoundState, deps: RoundDeps, now = new Date()): Promise<RoundOutcome> {
  const state = clone(input);
  const out = (status: RoundOutcome["status"], reason: string, extra: Partial<RoundOutcome> = {}): RoundOutcome => ({
    status,
    reason,
    state,
    ...extra,
  });

  if (state.stopped) return out("idle", "This round is stopped.");
  if (state.phase === "paid") return out("idle", "This round is already paid.");
  if (!deps.tagOk) return out("refused", "This round only sends with the Agents Open for Business tag.");
  if (!isAddress(state.recipient, { strict: false }) || isTeamRecipient(state.recipient, deps.team)) {
    return out("refused", "That address is on the team. The round pays someone outside it.");
  }
  if (!deps.direct && state.amount < TEXTILE_MIN_BUY) return out("refused", `Textile will not swap that little ${coinLabel(state.coin)}.`);
  if (state.pullPending && !state.sessionTx) {
    return out("refused", "A session pull started and was not confirmed. Stop the round rather than pull twice.");
  }

  const finishing = state.phase === "swapping" || state.phase === "swapped";
  if (!finishing && !roundDue(now, state.due, deps.hourUtc)) return out("idle", "This round is not due yet.");

  if (state.phase === "swapping" && state.swapTx) {
    const read = await deps.readSwap(state.swapTx);
    if (!read.ok) {
      state.phase = "funded";
      state.swapTx = undefined;
      await deps.persist(state);
    } else {
      state.phase = "swapped";
      state.received = read.received;
      await deps.persist(state);
    }
  }

  if (state.phase === "swapped") return finish(state, deps);

  const sources = await confirmedSources(state, deps);
  const have = sources.reduce((sum, s) => sum + s.amount, 0n);
  // A USD₮ round pays what it tracked one for one; anything else is priced by Textile.
  const quote = deps.direct ? { takerPays: state.amount } : await deps.quoteExactOut(state.amount);
  if (have < quote.takerPays) {
    return out("short", "Tracked funds do not cover the quote, so nothing was swapped.", {
      have,
      need: quote.takerPays,
    });
  }
  const bal = await deps.balanceOf();
  if (bal < have) {
    return out("refused", "The wallet does not hold the tracked round funds, so nothing was swapped.");
  }

  state.phase = "funded";
  state.spend = quote.takerPays;
  await deps.persist(state);

  if (deps.direct) {
    // Nothing to swap: the USD₮ the round tracked is what the recipient receives.
    state.phase = "swapped";
    state.received = state.amount;
    await deps.persist(state);
    return finish(state, deps);
  }

  const swapped = await deps.swapExactOut(state.amount, async (hash) => {
    state.phase = "swapping";
    state.swapTx = hash;
    await deps.persist(state);
  });
  state.phase = "swapped";
  state.swapTx = swapped.swapHash;
  state.received = swapped.received;
  state.spend = quote.takerPays;
  await deps.persist(state);
  return finish(state, deps);
}

type StoredSeat = { nonce: Hex; payer: Address; amount: string };
type StoredRefund = { to: Address; amount: string; tx?: Hex };
type StoredRound = {
  phase: RoundPhase;
  stopped?: boolean;
  recipient: Address;
  coin?: string;
  amount?: string;
  /** Rounds stored before the coin existed. */
  cngn?: string;
  due: string;
  label: string;
  chatId: string;
  openerTg: string;
  sessionFrom?: Address;
  sessionPull?: string;
  sessionTx?: Hex;
  pullPending?: boolean;
  seats: StoredSeat[];
  spend?: string;
  swapTx?: Hex;
  received?: string;
  payoutTx?: Hex;
  refunds?: StoredRefund[];
};

const PHASES = new Set<RoundPhase>(["new", "funded", "swapping", "swapped", "paid"]);

export function encodeRound(state: RoundState): string {
  const stored: StoredRound = {
    phase: state.phase,
    stopped: state.stopped || undefined,
    recipient: state.recipient,
    coin: state.coin,
    amount: state.amount.toString(),
    due: state.due,
    label: state.label,
    chatId: state.chatId,
    openerTg: state.openerTg,
    sessionFrom: state.sessionFrom,
    sessionPull: state.sessionPull?.toString(),
    sessionTx: state.sessionTx,
    pullPending: state.pullPending || undefined,
    seats: state.seats.map((s) => ({ nonce: s.nonce, payer: s.payer, amount: s.amount.toString() })),
    spend: state.spend?.toString(),
    swapTx: state.swapTx,
    received: state.received?.toString(),
    payoutTx: state.payoutTx,
    refunds: state.refunds?.map((r) => ({ to: r.to, amount: r.amount.toString(), tx: r.tx })),
  };
  return JSON.stringify(stored);
}

export function decodeRound(raw: string): RoundState | null {
  try {
    const v = JSON.parse(raw) as StoredRound;
    const amount = v.amount ?? v.cngn;
    const coin = v.coin ?? "cNGN";
    if (!v || !PHASES.has(v.phase) || !isAddress(v.recipient, { strict: false }) || typeof amount !== "string") return null;
    if (!tokenBySymbol(coin)) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.due)) return null;
    const seats: Seat[] = [];
    for (const s of v.seats ?? []) {
      if (!isAddress(s.payer, { strict: false }) || typeof s.amount !== "string" || typeof s.nonce !== "string") return null;
      seats.push({ nonce: s.nonce, payer: getAddress(s.payer), amount: BigInt(s.amount) });
    }
    const refunds = v.refunds?.map((r) => {
      if (!isAddress(r.to, { strict: false }) || typeof r.amount !== "string") throw new Error("bad refund");
      return { to: getAddress(r.to), amount: BigInt(r.amount), tx: r.tx };
    });
    return {
      phase: v.phase,
      stopped: v.stopped,
      recipient: getAddress(v.recipient),
      coin,
      amount: BigInt(amount),
      due: v.due,
      label: typeof v.label === "string" ? v.label : "Thrift round",
      chatId: String(v.chatId ?? ""),
      openerTg: String(v.openerTg ?? ""),
      sessionFrom: v.sessionFrom && isAddress(v.sessionFrom, { strict: false }) ? getAddress(v.sessionFrom) : undefined,
      sessionPull: v.sessionPull ? BigInt(v.sessionPull) : undefined,
      sessionTx: v.sessionTx,
      pullPending: v.pullPending,
      seats,
      spend: v.spend ? BigInt(v.spend) : undefined,
      swapTx: v.swapTx,
      received: v.received ? BigInt(v.received) : undefined,
      payoutTx: v.payoutTx,
      refunds,
    };
  } catch {
    return null;
  }
}
