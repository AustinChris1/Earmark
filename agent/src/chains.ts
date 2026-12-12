/**
 * Every chain Earmark knows, and which of them are live.
 *
 * A chain is live once its Earmark contract address is set (EARMARK_ADDRESS for Celo,
 * EARMARK_ADDRESS_<KEY> for the rest). Until then it is listed here and nowhere else: no picker
 * shows it and no watcher reads it.
 *
 * Drive numbers. The contract on each chain numbers its drives 1, 2, 3… and every table, link and
 * code in Earmark refers to a drive by one number. So each chain owns a block of 2^28 numbers:
 * Celo has the first (its drive 15 is drive 15, as it always was), Base the next (its drive 15 is
 * 268,435,471), and so on. A drive code encodes 32 bits, so a code names the chain as well as the
 * drive, with no new format and nothing stored.
 */
import type { Address, Chain as ViemChain } from "viem";
import { arbitrum, base, celo, optimism, polygon } from "viem/chains";
import { env, explorerUrl, isLocal, LOCAL_CHAIN_ID, publicRpcUrl, TOKENS, type TokenInfo } from "./config.js";

export const SLOT = 2 ** 28;

export type ChainKey = "celo" | "base" | "arbitrum" | "polygon" | "optimism";

export type ChainDef = {
  key: ChainKey;
  /** Which block of drive numbers is this chain's. Never change one once its contract is live. */
  slot: number;
  id: number;
  name: string;
  viem: ViemChain;
  native: { name: string; symbol: string; decimals: number };
  /** Endpoints the server reads and sends through, first one preferred. */
  rpc: string[];
  /** The endpoint browsers get. Never a keyed URL. */
  publicRpc: string;
  explorer: string;
  explorerName: string;
  earmark: Address | "";
  startBlock: string;
  /** Blocks per log query: public endpoints on fast chains refuse wide ranges. */
  logChunk: bigint;
  tokens: Record<string, TokenInfo>;
  /** For the mark the web draws. */
  color: string;
};

const stable = (symbol: string, address: Address): TokenInfo => ({ symbol, address, decimals: 6, feeCurrency: null });

const envOf = (name: string, fallback = "") => process.env[name]?.trim() || fallback;

/**
 * Coins on the other chains: dollars only, each checked on chain for symbol, decimals and chain id
 * before being listed. Tether's coin on Arbitrum and Polygon is USD₮0; people know it as USDT. Optimism
 * has two Tether coins (the old bridged USDT and USD₮0) and no clear favourite, so it lists USDC alone.
 */
