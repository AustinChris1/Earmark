import assert from "node:assert/strict";
import { test } from "node:test";
import type { Address, Hex } from "viem";
import { agentGate, unsignedRefusal } from "../src/agentGate.js";
import {
  decodeRound,
  encodeRound,
  isTeamRecipient,
  KNOWN_TEAM,
  parseRound,
  parseSeatAmount,
  ROUND_COINS,
  recordSeat,
  refundShares,
  settleRound,
  type RoundDeps,
  type RoundState,
} from "../src/round.js";

const OUT = "0x000000000000000000000000000000000000bEEF" as Address;
const SESSION = "0x000000000000000000000000000000000000CAFE" as Address;
const PAYER = "0x000000000000000000000000000000000000A11A" as Address;
const tx = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;
const nonce = tx(9);

const DUE = "2026-12-01";
const NOW = new Date("2026-12-02T12:00:00Z");

function blank(over: Partial<RoundState> = {}): RoundState {
  return {
    phase: "new",
    recipient: OUT,
    coin: "cNGN",
    amount: 5_000_000n,
    due: DUE,
    label: "Thrift round",
    chatId: "1",
    openerTg: "2",
    seats: [],
    ...over,
  };
}

function deps(over: Partial<RoundDeps> = {}): { deps: RoundDeps; swaps: number; cngnTo: Address[]; usdtTo: Address[] } {
  let swaps = 0;
  const cngnTo: Address[] = [];
  const usdtTo: Address[] = [];
  const d: RoundDeps = {
    tagOk: true,
    direct: false,
    team: [],
    hourUtc: 0,
    balanceOf: async () => 100_000_000n,
    quoteExactOut: async () => ({ takerPays: 2_000_000n }),
    swapExactOut: async (_amount, onSent) => {
      swaps++;
      await onSent(tx(7));
      return { swapHash: tx(7), received: 5_000_000n };
    },
    readSwap: async () => ({ ok: true, received: 5_000_000n }),
    transferPayout: async (to, _amount, onSent) => {
      cngnTo.push(to);
      await onSent(tx(3));
      return tx(3);
    },
    transferUsdt: async (to, _amount, onSent) => {
      usdtTo.push(to);
      await onSent(tx(4));
      return tx(4);
    },
    seatSettled: async () => true,
    persist: async () => {},
    ...over,
  };
  return { deps: d, get swaps() { return swaps; }, cngnTo, usdtTo };
}

test("a team wallet is refused and nothing is swapped", async () => {
  const { deps: d, swaps } = deps();
  const r = await settleRound(blank({ recipient: KNOWN_TEAM[0] }), d, NOW);
  assert.equal(r.status, "refused");
  assert.equal(swaps, 0);
  assert.equal(isTeamRecipient(KNOWN_TEAM[5]), true);
  assert.equal(isTeamRecipient(OUT), false);
});

test("a round under 1 cNGN is refused", async () => {
  const { deps: d, swaps } = deps();
  const r = await settleRound(blank({ amount: 1n }), d, NOW);
  assert.equal(r.status, "refused");
  assert.equal(swaps, 0);
});

test("the wrong attribution tag refuses the send", async () => {
  const { deps: d, swaps } = deps({ tagOk: false });
  const r = await settleRound(blank({ sessionPull: 3_000_000n, sessionTx: tx(2), sessionFrom: SESSION }), d, NOW);
  assert.equal(r.status, "refused");
  assert.equal(swaps, 0);
});

test("tracked funds under the quote do not swap", async () => {
  const { deps: d, swaps } = deps();
  const r = await settleRound(blank(), d, NOW);
  assert.equal(r.status, "short");
  assert.equal(r.have, 0n);
  assert.equal(r.need, 2_000_000n);
  assert.equal(swaps, 0);
});

test("an unsettled seat is not spent", async () => {
  const { deps: d, swaps } = deps({ seatSettled: async () => false });
  const state = blank({ seats: [{ nonce, payer: PAYER, amount: 5_000_000n }] });
  const r = await settleRound(state, d, NOW);
  assert.equal(r.status, "short");
  assert.equal(swaps, 0);
});

