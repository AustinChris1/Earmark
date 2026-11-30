import type { RequestHandler } from "express";

/**
 * Self Agent ID on Earmark's x402 routes, checked on Celo mainnet.
 *
 * The thrift-round seat requires it: an agent with no signature is turned away before any price is
 * offered. A drive payment does not: people and unsigned agents still pay as before. An agent that
 * does sign a drive payment is checked before the 402 and again before settling; a bad signature is
 * refused, and a good one is recorded with the payment as that Self agent's.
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

function hasAgentHeaders(req: { header: (name: string) => string | undefined }): boolean {
  return ["x-self-agent-signature", "x-self-agent-key", "x-self-agent-keytype"].some((name) => req.header(name));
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
