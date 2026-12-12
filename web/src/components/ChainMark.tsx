import type { ChainInfo } from "../lib/api";

/** Each chain's own mark, from its brand kit, in /logos. Celo's is a tile, so it sits inset on white. */
const MARKS: Record<string, { src: string; inset?: boolean }> = {
  celo: { src: "/logos/celo.png", inset: true },
  base: { src: "/logos/base.png" },
  arbitrum: { src: "/logos/arbitrum.png" },
  polygon: { src: "/logos/polygon.png" },
  optimism: { src: "/logos/optimism.png" },
};

/**
 * A chain's mark. A chain Earmark has no logo for yet gets its initial on the chain's colour, the way a
 * coin without a flag gets a letter tile.
 */
export function ChainMark({ chain, size = 20 }: { chain: Pick<ChainInfo, "key" | "name" | "color">; size?: number }) {
  const mark = MARKS[chain.key];
  if (mark) {
    const inner = mark.inset ? size * 0.7 : size;
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-black/10"
        style={{ width: size, height: size }}
      >
        <img src={mark.src} alt="" width={inner} height={inner} decoding="async" className="object-contain" style={{ width: inner, height: inner }} />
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

/** The live chains as an overlapping row of marks, for headers and summaries. */
export function ChainStack({ chains, size = 22 }: { chains: Pick<ChainInfo, "key" | "name" | "color">[]; size?: number }) {
  return (
    <span className="inline-flex items-center" aria-label={chains.map((c) => c.name).join(", ")} role="img">
      {chains.map((c, i) => (
        <span key={c.key} className="rounded-full" style={{ marginLeft: i ? -size * 0.28 : 0, boxShadow: "0 0 0 2px var(--bg)" }}>
          <ChainMark chain={c} size={size} />
        </span>
      ))}
    </span>
  );
}
