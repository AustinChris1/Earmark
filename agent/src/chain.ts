import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  keccak256,
  type Transport,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
} from "viem";
import { celo } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { toDataSuffix } from "@celo/attribution-tags";
import { env, isLocal, LOCAL_CHAIN_ID } from "./config.js";
import { buyRpcFetch } from "./buy.js";
import { celoChain, chainOfDrive, driveIdOn, liveChains, onchainId, type ChainDef, type ChainKey } from "./chains.js";

export const EARMARK_ABI = parseAbi([
  "struct Drive { address token; address destination; address collector; uint256 target; uint256 raised; uint64 deadline; bool closed; string label; }",
  "function createDrive(address token, address destination, uint256 target, uint64 deadline, string label) returns (uint256 id)",
  "function contribute(uint256 id, uint256 amount, string memo)",
  "function close(uint256 id)",
  "function drive(uint256 id) view returns (Drive)",
  "function driveCount() view returns (uint256)",
  "function contributionOf(uint256 id, address payer) view returns (uint256)",
  "event DriveCreated(uint256 indexed id, address indexed collector, address indexed destination, address token, uint256 target, uint64 deadline, string label)",
  "event Contributed(uint256 indexed id, address indexed payer, uint256 amount, uint256 raised, string memo)",
  "event DriveClosed(uint256 indexed id, uint256 raised)",
]);

export const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

// Kept as Celo's own type (not a generic chain) so fee currencies stay typed.
export const chain = isLocal ? { ...celo, id: LOCAL_CHAIN_ID, name: "Hardhat" } : celo;
export const account = privateKeyToAccount(env.AGENT_PRIVATE_KEY);

/**
 * A send the node already holds is not a failure. When a retry of eth_sendRawTransaction (after a
 * timeout, or on the next endpoint) is answered "already known", the first attempt reached the
 * network: return that transaction's hash instead of failing a payment that is already on its way.
 * Exported for tests.
 */
export function isAlreadyKnown(e: unknown): boolean {
  const text = [(e as { details?: string })?.details, (e as Error)?.message, String((e as { cause?: unknown })?.cause ?? "")].join(" ");
  return /already known|already imported|known transaction/i.test(text);
}
function sendsOnce(t: Transport): Transport {
  return (opts) => {
    const inner = t(opts);
    return {
      ...inner,
      async request(args: { method: string; params?: unknown }) {
        try {
          return await inner.request(args as never);
        } catch (e) {
          const raw = (args.params as unknown[] | undefined)?.[0];
          if (args.method === "eth_sendRawTransaction" && typeof raw === "string" && isAlreadyKnown(e)) return keccak256(raw as Hex);
          throw e;
        }
      },
    } as ReturnType<Transport>;
  };
}

// One endpoint is a single point of failure for a watcher that must not miss a payment. When both
// fail, Earmark buys reads from Chainstack through buy, batched so one payment covers many calls.
const endpoints = [env.CELO_RPC_URL, env.CELO_RPC_FALLBACK].filter((u, i, a) => u && a.indexOf(u) === i);
const paidNode = Number(env.BUY_DAILY_USD) > 0
  ? [http(`${env.BUY_GATEWAY}/chainstack/celo`, { fetchFn: buyRpcFetch, batch: { batchSize: 2000, wait: 20 }, retryCount: 0 })]
  : [];
const transport = isLocal
  ? http(env.CELO_RPC_URL)
  : endpoints.length + paidNode.length < 2
    ? http(env.CELO_RPC_URL)
    : fallback([...endpoints.map((u) => http(u)), ...paidNode]);

export const publicClient = createPublicClient({ chain, transport });
// Sending is never routed through buy: buy is for paid reads, and a spent daily budget there must not
// stop a payment. Transactions go only to the free endpoints, so a refusal shows its own reason.
const writeTransport = isLocal || endpoints.length < 2 ? sendsOnce(http(env.CELO_RPC_URL)) : fallback(endpoints.map((u) => sendsOnce(http(u))));
export const walletClient = createWalletClient({ chain, account, transport: writeTransport });

