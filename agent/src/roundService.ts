import type { RequestHandler } from "express";
import { formatUnits, parseAbi, type Address, type Hex } from "viem";
import { AUTOPAY_PAYER } from "./autopay.js";
import { fundFromSession, sessionConfigured } from "./altana.js";
import { account, ERC20_ABI, publicClient, refundFromAgent } from "./chain.js";
import { env, tokenBySymbol } from "./config.js";
import { withHeadroom } from "./corridor.js";
import { getMeta, setMeta } from "./db.js";
import { escape } from "./format.js";
import {
  decodeRound,
  encodeRound,
  isTeamRecipient,
  OPEN_BUSINESS_TAG,
  parseSeatAmount,
  recordSeat,
  roundDue,
  settleRound,
  SEAT_HARD_TOTAL,
  trackedRecorded,
  type RoundDeps,
  type RoundOutcome,
  type RoundState,
  type Seat,
} from "./round.js";
import { deliveredTo, execute, preview, requestFirm } from "./textile.js";

/**
 * Stores one thrift round and settles it on its date. The swap runs on the agent wallet.
 * Seats recorded here are not x402 drive intents, so the drive sweeper cannot spend them.
 */

const KEY = "round:order";
const NOTE_KEY = "round:noted";
const TICK_MS = 10 * 60 * 1000;
const EIP3009_ABI = parseAbi(["function authorizationState(address authorizer, bytes32 nonce) view returns (bool)"]);

const usdt = () => tokenBySymbol("USDT")!;
const cngn = () => tokenBySymbol("cNGN")!;

function hourUtc(): number {
  const n = Number(process.env.ROUND_HOUR_UTC ?? 9);
  return Number.isFinite(n) ? n : 9;
}

function runtimeTeam(): Address[] {
  return [account.address, AUTOPAY_PAYER];
}

export async function loadRound(): Promise<RoundState | null> {
  const raw = await getMeta(KEY);
  if (!raw) return null;
  return decodeRound(raw);
}

async function saveRound(state: RoundState): Promise<void> {
  await setMeta(KEY, encodeRound(state));
}

type Note = (chatId: string, html: string, withStop: boolean) => Promise<void>;
let note: Note = async () => {};
export function onRoundNote(fn: Note) {
  note = fn;
}

