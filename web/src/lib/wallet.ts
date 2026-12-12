import { createPublicClient, createWalletClient, custom, defineChain, getAddress, http, type Address } from "viem";
import type { ChainInfo } from "./api";

export type Config = {
  earmark: Address;
  tag: string;
  chainId: number;
  rpcUrl: string;
  explorer: string;
  agent: Address;
  tokens: Record<string, { symbol: string; address: Address; decimals: number; feeCurrency: Address | null }>;
  /** Every chain with a live contract, Celo first. Missing from older servers: Celo only. */
  chains?: ChainInfo[];
};

const CELO_NATIVE = { name: "CELO", symbol: "CELO", decimals: 18 };

/** Celo, described from the config's own fields, for a server that does not list chains. */
export function celoInfo(cfg: Config): ChainInfo {
  return {
    key: "celo",
    id: cfg.chainId,
    name: cfg.chainId === 42220 ? "Celo" : "Local",
    native: CELO_NATIVE,
    rpcUrl: cfg.rpcUrl,
    explorer: cfg.explorer,
    explorerName: "Celoscan",
    earmark: cfg.earmark,
    color: "#FCFF52",
    slot: 0,
    tokens: cfg.tokens,
  };
}

export const chainsOf = (cfg: Config): ChainInfo[] => (cfg.chains?.length ? cfg.chains : [celoInfo(cfg)]);

export function viemChain(c: Pick<ChainInfo, "id" | "name" | "native" | "rpcUrl">) {
  return defineChain({ id: c.id, name: c.name, nativeCurrency: c.native, rpcUrls: { default: { http: [c.rpcUrl] } } });
}

export const publicOn = (c: ChainInfo) => createPublicClient({ chain: viemChain(c), transport: http(c.rpcUrl) });

export function walletOn(c: ChainInfo, account: Address) {
  if (!window.ethereum) throw new Error("No wallet found.");
  return createWalletClient({ chain: viemChain(c), account, transport: custom(window.ethereum) });
}

declare global {
  interface Window {
    ethereum?: {
      isMiniPay?: boolean;
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
      on?: (event: string, handler: (...args: unknown[]) => void) => void;
    };
  }
}

type Eip1193 = NonNullable<Window["ethereum"]>;

/**
 * In-app wallet browsers do not all expose `window.ethereum` the same way. Bitget keeps its own
 * under `window.bitkeep`, newer wallets announce themselves over EIP-6963, and some inject a beat
 * after the page starts. Everything else on the site reads `window.ethereum`, so whichever is found
 * is put there. Call once, before the first render.
 */
export function discoverWallet(onFound?: () => void) {
  const w = window as Window & { bitkeep?: { ethereum?: Eip1193 } };
  const adopt = (p: Eip1193 | undefined) => {
    if (!p || window.ethereum) return;
    window.ethereum = p;
    onFound?.();
  };
  adopt(w.bitkeep?.ethereum);
  window.addEventListener("eip6963:announceProvider", (ev) => adopt((ev as CustomEvent<{ provider?: Eip1193 }>).detail?.provider));
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  window.addEventListener("ethereum#initialized", () => onFound?.(), { once: true });
  // A late injection: look again shortly after load.
  setTimeout(() => adopt(w.bitkeep?.ethereum), 600);
}

export function chainFor(cfg: Config) {
  return defineChain({
    id: cfg.chainId,
    name: cfg.chainId === 42220 ? "Celo" : "Local",
    nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
    rpcUrls: { default: { http: [cfg.rpcUrl] } },
  });
}

export function publicFor(cfg: Config) {
  return createPublicClient({ chain: chainFor(cfg), transport: http(cfg.rpcUrl) });
}

export async function connect(cfg: Config): Promise<Address> {
  if (!window.ethereum) {
    throw new Error("No wallet found. Open this in MiniPay, or install a Celo compatible wallet.");
  }
  const [raw] = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
  await ensureChain(cfg);
  return getAddress(raw);
}

/**
 * MetaMask, Rabby and friends start on whatever network the user last used. viem refuses to send
 * from a client whose chain differs from the wallet's, so switch first, adding Celo if it is missing.
 * MiniPay is Celo only and does not implement these methods, so it is left alone.
 */
export async function ensureChain(target: {
  chainId: number;
  rpcUrl: string;
  explorer?: string;
  name?: string;
  native?: { name: string; symbol: string; decimals: number };
}): Promise<void> {
  const eth = window.ethereum;
  const name = target.name ?? (target.chainId === 42220 ? "Celo" : "Local");
  // MiniPay lives on Celo and nowhere else: a drive on another network has to be paid from another wallet.
  if (eth?.isMiniPay && target.chainId !== 42220 && target.name) {
    throw new Error(`This drive is on ${name}, and MiniPay only works on Celo. Open the link in MetaMask, Coinbase Wallet or another wallet that has ${name}.`);
  }
  if (!eth || eth.isMiniPay) return;
  const wanted = `0x${target.chainId.toString(16)}`;
  const current = (await eth.request({ method: "eth_chainId" }).catch(() => null)) as string | null;
  if (current && current.toLowerCase() === wanted) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: wanted }] });
  } catch (e) {
    const err = e as { code?: number; message?: string };
    const unknownChain = err.code === 4902 || /4902|unrecognized|not (been )?added/i.test(err.message ?? "");
    if (!unknownChain) throw new Error(`Switch your wallet to ${name} and try again.`);
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: wanted,
          chainName: name,
          nativeCurrency: target.native ?? CELO_NATIVE,
          rpcUrls: [target.rpcUrl],
          ...(target.explorer ? { blockExplorerUrls: [target.explorer] } : {}),
        },
      ],
    });
  }
}

// MiniPay injects an already connected account, so the dashboard can skip the connect step there.
export async function silentAccount(): Promise<Address | null> {
  if (!window.ethereum) return null;
  try {
    const accounts = (await window.ethereum.request({ method: "eth_accounts" })) as string[];
    return accounts?.[0] ? getAddress(accounts[0]) : null;
  } catch {
    return null;
  }
}

export function walletFor(cfg: Config, account: Address) {
  if (!window.ethereum) throw new Error("No wallet found.");
  return createWalletClient({ chain: chainFor(cfg), account, transport: custom(window.ethereum) });
}
