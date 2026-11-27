/**
 * Quotes, and only with --send grants, an Altana session on Celo.
 * The session may transfer USD₮ and USDC. It may not call Textile: the swap is sent
 * by the agent wallet so the event tag sits on the swap calldata.
 *
 * The first grant spends the registration fee. This file does not run unless you run it.
 * It never prints the session key.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { generatePrivateKey } from "viem/accounts";
import { formatUnits, type Address, type Hex } from "viem";
import { ALTANA_APP_CODE } from "../src/round.js";
import { tokenBySymbol } from "../src/config.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const send = process.argv.includes("--send");

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function upsertEnv(name: string, value: string) {
  const file = path.join(root, ".env");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}=.*$`, "m");
  const next = pattern.test(text) ? text.replace(pattern, () => line) : `${text.replace(/\s*$/, "")}\n${line}\n`;
  writeFileSync(file, next, "utf8");
}

const adminKey = process.env.ALTANA_ADMIN_KEY as Hex | undefined;
if (!adminKey || !/^0x[0-9a-fA-F]{64}$/.test(adminKey)) {
  console.error("Set ALTANA_ADMIN_KEY to the person's key. The agent key is not used.");
  process.exit(1);
}
const until = arg("--until");
if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
  console.error("Pass --until YYYY-MM-DD. The session expires at the end of that UTC day.");
  process.exit(1);
}
const usdtCap = BigInt(Math.round(Number(arg("--usdt") ?? "20") * 1_000_000));
if (usdtCap < 1_000_000n || usdtCap > 100_000_000n) {
  console.error("The USD₮ cap must be between 1 and 100.");
  process.exit(1);
}

const usdt = tokenBySymbol("USDT")!;
const usdc = tokenBySymbol("USDC")!;
const expiry = Math.floor(Date.parse(`${until}T23:59:59Z`) / 1000);

const sdk = await import("@altananetwork/sdk");
const client = sdk.createClient({
  chains: [sdk.CELO],
  appCode: [...ALTANA_APP_CODE],
  agentIdentity: false,
});
const admin = sdk.signerFromPrivateKey(adminKey);
const wallet = await client.createWallet({ signer: admin });
console.log("Admin", admin.address);
console.log("Altana wallet", wallet.address);

const permissions = {
  calls: [{ to: usdt.address }, { to: usdc.address }],
  spend: [
    { limit: usdtCap, period: "day" as const, token: usdt.address },
    { limit: 5_000_000n, period: "day" as const, token: usdc.address },
  ],
};
const grant = {
  wallet,
  signer: admin,
  permissions,
  expiry,
  chainId: 42220,
  feeToken: sdk.NATIVE_TOKEN,
  x402Tokens: [usdt.address, usdc.address] as Address[],
};

const quote = await client.quoteGrantSession(grant);
for (const line of quote.lines ?? []) console.log(sdk.formatQuoteLine(line, sdk.CELO));
for (const line of quote.balances ?? []) {
  const dec = line.decimals ?? 18;
  console.log(
    `${line.symbol ?? "token"} balance ${formatUnits(line.balance ?? 0n, dec)} needed ${formatUnits(line.needed ?? 0n, dec)} sufficient ${line.sufficient}`,
  );
}
console.log("quote complete", quote.complete);

if (!send) {
  console.log("Quote only. Pass --send to grant the session. That spends the registration fee.");
  process.exit(0);
}

const sessionKey = generatePrivateKey();
const session = await client.grantSession({
  ...grant,
  sessionSigner: sdk.signerFromPrivateKey(sessionKey),
});
if (session.status && session.status !== "granted") {
  console.error("The session was not granted.");
  process.exit(1);
}
const sessionFile = path.join(root, "altana-session.json");
const serialized = JSON.stringify(sdk.serializeSession(session));
writeFileSync(sessionFile, serialized, "utf8");
upsertEnv("ALTANA_SESSION_KEY", sessionKey);
upsertEnv("ALTANA_SESSION_PATH", sessionFile);
upsertEnv("ALTANA_SESSION_JSON", serialized);
console.log("Session stored. The key is in .env and was not printed.");
console.log("Grant", session.transactionHash ?? "(see the legs)");
for (const leg of session.legs ?? []) {
  console.log("leg", leg.chainId, leg.kind, leg.status, leg.transactionHash ?? "", leg.reason ?? "");
  if (leg.rootRegistration) {
    console.log("root", leg.rootRegistration.status, leg.rootRegistration.transactionHash ?? "");
  }
}
