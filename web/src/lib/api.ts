import type { Address } from "viem";

export type TokenInfo = { symbol: string; address: Address; decimals: number; feeCurrency: Address | null };

/** A chain Earmark runs on: what a browser needs to talk to its contract. */
export type ChainInfo = {
  key: string;
  id: number;
  name: string;
  native: { name: string; symbol: string; decimals: number };
  rpcUrl: string;
  explorer: string;
  explorerName: string;
  earmark: Address;
  color: string;
  /** Drives on this chain are numbered from slot × 2^28. */
  slot: number;
  tokens?: Record<string, TokenInfo>;
};

export const SLOT = 2 ** 28;
/** Earmark's number for drive `local` on `chain`. Celo is slot 0, so its numbers are unchanged. */
export const driveIdOn = (chain: Pick<ChainInfo, "slot">, local: number | bigint) => chain.slot * SLOT + Number(local);
export const onchainIdOf = (id: number) => BigInt(id % SLOT);

export type Payment = { tx: string; payer: Address; name: string; amount: string; block: number };

export type Instalment = { seq: number; count: number; paid: number; amount: string; dueAt: number };

export type Drive = {
  you: Instalment | null;
  id: number;
  /** The drive's short public name, used in links ("5SgW6W"). */
  code: string;
  label: string;
  token: TokenInfo;
  destination: Address;
  collector: Address;
  target: string;
  raised: string;
  deadline: number;
  closed: boolean;
  earmark: Address;
  tag: string;
  /** The chain the drive lives on. Older servers leave it out, which means Celo. */
  chain?: ChainInfo;
  /** The number the drive's own contract knows it by: the same as `id` on Celo. */
  onchainId?: string;
  chainId: number;
  rpcUrl: string;
  explorer: string;
  chat: { collectorName: string | null } | null;
  /** Present when Ripio ramps this coin: the country it serves, and the payee's cash-out link. */
  ramp: { country: string; offramp: string } | null;
  /** Present on a bill drive: Earmark pays this provider itself when the drive fills. */
  bill: {
    provider: string;
    category: string;
    number: string;
    naira: number;
    /** "₦15,000", or "2,000 ARS" for a top-up abroad. */
    amountLabel: string;
    status: string;
    settleTx: string | null;
    /** Opened from a wallet on the website: that wallet signs to see the token. */
    openedOnWeb: boolean;
  } | null;
  /** Present on a purchase drive: Earmark buys this through Bitrefill when the drive fills. */
  purchase?: Purchase | null;
  /** Pays Earmark's own wallet with nothing behind it: nothing would ever pay it out. */
  unattached: boolean;
  /** Other coins this drive can be paid in; Earmark swaps them into the drive's coin. */
  payOptions: string[];
  /** Opens again every month on `day`; `latest` is this month's drive code. */
  repeat: {
    day: number;
    paused: boolean;
    nextOn: string | null;
    latest: string;
    setUpOn: "web" | "telegram";
    note: string | null;
    orders?: { enabled: boolean; count: number };
  } | null;
  payments: Payment[];
};

/** How a coin is written for people: Tether's own spelling for its two dollars. */
export function coinName(symbol: string): string {
  return symbol === "USAT" ? "USA₮" : symbol === "USDT" ? "USD₮" : symbol;
}

export type BillProvider = { key: string; label: string; category: "ELECTRICITY" | "AIRTIME" };

export type BillQuote = {
  coin: "USAT" | "USDT";
  token: Address;
  decimals: number;
  quoted: string;
  target: string;
  targetHuman: string;
  label: string;
  payee: Address;
  number: string;
  amountLabel: string;
  /** What the opener signs once the drive exists, with its id in place of {id}. */
  sign: string;
};

export type BillReceipt = { number: string; status: string; purchasedCode: string | null; units: string | null; settleTx: string | null };

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((out as { error?: string }).error ?? `HTTP ${r.status}`);
  return out as T;
}

export const getBillProviders = () => get<BillProvider[]>(`/api/bills/providers`);
/** A Nigerian bill names a provider and naira; a top-up abroad names a country, network and plan. */
export type BillChoice = { provider: string; naira: number } | { country: string; operator: string; plan: string };

