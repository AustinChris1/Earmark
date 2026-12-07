/**
 * Quotes, and only with --send revokes, the Altana session that altana-grant.ts granted.
 * Signed by the person's admin key, never the agent's. After it lands the session key can move nothing.
 *
 * It never prints a key. Used on Celo mainnet on 7 Dec 2026:
 * 0xaa42d479e405d9ed67610b2d5ee7a3a985e10ed4748b5239d223b5328cb0fedd
 */
import { existsSync, readFileSync } from "node:fs";
import type { Hex } from "viem";
import { ALTANA_APP_CODE } from "../src/round.js";
import "../src/config.js";

const send = process.argv.includes("--send");

const adminKey = process.env.ALTANA_ADMIN_KEY as Hex | undefined;
const sessionKey = process.env.ALTANA_SESSION_KEY as Hex | undefined;
if (!adminKey || !/^0x[0-9a-fA-F]{64}$/.test(adminKey)) {
  console.error("Set ALTANA_ADMIN_KEY to the person's key. The agent key is not used.");
  process.exit(1);
}
if (!sessionKey || !/^0x[0-9a-fA-F]{64}$/.test(sessionKey)) {
  console.error("Set ALTANA_SESSION_KEY to the session's key so the session can be loaded.");
  process.exit(1);
}

const file = process.env.ALTANA_SESSION_PATH;
const stored = process.env.ALTANA_SESSION_JSON ?? (file && existsSync(file) ? readFileSync(file, "utf8") : undefined);
if (!stored) {
  console.error("No stored session. Set ALTANA_SESSION_JSON or ALTANA_SESSION_PATH.");
  process.exit(1);
}

const sdk = await import("@altananetwork/sdk");
const client = sdk.createClient({ chains: [sdk.CELO], appCode: [...ALTANA_APP_CODE], agentIdentity: false });
const admin = sdk.signerFromPrivateKey(adminKey);
const wallet = await client.createWallet({ signer: admin });
const session = sdk.deserializeSession(JSON.parse(stored), sdk.signerFromPrivateKey(sessionKey));
console.log("Altana wallet", wallet.address);

const quote = await client.quoteRevokeSession({ wallet, signer: admin, session, feeToken: sdk.NATIVE_TOKEN });
for (const line of quote.lines ?? []) console.log(sdk.formatQuoteLine(line, sdk.CELO));
console.log("quote complete", quote.complete);

if (!send) {
  console.log("Quote only. Pass --send to revoke the session.");
  process.exit(0);
}

const r = await client.revokeSession({ wallet, signer: admin, session, feeToken: sdk.NATIVE_TOKEN });
console.log("status", r.status, "revoke tx", r.transactionHash);
process.exit(0);
