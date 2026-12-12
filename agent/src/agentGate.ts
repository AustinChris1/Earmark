import type { RequestHandler } from "express";
import { signedBy } from "./paymentHeader.js";

/**
 * Self Agent ID on Earmark's x402 routes, checked on Celo mainnet.
 *
 * The thrift-round seat requires it: an agent with no signature is turned away before any price is
 * offered. A drive payment does not: people and unsigned agents still pay as before. An agent that
 * does sign a drive payment is checked before the 402 and again on the paying request; a bad signature is
 * refused, and a good one is recorded with the payment as that Self agent's. On the paying request the
 * wallet that signed the payment must be the Self agent's own, so one agent's ID cannot vouch for another wallet.
 */

export function unsignedRefusal(): { served: false; reason: string } {
  return {
    served: false,
    reason: "This agent has no Self Agent ID. Earmark does not take its payment.",
  };
}

type Verified = { valid: boolean; agentId: bigint; agentAddress?: string; error?: string };
type Verifier = {
  auth: () => RequestHandler;
  verify: (p: { signature: string; timestamp: string; method: string; url: string; body?: string }) => Promise<Verified>;
};

type Builder = {
  network: (name: string) => { sybilLimit: (n: number) => { build: () => Verifier } };
};

let building: Promise<Verifier> | null = null;

async function verifierFor(): Promise<Verifier> {
  if (!building) {
    building = import("@selfxyz/agent-sdk")
      .then((mod) => {
        const sdk = mod as { SelfAgentVerifier: { create: () => Builder } };
        // No age, nationality or sanctions rule: the registering human did not have to disclose those.
        // sybilLimit 0 so a person with several agents is not refused by accident.
        return sdk.SelfAgentVerifier.create().network("mainnet").sybilLimit(0).build();
      })
      .catch((e) => {
        building = null;
        throw e;
      });
  }
  return building;
}

/**
 * Verifies a request signed by a Self agent, body included, for routes that act on its behalf.
 * Throws with a status: 401 for no or bad signature, 503 when the verifier cannot be reached.
 */
export async function verifySelfRequest(req: {
  header: (name: string) => string | undefined;
  method: string;
  originalUrl: string;
  rawBody?: Buffer;
}): Promise<{ agentId: number; agentAddress: string }> {
  const signature = req.header("x-self-agent-signature");
  const timestamp = req.header("x-self-agent-timestamp");
  if (!signature || !timestamp) throw Object.assign(new Error("Sign the request with your Self Agent ID."), { status: 401 });
  let result: Verified;
  try {
    result = await (await verifierFor()).verify({
      signature,
      timestamp,
      method: req.method,
      url: req.originalUrl,
      body: req.rawBody?.length ? req.rawBody.toString("utf8") : undefined,
    });
  } catch (e) {
    console.error("self agent verify:", (e as Error).message);
    throw Object.assign(new Error("Self Agent ID verifier is not available."), { status: 503 });
  }
  if (!result.valid || result.agentId <= 0n || !result.agentAddress) {
    throw Object.assign(new Error(`Self Agent ID did not verify: ${result.error ?? "not a registered agent"}.`), { status: 401 });
  }
  return { agentId: Number(result.agentId), agentAddress: result.agentAddress };
}

function hasAgentHeaders(req: { header: (name: string) => string | undefined }): boolean {
  return ["x-self-agent-signature", "x-self-agent-key", "x-self-agent-keytype"].some((name) => req.header(name));
}

/**
 * The paying wallet has to be the Self agent's own. A request with no payment yet (asking for the price)
 * passes. A payment whose agent address is unknown is refused rather than trusted.
 */
export function payerIsAgent(payer: string | null, agentAddress: string | undefined): boolean {
  if (!payer) return true;
  if (!agentAddress) return false;
  return payer.toLowerCase() === agentAddress.toLowerCase();
}

/** Where a verified Self agent's ID is left for the drive handler. */
export const SELF_AGENT_LOCAL = "selfAgentId";

/** Checks a signed drive payment. Unsigned requests pass through untouched. */
async function driveSignature(req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], next: () => void) {
  if (!hasAgentHeaders(req)) return next();
  const signature = req.header("x-self-agent-signature");
  const timestamp = req.header("x-self-agent-timestamp");
  if (!signature || !timestamp) {
    res.status(401).json({ error: "A Self agent signature needs x-self-agent-signature and x-self-agent-timestamp." });
    return;
  }
  let result: Verified;
  try {
    result = await (await verifierFor()).verify({ signature, timestamp, method: req.method, url: req.originalUrl, body: "" });
  } catch (e) {
    console.error("self agent drive check:", (e as Error).message);
    res.status(503).json({ error: "Self Agent ID verifier is not available." });
    return;
  }
  if (!result.valid || result.agentId <= 0n) {
    res.status(401).json({ error: `Self Agent ID did not verify: ${result.error ?? "not a registered agent"}.` });
    return;
  }
  const { payer } = signedBy(req.header("payment-signature") ?? req.header("x-payment"));
  // The address the verifier recovered from the signature, never a header the caller could set.
  if (!payerIsAgent(payer, result.agentAddress)) {
    res.status(401).json({ error: "The payment must come from the Self agent's own wallet." });
    return;
  }
  res.locals[SELF_AGENT_LOCAL] = Number(result.agentId);
  next();
}

export const agentGate: RequestHandler = async (req, res, next) => {
  if (req.path.startsWith("/x402/drive/")) return driveSignature(req, res, next);
  if (req.path !== "/x402/round") return next();
  if (!hasAgentHeaders(req)) {
    res.status(401).json(unsignedRefusal());
    return;
  }
  const withBody = req as typeof req & { rawBody?: Buffer };
  if (!withBody.rawBody) withBody.rawBody = Buffer.alloc(0);
  try {
    const verifier = await verifierFor();
    return verifier.auth()(req, res, next);
  } catch (e) {
    console.error("self agent gate:", (e as Error).message);
    res.status(503).json({ served: false, reason: "Self Agent ID verifier is not available." });
  }
};