const OTHER_TOKENS: Record<Exclude<ChainKey, "celo">, Record<string, TokenInfo>> = {
  base: {
    USDC: stable("USDC", "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"),
  },
  arbitrum: {
    USDC: stable("USDC", "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"),
    USDT: stable("USDT", "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9"),
  },
  polygon: {
    USDC: stable("USDC", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359"),
    USDT: stable("USDT", "0xc2132D05D31c914a87C6611C10748AEb04B58e8F"),
  },
  optimism: {
    USDC: stable("USDC", "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85"),
  },
};

function other(key: Exclude<ChainKey, "celo">, slot: number, viem: ViemChain, d: { rpc: string; explorer: string; explorerName: string; color: string; logChunk: bigint; name?: string }): ChainDef {
  const K = key.toUpperCase();
  const rpc = [envOf(`${K}_RPC_URL`, d.rpc), envOf(`${K}_RPC_FALLBACK`)].filter((u, i, a) => u && a.indexOf(u) === i);
  return {
    key,
    slot,
    id: viem.id,
    name: d.name ?? viem.name.replace(/ One$/, "").replace(/ Mainnet$/, ""),
    viem,
    native: { ...viem.nativeCurrency },
    rpc,
    publicRpc: envOf(`PUBLIC_RPC_URL_${K}`, d.rpc),
    explorer: d.explorer,
    explorerName: d.explorerName,
    earmark: envOf(`EARMARK_ADDRESS_${K}`) as Address | "",
    startBlock: envOf(`START_BLOCK_${K}`),
    logChunk: d.logChunk,
    tokens: OTHER_TOKENS[key],
    color: d.color,
  };
}

/** Read fresh each call, so a test can set an address and see the chain go live. */
export function chainDefs(): ChainDef[] {
  const celoDef: ChainDef = {
    key: "celo",
    slot: 0,
    id: isLocal ? LOCAL_CHAIN_ID : celo.id,
    name: isLocal ? "Local" : "Celo",
    viem: isLocal ? { ...celo, id: LOCAL_CHAIN_ID, name: "Hardhat" } : celo,
    native: { name: "CELO", symbol: "CELO", decimals: 18 },
    rpc: [env.CELO_RPC_URL, env.CELO_RPC_FALLBACK].filter((u, i, a) => u && a.indexOf(u) === i),
    publicRpc: publicRpcUrl,
    explorer: explorerUrl,
    explorerName: "Celoscan",
    earmark: (process.env.EARMARK_ADDRESS ?? env.EARMARK_ADDRESS ?? "") as Address | "",
    startBlock: env.START_BLOCK,
    logChunk: 2000n,
    tokens: TOKENS,
    color: "#FCFF52",
  };
  return [
    celoDef,
    other("base", 1, base, { rpc: "https://mainnet.base.org", explorer: "https://basescan.org", explorerName: "Basescan", color: "#0052FF", logChunk: 1000n }),
    other("arbitrum", 2, arbitrum, { rpc: "https://arb1.arbitrum.io/rpc", explorer: "https://arbiscan.io", explorerName: "Arbiscan", color: "#28A0F0", logChunk: 2000n }),
    // polygon-rpc.com answers 403 since late 2026; drpc serves logs over 1000 blocks without a key.
    other("polygon", 3, polygon, { rpc: "https://polygon.drpc.org", explorer: "https://polygonscan.com", explorerName: "Polygonscan", color: "#8247E5", logChunk: 1000n }),
    other("optimism", 4, optimism, { rpc: "https://mainnet.optimism.io", explorer: "https://optimistic.etherscan.io", explorerName: "Optimism Etherscan", color: "#FF0420", logChunk: 2000n, name: "Optimism" }),
  ];
}

/** Chains with a contract to talk to. Celo first, always. */
export function liveChains(): ChainDef[] {
  return chainDefs().filter((c) => !!c.earmark);
}

export function chainByKey(key: string): ChainDef | undefined {
  const k = key.trim().toLowerCase();
  return chainDefs().find((c) => c.key === k || c.name.toLowerCase() === k);
}

export function liveChain(key: string): ChainDef | undefined {
  const c = chainByKey(key);
  return c?.earmark ? c : undefined;
}

export const celoChain = (): ChainDef => chainDefs()[0];

/** The chain a drive number belongs to, or undefined for a number no chain owns. */
export function chainOfDrive(id: number | bigint): ChainDef | undefined {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return undefined;
  return chainDefs().find((c) => c.slot === Math.floor(n / SLOT));
}

/** The number the drive's own contract knows it by. */
export function onchainId(id: number | bigint): bigint {
  const c = chainOfDrive(id);
  if (!c) throw new Error(`No chain owns drive ${id}.`);
  return BigInt(id) - BigInt(c.slot * SLOT);
}

/** Earmark's number for drive `local` on `chain`. */
export function driveIdOn(chain: ChainDef | ChainKey, local: number | bigint): number {
  const c = typeof chain === "string" ? chainByKey(chain) : chain;
  if (!c) throw new Error(`Unknown chain ${String(chain)}.`);
  const n = Number(local);
  if (!Number.isInteger(n) || n <= 0 || n >= SLOT) throw new Error(`Drive ${local} is outside what Earmark can number on ${c.name}.`);
  return c.slot * SLOT + n;
}

export function isCeloDrive(id: number | bigint): boolean {
  return chainOfDrive(id)?.key === "celo";
}

/**
 * Bills, swaps from other coins, x402 and standing orders run on Celo partners and Celo gas
 * tokens. On any other chain they refuse in words, before anything is signed or spent.
 */
export function requireCelo(id: number | bigint, what: string): void {
  const c = chainOfDrive(id);
  if (c && c.key !== "celo") throw new Error(`${what} works on Celo drives only for now. This drive is on ${c.name}.`);
}

export function tokenOn(chain: ChainDef, symbol: string): TokenInfo | undefined {
  const k = symbol.trim().toLowerCase();
  return Object.values(chain.tokens).find((t) => t.symbol.toLowerCase() === k);
}

export function tokenByAddressOn(chain: ChainDef, address: string): TokenInfo | undefined {
  const a = address.toLowerCase();
  return Object.values(chain.tokens).find((t) => t.address.toLowerCase() === a);
}

/** A drive's coin, looked up on the chain the drive lives on. */
export function tokenOfDrive(id: number | bigint, address: string): TokenInfo | undefined {
  const c = chainOfDrive(id);
  return c ? tokenByAddressOn(c, address) : undefined;
}

export const txUrl = (chain: ChainDef | undefined, hash: string) => `${(chain ?? celoChain()).explorer}/tx/${hash}`;
export const addressUrl = (chain: ChainDef | undefined, address: string) => `${(chain ?? celoChain()).explorer}/address/${address}`;

/** What a browser needs to talk to one chain's contract itself. */
export function chainPublic(c: ChainDef) {
  return {
    key: c.key,
    id: c.id,
    name: c.name,
    native: c.native,
    rpcUrl: c.publicRpc,
    explorer: c.explorer,
    explorerName: c.explorerName,
    earmark: c.earmark,
    color: c.color,
    slot: c.slot,
    tokens: c.tokens,
  };
}
export type ChainPublic = ReturnType<typeof chainPublic>;
