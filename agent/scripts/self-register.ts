/**
 * Prints a Self Agent ID registration link for a payer agent.
 * Mainnet needs a real passport in the Self app. This file does not run unless you run it.
 * With --wait it writes the new agent key into .env and does not print the key.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAddress } from "viem";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const human = process.env.SELF_HUMAN_ADDRESS ?? "";
if (!isAddress(human)) {
  console.error("Set SELF_HUMAN_ADDRESS to the wallet that will scan a real passport.");
  process.exit(1);
}

const { requestRegistration } = await import("@selfxyz/agent-sdk");
const session = await requestRegistration({
  mode: "linked",
  network: "mainnet",
  humanAddress: human,
  disclosures: { minimumAge: 18 },
});
console.log(session.scanUrl);
if (session.deepLink) console.log(session.deepLink);
console.log("Scan that with the Self app and a real passport. Pass --wait to store the key when it completes.");

if (!process.argv.includes("--wait")) process.exit(0);
const done = await session.waitForCompletion();
console.log("agent", String(done.agentId), done.agentAddress);
const key = await session.exportKey();
const file = path.join(root, ".env");
const text = existsSync(file) ? readFileSync(file, "utf8") : "";
const line = `SELF_AGENT_KEY=${key}`;
const next = /^SELF_AGENT_KEY=.*$/m.test(text) ? text.replace(/^SELF_AGENT_KEY=.*$/m, line) : `${text.replace(/\s*$/, "")}\n${line}\n`;
writeFileSync(file, next, "utf8");
console.log("The agent key was written to .env as SELF_AGENT_KEY. It was not printed.");
