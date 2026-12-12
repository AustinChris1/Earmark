/**
 * What outside people and agents have done with Earmark, with the team's own wallets taken out.
 * Prints for the owner only; it publishes nothing.
 *
 *   pnpm -F @earmark/agent outside
 *
 * "Outside" means not a wallet known to be the team's: KNOWN_TEAM, the auto top-up payer, the
 * owner's Self agent, and anything in OUTSIDE_EXCLUDE (comma-separated wallets of friends and
 * family, who are real people but not independent demand). A payment the agent forwarded (x402,
 * a swap, a direct payment) counts as whoever really sent it.
 */
import { formatUnits } from "viem";
import { AUTOPAY_PAYER } from "../src/autopay.js";
import { tokenByAddress } from "../src/config.js";
import { readDrive } from "../src/chain.js";
import { db, realPayerFor } from "../src/db.js";
import { KNOWN_TEAM } from "../src/round.js";

const OWNER_SELF_AGENTS = new Set((process.env.OWNER_SELF_AGENT_IDS ?? "232").split(",").map((s) => s.trim()).filter(Boolean));
const OWNER_TG = new Set((process.env.OWNER_TG_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const team = new Set(
  // The owner's Self agent 232, and the owner's Altana session that paid the nightly cNGN standing order.
  [...KNOWN_TEAM, AUTOPAY_PAYER, "0x0607eCDB3467757F2Fe79bb9b9aCc74b9B53a527", "0x10968FFa3b16511a2B6B15E0BEb6afC04F8e9284", ...(process.env.OUTSIDE_EXCLUDE ?? "").split(",")]
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean),
);

const rows = <T>(sql: string, args: (string | number)[] = []) => db.execute({ sql, args }).then((r) => r.rows as unknown as T[]);

const payments = await rows<{ tx_hash: string; drive_id: number; payer: string; amount: string; created_at: number }>(
  `SELECT p.tx_hash, p.drive_id, p.payer, p.amount, p.created_at FROM payments p ORDER BY p.created_at`,
);
const drives = new Map((await rows<{ id: number; token: string; chat_id: string; collector_tg: string | null }>(`SELECT id, token, chat_id, collector_tg FROM drives`)).map((d) => [d.id, d]));

const outside: { payer: string; drive: number; amount: string; symbol: string; at: number }[] = [];
for (const p of payments) {
  const real = ((await realPayerFor(p.tx_hash)) ?? p.payer).toLowerCase();
  if (team.has(real)) continue;
  // The drives table can miss a drive or its coin; the chain never does.
  const token = drives.get(p.drive_id)?.token;
  const t = tokenByAddress(token && token.length === 42 ? token : (await readDrive(BigInt(p.drive_id))).token);
  outside.push({ payer: real, drive: p.drive_id, amount: t ? formatUnits(BigInt(p.amount), t.decimals) : p.amount, symbol: t?.symbol ?? "?", at: p.created_at });
}

const byCoin = new Map<string, number>();
for (const o of outside) byCoin.set(o.symbol, (byCoin.get(o.symbol) ?? 0) + Number(o.amount));
const payers = new Set(outside.map((o) => o.payer));
const outsideDrives = new Set(outside.map((o) => o.drive));

const agentDrives = (await rows<{ chat_id: string }>(`SELECT chat_id FROM drives WHERE chat_id LIKE 'agent:%'`)).filter(
  (d) => !OWNER_SELF_AGENTS.has(d.chat_id.slice("agent:".length)),
);
const groups = [...drives.values()].filter((d) => /^-\d+$/.test(d.chat_id) && d.collector_tg && !OWNER_TG.has(d.collector_tg));
const orders = await rows<{ tg_id: string | null; status: string }>(`SELECT tg_id, status FROM orders WHERE status = 'active'`).catch(() => []);

console.log(`Outside payments: ${outside.length} from ${payers.size} wallet(s), into ${outsideDrives.size} drive(s)`);
for (const [coin, sum] of byCoin) console.log(`  ${sum.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${coin}`);
console.log(`Drives opened in groups by someone other than the owner: ${groups.length}${OWNER_TG.size ? "" : " (set OWNER_TG_IDS to leave the owner out)"}`);
console.log(`Drives opened by outside Self agents over the API: ${agentDrives.length}`);
console.log(`Active standing orders by members other than the owner: ${orders.filter((o) => !o.tg_id || !OWNER_TG.has(o.tg_id)).length}`);
console.log(`\nLast 10 outside payments:`);
for (const o of outside.slice(-10)) console.log(`  ${new Date(o.at * 1000).toISOString().slice(0, 10)}  drive ${o.drive}  ${o.amount} ${o.symbol}  ${o.payer.slice(0, 6)}…${o.payer.slice(-4)}`);
console.log(`\nFriends and family are real but not independent: list their wallets in OUTSIDE_EXCLUDE before quoting these numbers.`);
process.exit(0);
