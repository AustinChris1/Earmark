import type { ChainInfo } from "../lib/api";

/**
 * A chain's mark. Celo has its logo in /logos; the others are a letter on the chain's own colour,
 * the same way a coin without a flag gets a letter tile.
 */
export function ChainMark({ chain, size = 20 }: { chain: Pick<ChainInfo, "key" | "name" | "color">; size?: number }) {
  if (chain.key === "celo") {
    return (
      <span className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-black/5" style={{ width: size, height: size }}>
        <img src="/logos/celo.png" alt="" style={{ width: size * 0.7, height: size * 0.7 }} className="object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-1 ring-black/10"
      style={{ width: size, height: size, background: chain.color, fontSize: Math.round(size * 0.5) }}
    >
      {chain.name.charAt(0)}
    </span>
  );
}