/**
 * The clients for one chain. Celo's are the ones above, unchanged. Another chain gets its own pair
 * the first time a drive there needs one; the agent's key is the same on every chain, and gas there
 * is paid in that chain's own coin.
 */
type Clients = { def: ChainDef; pub: typeof publicClient; wallet: typeof walletClient; earmark: Address };
const clientCache = new Map<ChainKey, Clients>();
export function clientsFor(def: ChainDef): Clients {
  if (!def.earmark) throw new Error(`Earmark is not on ${def.name} yet.`);
  const hit = clientCache.get(def.key);
  if (hit && hit.earmark === def.earmark) return hit;
  let made: Clients;
  if (def.key === "celo") {
    made = { def, pub: publicClient, wallet: walletClient, earmark: def.earmark };
  } else {
    const read = def.rpc.length > 1 ? fallback(def.rpc.map((u) => http(u))) : http(def.rpc[0]);
    const write = def.rpc.length > 1 ? fallback(def.rpc.map((u) => sendsOnce(http(u)))) : sendsOnce(http(def.rpc[0]));
    made = {
      def,
      pub: createPublicClient({ chain: def.viem, transport: read }) as unknown as typeof publicClient,
      wallet: createWalletClient({ chain: def.viem, account, transport: write }) as unknown as typeof walletClient,
      earmark: def.earmark,
    };
  }
  clientCache.set(def.key, made);
  return made;
}

/** The chain and clients behind an Earmark drive number. */
function forDrive(id: bigint | number): Clients & { local: bigint } {
  const def = chainOfDrive(id);
  if (!def) throw new Error(`There is no drive ${id}.`);
  return { ...clientsFor(def), local: onchainId(id) };
}

// Every agent transaction carries the hackathon attribution tag.
export const tagSuffix: Hex | undefined = env.ATTRIBUTION_TAG ? toDataSuffix(env.ATTRIBUTION_TAG) : undefined;
// Gas token: set AGENT_FEE_CURRENCY to a fee adapter to pay gas in a stablecoin, otherwise gas is paid in CELO.
export const agentFeeCurrency: Address | undefined = env.AGENT_FEE_CURRENCY
  ? (env.AGENT_FEE_CURRENCY as Address)
  : undefined;

const tokenCache = new Map<string, { symbol: string; address: Address; decimals: number; feeCurrency: null }>();

// Falls back to reading ERC20 metadata for tokens outside the known list, such as a local test token.
export async function readTokenInfo(address: Address, def: ChainDef = celoChain()) {
  const key = `${def.key}:${address.toLowerCase()}`;
  const hit = tokenCache.get(key);
  if (hit) return hit;
  const pub = def.key === "celo" ? publicClient : clientsFor(def).pub;
  const [symbol, decimals] = await Promise.all([
    pub.readContract({ address, abi: ERC20_ABI, functionName: "symbol" }),
    pub.readContract({ address, abi: ERC20_ABI, functionName: "decimals" }),
  ]);
  const info = { symbol, address, decimals: Number(decimals), feeCurrency: null as null };
  tokenCache.set(key, info);
  return info;
}

export function requireEarmark(): Address {
  if (!env.EARMARK_ADDRESS) throw new Error("EARMARK_ADDRESS not set; deploy the contract first");
  return env.EARMARK_ADDRESS;
}

