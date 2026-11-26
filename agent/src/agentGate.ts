import type { RequestHandler } from "express";

/**
 * Self Agent ID on the thrift-round seat. An agent with no signature is turned away before any
 * price is offered. A signature is checked on Celo mainnet. Human drive payments are not gated.
 */

export function unsignedRefusal(): { served: false; reason: string } {
  return {
    served: false,
    reason: "This agent has no Self Agent ID. Earmark does not take its payment.",
  };
}

type Verifier = { auth: () => RequestHandler };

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

export const agentGate: RequestHandler = async (req, res, next) => {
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