test("a balance below the tracked sum is not used", async () => {
  const { deps: d, swaps } = deps({ balanceOf: async () => 1_000_000n });
  const state = blank({ sessionPull: 3_000_000n, sessionTx: tx(2), sessionFrom: SESSION });
  const r = await settleRound(state, d, NOW);
  assert.equal(r.status, "refused");
  assert.match(r.reason, /tracked/);
  assert.equal(swaps, 0);
});

test("a funded round swaps once, pays the locked address, and returns the leftover", async () => {
  const bag = deps();
  const state = blank({ sessionPull: 2_020_000n, sessionTx: tx(2), sessionFrom: SESSION });
  const r = await settleRound(state, bag.deps, NOW);
  assert.equal(r.status, "paid");
  assert.equal(bag.swaps, 1);
  assert.equal(bag.cngnTo[0]?.toLowerCase(), OUT.toLowerCase());
  assert.equal(bag.usdtTo[0]?.toLowerCase(), SESSION.toLowerCase());
  assert.equal(r.state.refunds?.[0].amount, 20_000n);
  assert.equal(r.state.phase, "paid");
});

test("a round already swapped does not swap again", async () => {
  const bag = deps({
    swapExactOut: async () => {
      throw new Error("swapped again");
    },
  });
  const state = blank({
    phase: "swapped",
    swapTx: tx(7),
    received: 5_000_000n,
    spend: 2_000_000n,
    sessionPull: 2_000_000n,
    sessionTx: tx(2),
    sessionFrom: SESSION,
  });
  const r = await settleRound(state, bag.deps, NOW);
  assert.equal(r.status, "paid");
  assert.equal(r.state.payoutTx, tx(3));
  assert.equal(bag.usdtTo.length, 0);
});

test("a round that is not due yet does nothing", async () => {
  let quoted = 0;
  const { deps: d } = deps({
    quoteExactOut: async () => {
      quoted++;
      return { takerPays: 1n };
    },
  });
  const r = await settleRound(blank({ due: "2026-12-20" }), d, NOW);
  assert.equal(r.status, "idle");
  assert.equal(quoted, 0);
});

test("a pull that was not confirmed does not pull or swap again", async () => {
  const { deps: d, swaps } = deps();
  const r = await settleRound(blank({ pullPending: true }), d, NOW);
  assert.equal(r.status, "refused");
  assert.equal(swaps, 0);
});

test("leftover is split and dust goes to the largest source", () => {
  const lines = refundShares(10n, 3n, [
    { to: PAYER, amount: 4n },
    { to: SESSION, amount: 6n },
  ]);
  const sum = lines.reduce((a, l) => a + l.amount, 0n);
  assert.equal(sum, 7n);
  assert.equal(lines.find((l) => l.to.toLowerCase() === SESSION.toLowerCase())?.amount, 5n);
  assert.equal(refundShares(5n, 5n, [{ to: PAYER, amount: 5n }]).length, 0);
});

test("the same seat nonce is recorded once and a huge seat is refused", () => {
  const seat = { nonce, payer: PAYER, amount: 5_000_000n };
  const once = recordSeat(blank(), seat);
  const twice = recordSeat(once.state, seat);
  assert.equal(twice.state.seats.length, 1);
  const huge = recordSeat(blank(), { ...seat, amount: 6_000_000n });
  assert.equal(huge.error?.includes("5"), true);
  assert.equal(parseSeatAmount(undefined), 5_000_000n);
  assert.throws(() => parseSeatAmount("0.5"), /at least 1/);
});

test("a round survives a round trip through storage", () => {
  const state = blank({ sessionPull: 2n, sessionTx: tx(2), sessionFrom: SESSION, seats: [{ nonce, payer: PAYER, amount: 5n }] });
  const back = decodeRound(encodeRound(state));
  assert.equal(back?.amount, state.amount);
  assert.equal(back?.coin, "cNGN");
  assert.equal(back?.seats[0].amount, 5n);
  assert.equal(back?.sessionFrom?.toLowerCase(), SESSION.toLowerCase());
  assert.equal(decodeRound("nope"), null);
});