export const getBillQuote = (q: BillChoice & { number: string; coin: string }) =>
  get<BillQuote>(`/api/bills/quote?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`);
export const attachBill = (b: BillChoice & { driveId: number; number: string; coin: string; signature: string }) =>
  post<{ ok: true }>(`/api/bills`, b);

export type IntlCountry = { code: string; name: string; currency: string; prefix: string };
export type IntlOperator = { id: string; name: string };
export type IntlPlan = { code: string; name: string; amount: string; currency: string; naira: number };
export const getIntlCountries = () => get<IntlCountry[]>(`/api/bills/intl`);
export const getIntlOperators = (country: string) => get<IntlOperator[]>(`/api/bills/intl?country=${encodeURIComponent(country)}`);
export const getIntlPlans = (operator: string) => get<IntlPlan[]>(`/api/bills/intl?operator=${encodeURIComponent(operator)}`);
export const getBillReceipt = (driveId: number, signature: string) => post<BillReceipt>(`/api/drive/${driveId}/receipt`, { signature });

/** The exact messages the server checks; keep in step with agent/src/recurring.ts. */
export const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export const repeatMessage = (driveId: number, day: number) => `Earmark: open drive #${driveId} again on the ${ordinal(day)} of every month.`;
export const stopRepeatMessage = (driveId: number) => `Earmark: stop opening drive #${driveId} every month.`;
export const setRepeat = (driveId: number, day: number, signature: string) =>
  post<{ ok: true; day: number; nextOn: string }>(`/api/drive/${driveId}/repeat`, { day, signature });
export const stopRepeat = (driveId: number, signature: string) => post<{ ok: true }>(`/api/drive/${driveId}/repeat/stop`, { signature });

/** A standing order: a member's own wallet pays their share of a monthly collection. Its link is its key. */
export type Order = {
  status: "pending" | "active" | "paused" | "stopped";
  name: string;
  fromTelegram: boolean;
  collection: { label: string; day: number; drive: string } | null;
  coin: { symbol: string; address: Address; decimals: number };
  amount: string;
  cap: string;
  maxMonthly: number;
  expiry: number;
  wallet: Address | null;
  agent: Address;
  sessionPublicKey: `0x${string}`;
  permissions: { calls: { to: Address; signature: string }[]; spend: { token: Address; limit: string; period: "month" }[] };
  note: string | null;
  payments: { period: string; drive: string; amount: string; status: string; pullTx: string | null; payTx: string | null; refundTx: string | null; error: string | null }[];
};
export const startOrder = (drive: string, name: string) => post<{ token: string; link: string }>(`/api/orders`, { drive, name });
export const getOrder = (token: string) => get<Order>(`/api/orders/${token}`);
export const prepareOrder = (token: string, wallet: string, amount: string) => post<Order>(`/api/orders/${token}/prepare`, { wallet, amount });
export const confirmOrder = (token: string) => post<Order>(`/api/orders/${token}/granted`, {});
export const changeOrder = (token: string, action: "pause" | "resume" | "stop") => post<Order>(`/api/orders/${token}/${action}`, {});

export type Stats = {
  drives: number;
  payments: number;
  payers: number;
  featured: { id: number; label: string } | null;
  agent: Address;
  earmark: Address;
  /** Names of the chains Earmark is live on, Celo first. */
  chains?: string[];
};

