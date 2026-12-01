import { randomUUID } from "node:crypto";
import type { RequestHandler, Request, Response } from "express";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { HTTPFacilitatorClient, type HTTPRequestContext } from "@x402/core/server";
import { decodePaymentSignatureHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { formatUnits, getAddress, isAddress, isHex, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { env, tokenByAddress, tokenBySymbol, X402_FACILITATOR, X402_NETWORK } from "./config.js";
import { account, contributeFromAgent, pastDeadline, publicClient, readDrive } from "./chain.js";
import { addIntent, getIntent, markForwarded, pendingIntents } from "./db.js";
import { parseDriveRef } from "./driveCode.js";
import { SELF_AGENT_LOCAL } from "./agentGate.js";
import { parseSeatAmount } from "./round.js";
import { addRoundSeat, loadRound, seatPrice } from "./roundService.js";

const facilitator = new HTTPFacilitatorClient({
  url: X402_FACILITATOR,
  createAuthHeaders: async () => {
    // Only /settle requires the key; /verify and /supported are open.
    const h: Record<string, string> = env.X402_API_KEY ? { "X-API-Key": env.X402_API_KEY } : {};
    return { verify: h, settle: h, supported: h };
  },
});

function driveIdFrom(path: string): number {
  // a drive code, or a plain number for agents still using the old form
  const m = /\/x402\/drive\/([^/?#]+)/.exec(path);
  return m ? parseDriveRef(m[1]) ?? 0 : 0;
}

/** One cent of a token, the smallest drive payment over x402. Exported for tests. */
export const MIN_PAYMENT = (decimals: number) => 10n ** BigInt(Math.max(decimals - 2, 0));

// Resolves what this request must pay: the drive's own token, for the amount asked for in ?amt=.
async function quote(path: string, amt: string | undefined) {
  const id = driveIdFrom(path);
  if (!id) throw new Error("No drive id in path.");
  const drive = await readDrive(BigInt(id));
  if (drive.destination === "0x0000000000000000000000000000000000000000") throw new Error(`Drive ${id} does not exist.`);
  // the forward would revert after the payer's money had already settled to the agent
  if (drive.closed || pastDeadline(drive)) throw new Error(`Drive ${id} is closed.`);
  const token = tokenByAddress(drive.token);
  if (!token?.eip712) {
    throw new Error("This drive's token cannot settle over x402; the facilitator handles USDC, USDT and USAT.");
  }
  const remaining = drive.target > 0n ? drive.target - drive.raised : 0n;
  // No default amount: an agent quoting the bare route would read the whole balance as the price.
  if (!amt || !/^\d+(\.\d+)?$/.test(amt.trim())) {
    throw new Error("Pass ?amt= with the amount to pay, for example ?amt=1.50.");
  }
  const amount = parseUnits(amt.trim(), token.decimals);
  if (amount < MIN_PAYMENT(token.decimals)) throw new Error(`The smallest payment is 0.01 ${token.symbol}.`);
  if (remaining > 0n && amount > remaining) {
    throw new Error(`Drive ${id} only needs ${formatUnits(remaining, token.decimals)} ${token.symbol} more.`);
  }
  return { id, drive, token, amount };
}

// Validates the drive before the payment middleware prices it, so a bad id is a 400 and not a thrown 500.
export const x402Guard: RequestHandler = async (req, res, next) => {
  if (!/^\/x402\/drive\//.test(req.path)) return next();
  try {
    const raw = req.query.amt;
    await quote(req.path, typeof raw === "string" ? raw : undefined);
    next();
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

export function x402Middleware(): RequestHandler {
  const routes = {
    "GET /x402/drive/:id": {
      description: "Pay a share of an Earmark drive. The agent forwards it to the drive's locked destination.",
      mimeType: "application/json",
      serviceName: "Earmark",
      accepts: {
        scheme: "exact",
        network: X402_NETWORK,
        payTo: () => account.address,
        price: async (ctx: HTTPRequestContext) => {
          const raw = ctx.adapter.getQueryParam?.("amt");
          const { token, amount } = await quote(ctx.path, typeof raw === "string" ? raw : undefined);
          return {
            asset: token.address,
            amount: amount.toString(),
            extra: { name: token.eip712!.name, version: token.eip712!.version },
          };
        },
      },
    },
    // A seat on the thrift round. The handler records it. It must not be an x402 drive intent.
    "GET /x402/round": {
      description: "Pay a seat on the open thrift round. On its date, the round pays the locked address in the round's coin.",
      mimeType: "application/json",
      serviceName: "Earmark",
      accepts: {
        scheme: "exact",
        network: X402_NETWORK,
        payTo: () => account.address,
        price: async (ctx: HTTPRequestContext) => {
          const raw = ctx.adapter.getQueryParam?.("amt");
          const amount = await seatPrice(typeof raw === "string" ? raw : undefined);
          const token = tokenBySymbol("USDT");
          if (!token?.eip712) throw new Error("USD₮ cannot settle over x402.");
          return {
            asset: token.address,
            amount: amount.toString(),
            extra: { name: token.eip712.name, version: token.eip712.version },
          };
        },
      },
    },
  };
  return paymentMiddlewareFromConfig(routes, facilitator, [
    { network: X402_NETWORK, server: new ExactEvmScheme() },
  ]);
}

/** The wallet that signed this x402 payment, and the EIP-3009 nonce that identifies it on chain. */
export function signedBy(header: string | undefined): { payer: Address | null; nonce: Hex | null } {
  if (!header) return { payer: null, nonce: null };
  try {
    const p = decodePaymentSignatureHeader(header) as { payload?: { authorization?: { from?: string; nonce?: string } } };
    const a = p.payload?.authorization;
    return {
      payer: a?.from && isAddress(a.from) ? getAddress(a.from) : null,
      nonce: a?.nonce && isHex(a.nonce) && a.nonce.length === 66 ? (a.nonce as Hex) : null,
    };
  } catch {
    return { payer: null, nonce: null };
  }
}

// Runs only once the middleware has accepted payment; records the intent and lets the sweeper forward it.
export const x402Handler: RequestHandler = async (req: Request, res: Response) => {
  try {
    const raw = req.query.amt;
    const { id, drive, token, amount } = await quote(req.path, typeof raw === "string" ? raw : undefined);
    const selfAgentId = typeof res.locals[SELF_AGENT_LOCAL] === "number" ? (res.locals[SELF_AGENT_LOCAL] as number) : null;
    const name = payerLabel(typeof req.query.name === "string" ? req.query.name : "", selfAgentId);
    // ?u=<telegram id> credits the payment to that member, so it ticks their instalments like a
    // payment from the pay page does. Paying someone's share for them is allowed; that is a gift.
    const tg = typeof req.query.u === "string" && /^\d{1,20}$/.test(req.query.u) ? req.query.u : "";
    const payerName = tg ? `tg:${tg}:${name}` : name;
    const intentId = randomUUID();
    const { payer, nonce } = signedBy(req.header("payment-signature") ?? req.header("x-payment"));
    await addIntent({ id: intentId, drive_id: id, token: drive.token, amount: amount.toString(), payer_name: payerName, payer, nonce, self_agent_id: selfAgentId });
    const forwarded = await forwardIntent(intentId).catch(() => null);
    res.json({
      ok: true,
      drive: id,
      label: drive.label,
      destination: drive.destination,
      amount: formatUnits(amount, token.decimals),
      token: token.symbol,
      selfAgentId,
      forwardedTx: forwarded,
      note: forwarded
        ? "Forwarded to the locked destination."
        : "Recorded; the agent forwards to the locked destination as soon as the settlement lands.",
    });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

// Runs only after the round's payment middleware has accepted payment. Records a seat and stops.
// addIntent would let the drive sweeper contribute this money into a drive.
export const roundHandler: RequestHandler = async (req, res) => {
  try {
    const raw = req.query.amt;
    const amount = parseSeatAmount(typeof raw === "string" ? raw : undefined);
    const { payer, nonce } = signedBy(req.header("payment-signature") ?? req.header("x-payment"));
    if (!payer || !nonce) {
      res.status(400).json({ error: "The payment did not name a payer." });
      return;
    }
    await addRoundSeat({ payer, nonce, amount });
    const state = await loadRound();
    res.json({
      ok: true,
      served: true,
      amount: formatUnits(amount, 6),
      token: "USD₮",
      recipient: state?.recipient ?? null,
      note: "Recorded as a seat. It is not forwarded into a drive.",
    });
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
  }
};

/**
 * The name a drive payment is shown under. A verified Self agent is named by its ID; any other
 * payer cannot take a name that claims to be one.
 */
export function payerLabel(raw: string, selfAgentId: number | null): string {
  if (selfAgentId) return `Self agent ${selfAgentId}`;
  const name = raw.trim().slice(0, 40);
  if (!name) return "diaspora";
  return /self\s*agent/i.test(name) ? "agent" : name;
}

/** The contribution memo: a Telegram-linked payment keeps the `tg:` form the instalments read. */
export function memoFor(payerName: string): string {
  return payerName.startsWith("tg:") ? payerName : `x402:${payerName}`;
}

const EIP3009_ABI = parseAbi(["function authorizationState(address authorizer, bytes32 nonce) view returns (bool)"]);

/**
 * Forwards one recorded intent once its own payment has settled. Idempotent: a forwarded intent is skipped.
 *
 * "The agent holds enough" is not proof: bill drives and swaps keep other people's money in the same
 * wallet, so an x402 payment that never settled could otherwise be paid out of theirs. The token
 * itself says whether this exact authorisation was used.
 */
async function forwardIntent(id: string): Promise<string | null> {
  const intent = await getIntent(id);
  if (!intent || intent.forwarded_tx) return null;
  if (!intent.payer || !intent.nonce) return null;
  const amount = BigInt(intent.amount);
  const settled = await publicClient.readContract({
    address: intent.token as Address,
    abi: EIP3009_ABI,
    functionName: "authorizationState",
    args: [intent.payer as Address, intent.nonce as Hex],
  });
  if (!settled) return null;
  const hash = await contributeFromAgent(BigInt(intent.drive_id), intent.token as Address, amount, memoFor(intent.payer_name));
  await markForwarded(id, hash);
  return hash;
}

// Retries any intent whose settlement landed after the response was sent.
export function startX402Sweeper() {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (const intent of await pendingIntents()) {
        const hash = await forwardIntent(intent.id).catch((e) => {
          console.error("x402 forward:", (e as Error).message);
          return null;
        });
        if (hash) console.log(`x402 forwarded intent ${intent.id} -> ${hash}`);
      }
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, 20_000);
}