export async function openRound(input: {
  recipient: Address;
  cngn: bigint;
  due: string;
  label: string;
  chatId: string;
  openerTg: string;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (env.ATTRIBUTION_TAG !== OPEN_BUSINESS_TAG) {
    return {
      ok: false,
      error: "This round only sends with the Agents Open for Business tag. Set that tag on this deploy before opening one.",
    };
  }
  if (isTeamRecipient(input.recipient, runtimeTeam())) {
    return { ok: false, error: "That address is on the team. The round pays someone outside it." };
  }
  const existing = await loadRound();
  if (existing && !existing.stopped && existing.phase !== "paid") {
    return { ok: false, error: "A thrift round is already open. /round stop closes it before another one opens." };
  }
  const state: RoundState = {
    phase: "new",
    recipient: input.recipient,
    cngn: input.cngn,
    due: input.due,
    label: input.label,
    chatId: input.chatId,
    openerTg: input.openerTg,
    seats: [],
  };
  await saveRound(state);
  const human = formatUnits(input.cngn, cngn().decimals);
  return {
    ok: true,
    text: [
      `<b>${escape(input.label)}</b>`,
      `On ${escape(input.due)}, ${human} cNGN goes only to <code>${input.recipient}</code>.`,
      `That address is locked. A team wallet is refused.`,
      `A seat is paid at /x402/round. An Altana session can fund the same round.`,
    ].join("\n"),
  };
}

export async function canStopRound(tgId: string): Promise<boolean> {
  const state = await loadRound();
  return !!state && !!state.openerTg && state.openerTg === tgId;
}

export async function stopRound(): Promise<void> {
  const state = await loadRound();
  if (!state) return;
  state.stopped = true;
  await saveRound(state);
}

export async function roundStatusText(): Promise<string> {
  const state = await loadRound();
  if (!state) return "No thrift round is open. Send /round &lt;address&gt; &lt;cNGN&gt; &lt;YYYY-MM-DD&gt; [label].";
  const human = formatUnits(state.cngn, cngn().decimals);
  const tracked = formatUnits(trackedRecorded(state), usdt().decimals);
  const where = state.stopped ? "stopped" : state.phase;
  return [
    `<b>${escape(state.label)}</b> (${where})`,
    `${human} cNGN on ${escape(state.due)}`,
    `Pays only <code>${state.recipient}</code>`,
    `${state.seats.length} seat(s), ${tracked} USD₮ tracked`,
    state.sessionTx ? "An Altana session has funded it." : "No Altana session funding yet.",
  ].join("\n");
}

export async function seatPrice(amt: string | undefined): Promise<bigint> {
  const state = await loadRound();
  if (!state || state.stopped || state.phase === "paid") throw new Error("No thrift round is open.");
  const amount = parseSeatAmount(amt);
  if (trackedRecorded(state) + amount > SEAT_HARD_TOTAL) throw new Error("This seat would put the round over its cap.");
  return amount;
}

/** Records a settled seat. Does not call addIntent, so it cannot be forwarded into a drive. */
export async function addRoundSeat(seat: Seat): Promise<void> {
  const state = await loadRound();
  if (!state || state.stopped || state.phase === "paid") throw new Error("No thrift round is open.");
  const next = recordSeat(state, seat, false);
  if (next.error) throw new Error(next.error);
  await saveRound(next.state);
}

function makeDeps(): RoundDeps {
  const sell = usdt();
  const buy = cngn();
  return {
    tagOk: env.ATTRIBUTION_TAG === OPEN_BUSINESS_TAG,
    team: runtimeTeam(),
    hourUtc: hourUtc(),
    balanceOf: async () =>
      (await publicClient.readContract({
        address: sell.address,
        abi: ERC20_ABI,
        functionName: "balanceOf",
        args: [account.address],
      })) as bigint,
    quoteExactOut: async (amount) => {
      const q = await preview(sell.address, buy.address, { buyAmount: amount });
      return { takerPays: q.takerPays };
    },
    swapExactOut: async (amount, onSent) => {
      const firm = await requestFirm(sell.address, buy.address, { buyAmount: amount });
      return execute(firm, sell.address, buy.address, { onSwapSent: onSent });
    },
    readSwap: async (hash) => {
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") return { ok: false, received: 0n };
      return { ok: true, received: deliveredTo(receipt, buy.address, account.address) };
    },
    transferCngn: (to, amount, onSent) => refundFromAgent(buy.address, to, amount, { onSent }),
    transferUsdt: (to, amount, onSent) => refundFromAgent(sell.address, to, amount, { onSent }),
    seatSettled: async (seat) =>
      (await publicClient.readContract({
        address: sell.address,
        abi: EIP3009_ABI,
        functionName: "authorizationState",
        args: [seat.payer, seat.nonce],
      })) as boolean,
    persist: saveRound,
  };
}

async function seatSettled(seat: Seat): Promise<boolean> {
  const sell = usdt();
  return (await publicClient.readContract({
    address: sell.address,
    abi: EIP3009_ABI,
    functionName: "authorizationState",
    args: [seat.payer, seat.nonce],
  })) as boolean;
}

/** Pulls the quoted USD₮ from the Altana session once, and only when seats do not already cover it. */
async function maybePull(state: RoundState): Promise<RoundState> {
  if (!sessionConfigured()) return state;
  if (state.sessionTx || state.pullPending) return state;
  if (state.phase === "swapping" || state.phase === "swapped" || state.phase === "paid") return state;
  const sell = usdt();
  const buy = cngn();
  const quote = await preview(sell.address, buy.address, { buyAmount: state.cngn });
  let settled = 0n;
  for (const seat of state.seats) {
    if (await seatSettled(seat)) settled += seat.amount;
  }
  if (settled >= quote.takerPays) return state;
  const amount = withHeadroom(quote.takerPays);
  state.pullPending = true;
  await saveRound(state);
  try {
    const pulled = await fundFromSession(amount);
    state.sessionPull = amount;
    state.sessionTx = pulled.tx;
    state.sessionFrom = pulled.from;
    state.phase = "funded";
    state.pullPending = false;
    await saveRound(state);
    return state;
  } catch (e) {
    // Leave pullPending set. A throw can happen after the relay accepted the transfer,
    // and a second pull would move the person's USD₮ twice. /round stop is the recovery.
    await saveRound(state);
    throw e;
  }
}

async function notify(state: RoundState, outcome: RoundOutcome): Promise<void> {
  if (!state.chatId) return;
  if (outcome.status === "idle") return;
  const day = new Date().toISOString().slice(0, 10);
  const stamp = `${day}:${outcome.status}:${outcome.reason.slice(0, 80)}`;
  if (outcome.status !== "paid" && (await getMeta(NOTE_KEY)) === stamp) return;
  const link = (hash?: string) => (hash ? ` <a href="https://celoscan.io/tx/${hash}">transaction</a>` : "");
  let html: string;
  if (outcome.status === "paid") {
    html = `✅ <b>${escape(state.label)}</b>: ${escape(outcome.reason)} Payout${link(outcome.payoutTx)}. Swap${link(state.swapTx)}. Unused USD₮ went back.`;
  } else if (outcome.status === "short") {
    const have = formatUnits(outcome.have ?? 0n, 6);
    const need = formatUnits(outcome.need ?? 0n, 6);
    html = `<b>${escape(state.label)}</b> is short. Tracked ${have} USD₮, the quote needs ${need}. Nothing was swapped.`;
  } else {
    html = `<b>${escape(state.label)}</b> did not send: ${escape(outcome.reason)}`;
  }
  await setMeta(NOTE_KEY, stamp);
  await note(state.chatId, html, outcome.status !== "paid");
}

export function startRoundScheduler() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      let state = await loadRound();
      if (!state || state.stopped || state.phase === "paid") return;
      if (!roundDue(new Date(), state.due, hourUtc()) && state.phase !== "swapping" && state.phase !== "swapped") return;
      if (env.ATTRIBUTION_TAG === OPEN_BUSINESS_TAG) state = await maybePull(state);
      const outcome = await settleRound(state, makeDeps());
      if (outcome.status === "paid") console.log("round paid", outcome.payoutTx);
      await notify(outcome.state, outcome);
    } catch (e) {
      const msg = (e as Error).message;
      console.error("round:", msg);
      const state = await loadRound().catch(() => null);
      if (state?.chatId) {
        const day = new Date().toISOString().slice(0, 10);
        if ((await getMeta(NOTE_KEY)) !== `${day}:error`) {
          await setMeta(NOTE_KEY, `${day}:error`);
          await note(state.chatId, `Thrift round did not run: ${escape(msg)}`, true).catch(() => {});
        }
      }
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, TICK_MS);
}

export function roundPublic(state: RoundState | null) {
  if (!state) return { open: false };
  return {
    open: !state.stopped && state.phase !== "paid",
    phase: state.phase,
    stopped: !!state.stopped,
    recipient: state.recipient,
    cngn: state.cngn.toString(),
    due: state.due,
    label: state.label,
    seats: state.seats.length,
    session: !!state.sessionTx,
    payoutTx: state.payoutTx ?? null,
    swapTx: state.swapTx ?? null,
  };
}

export const roundGuard: RequestHandler = async (req, res, next) => {
  if (req.path !== "/x402/round") return next();
  try {
    const raw = req.query.amt;
    await seatPrice(typeof raw === "string" ? raw : undefined);
    next();
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};