async function get<T>(url: string): Promise<T> {
  const r = await fetch(url);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`);
  return body as T;
}

export const getDrive = (id: number | string, u = "") =>
  get<Drive>(`/api/drive/${id}${u ? `?u=${encodeURIComponent(u)}` : ""}`);
export const getStats = () => get<Stats>(`/api/stats`);

export type DriveSummary = {
  id: number;
  /** The chain's key ("celo", "base"…). */
  chain?: string;
  onchainId?: string;
  label: string;
  token: TokenInfo;
  destination: Address;
  collector: Address;
  target: string;
  raised: string;
  closed: boolean;
  test?: boolean;
};

export const getDrives = () => get<DriveSummary[]>(`/api/drives`);
export const getConfig = () => get<import("./wallet").Config>(`/api/config`);

// --- Webhooks and the badge ---
export type HookEvent = "drive.payment" | "drive.filled" | "drive.closed";
export const HOOK_EVENTS: { key: HookEvent; label: string }[] = [
  { key: "drive.payment", label: "Each payment" },
  { key: "drive.filled", label: "Target reached" },
  { key: "drive.closed", label: "Closed" },
];
export type HookSummary = { id: string; host: string; events: HookEvent[]; status: "ok" | "failing" | "disabled" };
export type HookCreated = { id: string; url: string; events: HookEvent[]; status: string; secret: string };
export type HookDelivery = { id: string; event: string; status: "pending" | "delivered" | "failed"; attempts: number; code: number | null; error: string | null; at: string };

/** The same text the server checks. Adding names the URL; removing and testing name the hook. */
export const hookMessage = (driveId: number, url: string) => `Earmark: send drive #${driveId}'s events to ${url}`;
export const unhookMessage = (driveId: number, hookId: string) => `Earmark: stop sending drive #${driveId}'s events to webhook ${hookId}`;
export const testHookMessage = (driveId: number, hookId: string) => `Earmark: send a test event for drive #${driveId} to webhook ${hookId}`;

export const getHooks = (driveId: number) => get<{ hooks: HookSummary[] }>(`/api/drive/${driveId}/hooks`);
export const addHook = (driveId: number, url: string, events: HookEvent[], signature: string) =>
  post<HookCreated>(`/api/drive/${driveId}/hooks`, { url, events, signature });
export const removeHook = (hookId: string, signature: string) => post<{ ok: true }>(`/api/hooks/${hookId}/remove`, { signature });
export const testHook = (hookId: string, signature: string) =>
  post<{ ok: true; hook: { deliveries: HookDelivery[] } }>(`/api/hooks/${hookId}/test`, { signature });

/** Where links in copied snippets should point: this site, or earmark.chat while working locally. */
export const publicOrigin = () => {
  const o = typeof window === "undefined" ? "" : window.location.origin;
  return !o || /localhost|127\.0\.0\.1/.test(o) ? "https://earmark.chat" : o;
};

// --- Buying together through Bitrefill, on any chain ---------------------------------------------

export type ShopKind = "topup" | "gift";

export type Purchase = {
  kind: ShopKind;
  product: string;
  productId: string;
  country: string;
  value: number;
  currency: string;
  /** "₦500", "$25". */
  amountLabel: string;
  /** Masked: "+2348•••9424". */
  phone: string | null;
  /** collecting, buying, delivered, refunded */
  status: string;
  note: string | null;
  hasCode: boolean;
  /** The chain Bitrefill is paid on: the drive's own, or Base after a bridge. */
  paidOn: string;
  openedOnWeb: boolean;
};

export type ShopItem = {
  id: string;
  name: string;
  brand: string;
  kind: ShopKind;
  currency: string;
  image: string | null;
  categories: string[];
  range: { min: number; max: number; step: number } | null;
  packages: { value: number; label: string }[];
};

export type ShopQuote = {
  kind: ShopKind;
  chain: string;
  chainName: string;
  token: Address;
  decimals: number;
  coin: string;
  target: string;
  targetHuman: string;
  usd: number;
  label: string;
  what: string;
  phone: string | null;
  payee: Address;
  paidOn: string;
  bridged: boolean;
  maxUsd: number;
  /** Why buying is not possible right now, or null. */
  unavailable: string | null;
  /** What the opener signs once the drive exists, with its id in place of {id}. */
  sign: string;
};

export const getShopCatalogue = (country: string) => get<{ country: string; items: ShopItem[] }>(`/api/shop/catalogue?country=${encodeURIComponent(country)}`);
export const getShopQuote = (q: { product: string; value: number; phone?: string; chain: string }) =>
  get<ShopQuote>(`/api/shop/quote?${new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]))}`);
export const attachPurchase = (b: { driveId: number; product: string; value: number; phone?: string; signature: string }) => post<{ ok: true; label: string }>(`/api/shop`, b);
/** The exact message the server checks; keep in step with agent/src/shop.ts. */
export const codeMessage = (driveId: number) => `Earmark: show me the code for drive #${driveId}.`;
export const getGiftCode = (driveId: number, signature: string) => post<{ code: string }>(`/api/drive/${driveId}/code`, { signature });
