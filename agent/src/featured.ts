const DEAD = "0x000000000000000000000000000000000000dead";

export function isThrowawayDrive(d: { label: string; destination: string; closed?: boolean }) {
  if (d.destination.toLowerCase() === DEAD) return true;
  const label = d.label.trim();
  if (label.length < 8) return true;
  // "Agent test: OneSeat" was our own $1 test for another builder's agent: never the drive we show off.
  return /throwaway|wiring test|\btest(ing)?\b|^os$|^tmp$/i.test(label);
}

/** Wiring tests only: the dashboard hides these but keeps short real labels like "Refund". */
export function isTestDrive(d: { label: string; destination: string }) {
  if (d.destination.toLowerCase() === DEAD) return true;
  return /throwaway|wiring test|^test$|^tmp$/i.test(d.label.trim());
}

/** A drive the owner's standing order opened for one person, labelled "<name>'s naira, <day>". Private, never shown off. */
export function isStandingOrderDrive(d: { label: string }) {
  return /'s naira, \d{4}-\d{2}-\d{2}$/.test(d.label.trim());
}

/** Open, named obligation. Never the 0xdead wiring test, a two-letter label like "os", or a standing order's drive. */
export function pickFeatured<T extends { label: string; destination: string; closed: boolean }>(drives: T[]): T | null {
  return drives.find((d) => !d.closed && !isThrowawayDrive(d) && !isStandingOrderDrive(d)) ?? null;
}