/** Opens a drive on `chain` (Celo unless said otherwise) and returns Earmark's number for it. */
export async function createDriveOnchain(args: {
  token: Address;
  destination: Address;
  target: bigint;
  deadline: bigint;
  label: string;
  chain?: ChainDef;
}): Promise<{ id: bigint; hash: Hex }> {
  const def = args.chain ?? celoChain();
  if (def.key === "celo") requireEarmark();
  const c = clientsFor(def);
  const celoTx = def.key === "celo";
  const hash = await c.wallet.writeContract({
    address: c.earmark,
    abi: EARMARK_ABI,
    functionName: "createDrive",
    args: [args.token, args.destination, args.target, args.deadline, args.label],
    dataSuffix: celoTx ? tagSuffix : undefined,
    feeCurrency: celoTx ? agentFeeCurrency : undefined,
  } as never);
  const receipt = await c.pub.waitForTransactionReceipt({ hash });
  const [log] = parseEventLogs({ abi: EARMARK_ABI, eventName: "DriveCreated", logs: receipt.logs });
  if (!log) throw new Error(`DriveCreated not found in ${hash}`);
  return { id: BigInt(driveIdOn(def, log.args.id)), hash };
}

const ERC20_TRANSFER_ABI = parseAbi(["function transfer(address to, uint256 amount) returns (bool)"]);

/** Sends tokens the agent is holding for someone back to them. Gas in CELO, so the refund is exact. */
/**
 * Tokens whose transfer reverts when the attribution suffix is appended to the calldata. Seen on
 * wBRL: a tagged transfer fails, so its transfers go untagged and the tag stays on the swap.
 */
const SUFFIX_REJECTED = new Set(["0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0".toLowerCase()]);
export function rejectsSuffix(token: Address): boolean {
  return SUFFIX_REJECTED.has(token.toLowerCase());
}

export async function refundFromAgent(
  token: Address,
  to: Address,
  amount: bigint,
  opts: { onSent?: (hash: Hex) => void | Promise<void> } = {},
): Promise<Hex> {
  const hash = await walletClient.writeContract({
    address: token,
    abi: ERC20_TRANSFER_ABI,
    functionName: "transfer",
    args: [to, amount],
    dataSuffix: rejectsSuffix(token) ? undefined : tagSuffix,
  });
  // Persist the hash before waiting, so a crash cannot send the refund twice.
  if (opts.onSent) await opts.onSent(hash);
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/** The same refund on any live chain: Celo goes through `refundFromAgent`, others pay gas in their own coin. */
export async function refundOnChain(def: ChainDef, token: Address, to: Address, amount: bigint): Promise<Hex> {
  if (def.key === "celo") return refundFromAgent(token, to, amount);
  const c = clientsFor(def);
  const hash = await c.wallet.writeContract({ address: token, abi: ERC20_TRANSFER_ABI, functionName: "transfer", args: [to, amount], chain: def.viem, account } as never);
  await c.pub.waitForTransactionReceipt({ hash });
  return hash;
}

// Forwards value the agent received off-band (x402) into a drive, credited to `memo`.
export async function contributeFromAgent(
  id: bigint,
  token: Address,
  amount: bigint,
  memo: string,
  opts: { celoGas?: boolean; onSent?: (hash: Hex) => void | Promise<void> } = {},
): Promise<Hex> {
  const c = forDrive(id);
  const earmark = c.earmark;
  const onCelo = c.def.key === "celo";
  const pub = c.pub;
  const wallet = c.wallet;
  const suffix = onCelo ? tagSuffix : undefined;
  // An x402 settlement lands the exact amount, so paying gas out of the same token would leave the
  // forward short by the fee. When there is no spare, gas comes from CELO instead.
  const balance = await pub.readContract({ address: token, abi: ERC20_ABI, functionName: "balanceOf", args: [account.address] });
  const feeCurrency = onCelo && !opts.celoGas && balance - amount >= amount / 10n ? agentFeeCurrency : undefined;
  const allowance = await pub.readContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [account.address, earmark],
  });
  if (allowance < amount) {
    const approveHash = await wallet.writeContract({
      address: token,
      abi: ERC20_ABI,
      functionName: "approve",
      args: [earmark, amount],
      dataSuffix: suffix,
      feeCurrency,
    } as never);
    await pub.waitForTransactionReceipt({ hash: approveHash });
  }
  const hash = await wallet.writeContract({
    address: earmark,
    abi: EARMARK_ABI,
    functionName: "contribute",
    args: [c.local, amount, memo],
    dataSuffix: suffix,
    feeCurrency,
  } as never);
  // Persist the hash before waiting, so a crash cannot contribute the same transfer twice.
  if (opts.onSent) await opts.onSent(hash);
  await pub.waitForTransactionReceipt({ hash });
  return hash;
}

