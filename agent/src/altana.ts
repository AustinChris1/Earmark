import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SerializedSession } from "@altananetwork/sdk";
import { encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import { account } from "./chain.js";
import { env, tokenBySymbol } from "./config.js";
import { ALTANA_APP_CODE, OPEN_BUSINESS_TAG } from "./round.js";

/**
 * Moves USD₮ from a person's Altana session into the agent, so the agent can swap it.
 * The session is the only signer here. The Textile swap itself is sent later by the agent
 * wallet, where the event tag is appended to the swap calldata.
 */

const here = path.dirname(fileURLToPath(import.meta.url));

export function sessionPath(): string {
  return process.env.ALTANA_SESSION_PATH || path.resolve(here, "../../altana-session.json");
}

export function sessionConfigured(): boolean {
  if (!process.env.ALTANA_SESSION_KEY) return false;
  return !!process.env.ALTANA_SESSION_JSON || existsSync(sessionPath());
}

async function loadStored(): Promise<string> {
  if (process.env.ALTANA_SESSION_JSON) return process.env.ALTANA_SESSION_JSON;
  return readFile(sessionPath(), "utf8");
}

/** Sends `amount` USD₮ from the session to `to`: the agent by default, or the owner's Self agent. */
export async function fundFromSession(amount: bigint, to: Address = account.address): Promise<{ tx: Hex; from: Address }> {
  if (env.ATTRIBUTION_TAG !== OPEN_BUSINESS_TAG) {
    throw new Error("Session funding only sends with the Agents Open for Business tag.");
  }
  if (!sessionConfigured()) throw new Error("No Altana session is stored.");
  const key = process.env.ALTANA_SESSION_KEY as Hex;
  const sdk = await import("@altananetwork/sdk");
  const client = sdk.createClient({
    chains: [sdk.CELO],
    appCode: ALTANA_APP_CODE,
    agentIdentity: false,
  });
  const stored = JSON.parse(await loadStored()) as SerializedSession;
  if (!stored || typeof stored !== "object" || typeof stored.walletAddress !== "string") {
    throw new Error("The stored Altana session is not a session.");
  }
  const session = sdk.deserializeSession(stored, sdk.signerFromPrivateKey(key));
  const usdt = tokenBySymbol("USDT");
  if (!usdt) throw new Error("USD₮ is not configured.");
  const data = encodeFunctionData({
    abi: parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]),
    functionName: "transfer",
    args: [to, amount],
  });
  const result = await client.execute({
    session,
    chainId: 42220,
    feeToken: usdt.address,
    calls: [{ to: usdt.address, data }],
  });
  if (result.status !== "CONFIRMED" || !result.transactionHash) {
    throw new Error("The session transfer was not confirmed.");
  }
  return { tx: result.transactionHash, from: session.walletAddress };
}