test("parseRound accepts an open command and rejects a short amount", () => {
  const open = parseRound(`${OUT} 1500 2026-12-01 rent`);
  assert.equal(open.kind, "open");
  if (open.kind === "open") {
    assert.equal(open.amount, 1_500_000_000n);
    assert.equal(open.coin, "cNGN", "no coin keeps the original naira form");
    assert.equal(open.label, "rent");
  }
  assert.equal(parseRound("").kind, "status");
  assert.equal(parseRound("stop").kind, "stop");
  const small = parseRound(`${OUT} 0.5 2026-12-01`);
  assert.equal(small.kind, "error");
});

test("an unsigned round request is refused before any price", async () => {
  let status = 0;
  let body: unknown;
  let continued = false;
  const req = { path: "/x402/round", header: () => undefined };
  const res = {
    status(n: number) {
      status = n;
      return this;
    },
    json(b: unknown) {
      body = b;
    },
  };
  await agentGate(req as never, res as never, () => {
    continued = true;
  });
  assert.equal(status, 401);
  assert.equal(continued, false);
  assert.deepEqual(body, unsignedRefusal());
});

test("a drive payment is not asked for a Self Agent ID", async () => {
  let continued = false;
  const req = { path: "/x402/drive/1", header: () => undefined };
  const res = { status: () => res, json: () => undefined };
  await agentGate(req as never, res as never, () => {
    continued = true;
  });
  assert.equal(continued, true);
});

// 30 Nov: a round paid out only in naira, so a recipient in Toronto would have received cNGN.
test("a round can pay out in the recipient's own coin", () => {
  const usd = parseRound(`${OUT} 100 USD₮ 2026-12-15 Maya`);
  assert.equal(usd.kind, "open");
  if (usd.kind === "open") {
    assert.equal(usd.coin, "USDT");
    assert.equal(usd.amount, 100_000_000n);
    assert.equal(usd.label, "Maya");
  }
  const pesos = parseRound(`${OUT} 150000 wars 2026-12-15`);
  assert.equal(pesos.kind === "open" && pesos.coin, "wARS");
  assert.equal(pesos.kind === "open" && pesos.amount, 150_000n * 10n ** 18n, "wARS has 18 decimals");
  assert.equal(parseRound(`${OUT} 10 USAT 2026-12-15`).kind, "open");
  const unknown = parseRound(`${OUT} 10 KESm 2026-12-15`);
  assert.equal(unknown.kind, "error");
  assert.ok(ROUND_COINS.includes("USDT") && ROUND_COINS.includes("cNGN") && ROUND_COINS.includes("wBRL"));
});

test("a USD₮ round pays the tracked dollars without a swap", async () => {
  const bag = deps({ direct: true });
  const r = await settleRound(
    blank({ coin: "USDT", amount: 2_000_000n, seats: [{ nonce, payer: PAYER, amount: 3_000_000n }] }),
    bag.deps,
    NOW,
  );
  assert.equal(r.status, "paid");
  assert.equal(bag.swaps, 0, "nothing is swapped");
  assert.equal(r.state.received, 2_000_000n);
  assert.equal(bag.cngnTo[0]?.toLowerCase(), OUT.toLowerCase(), "the payout went to the locked address");
  assert.equal(bag.usdtTo[0]?.toLowerCase(), PAYER.toLowerCase(), "the unused dollar went back");
});

test("a round stored before coins existed still reads as cNGN", () => {
  const legacy = JSON.stringify({ phase: "new", recipient: OUT, cngn: "1438000000", due: DUE, label: "Thrift round", chatId: "1", openerTg: "2", seats: [] });
  const back = decodeRound(legacy);
  assert.equal(back?.coin, "cNGN");
  assert.equal(back?.amount, 1_438_000_000n);
});