export async function closeDriveOnchain(id: bigint): Promise<Hex> {
  const c = forDrive(id);
  const onCelo = c.def.key === "celo";
  const hash = await c.wallet.writeContract({
    address: c.earmark,
    abi: EARMARK_ABI,
    functionName: "close",
    args: [c.local],
    dataSuffix: onCelo ? tagSuffix : undefined,
    feeCurrency: onCelo ? agentFeeCurrency : undefined,
  } as never);
  await c.pub.waitForTransactionReceipt({ hash });
  return hash;
}

// A wallet is a verified human when it holds Self's soulbound token for our flow.
export async function isVerifiedHuman(address: Address): Promise<boolean> {
  if (!env.SELF_SBT_ADDRESS) return false;
  const balance = await publicClient.readContract({
    address: env.SELF_SBT_ADDRESS,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [address],
  });
  return balance > 0n;
}

export async function driveCount(def: ChainDef = celoChain()): Promise<bigint> {
  if (def.key === "celo") return publicClient.readContract({ address: requireEarmark(), abi: EARMARK_ABI, functionName: "driveCount" });
  const c = clientsFor(def);
  return c.pub.readContract({ address: c.earmark, abi: EARMARK_ABI, functionName: "driveCount" });
}

// Reads the most recent drives straight from chain, newest first, so the dashboard needs no index.
// Every live chain is read; a chain whose endpoint is down is left out rather than failing the list.
export async function listDrives(limit = 100) {
  const perChain = await Promise.all(
    liveChains().map(async (def) => {
      try {
        const count = Number(await driveCount(def));
        const ids: number[] = [];
        for (let i = count; i > 0 && ids.length < limit; i--) ids.push(driveIdOn(def, i));
        return await Promise.all(ids.map(async (id) => ({ id, chain: def.key, ...(await readDrive(BigInt(id))) })));
      } catch (e) {
        if (def.key === "celo") throw e;
        console.error(`listDrives ${def.key}:`, (e as Error).message);
        return [];
      }
    }),
  );
  return perChain.flat().filter((d) => d.destination !== "0x0000000000000000000000000000000000000000");
}

/** The contract refuses contributions after a drive's deadline, so past it a drive is as good as closed. */
export function pastDeadline(d: { deadline: bigint | number }): boolean {
  const at = Number(d.deadline);
  return at > 0 && Date.now() / 1000 > at;
}

const ZERO = "0x0000000000000000000000000000000000000000" as Address;
/** What the contract answers for a drive that does not exist, for numbers no live chain owns. */
const NO_DRIVE = { token: ZERO, destination: ZERO, collector: ZERO, target: 0n, raised: 0n, deadline: 0n, closed: false, label: "" };

export async function readDrive(id: bigint) {
  const def = chainOfDrive(id);
  if (!def || def.key === "celo") {
    if (!def) return { ...NO_DRIVE };
    return publicClient.readContract({ address: requireEarmark(), abi: EARMARK_ABI, functionName: "drive", args: [id] });
  }
  if (!def.earmark) return { ...NO_DRIVE };
  const c = clientsFor(def);
  return c.pub.readContract({ address: c.earmark, abi: EARMARK_ABI, functionName: "drive", args: [onchainId(id)] });
}

/** The same read from Chainstack's node, bought through buy (and paid by Agent Vault first). Null when buy is off. */
export async function readDrivePaid(id: bigint) {
  if (!paidNode.length || chainOfDrive(id)?.key !== "celo") return null;
  const paid = createPublicClient({ chain, transport: paidNode[0] });
  return paid.readContract({ address: requireEarmark(), abi: EARMARK_ABI, functionName: "drive", args: [id] });
}
