import { InlineKeyboard } from "grammy";
import { TOKENS } from "./config.js";
import type { ChainDef } from "./chains.js";
import { PROVIDERS, type BillCategory } from "./abapay.js";

// Callback payloads stay short: Telegram caps callback_data at 64 bytes.
export const CB = {
  pay: (id: number) => `p:${id}`,
  tally: (id: number) => `t:${id}`,
  remind: (id: number) => `r:${id}`,
  plan: (id: number, days: string, count: number) => `pl:${id}:${days}:${count}`,
  planMenu: (id: number) => `pm:${id}`,
  splitHelp: (id: number) => `sh:${id}`,
  split: (id: number) => `se:${id}`,
  close: (id: number) => `cl:${id}`,
  closeYes: (id: number) => `cy:${id}`,
  confirmNew: "nw:go",
  cancelNew: "nw:no",
  newToken: (symbol: string) => `nw:t:${symbol}`,
  newMoreTokens: "nw:more",
  newChain: (key: string) => `nw:c:${key}`,
  billStart: "bl:start",
  billCategory: (c: "E" | "A") => `bl:cat:${c}`,
  billProvider: (key: string) => `bl:p:${key}`,
  billNaira: (n: number | "other") => `bl:n:${n}`,
  billCoin: (c: string) => `bl:t:${c}`,
  billGo: "bl:go",
  billCancel: "bl:no",
  dismiss: "x",
  join: "m:join",
  repeat: (id: number) => `rp:n:${id}`,
  badge: (id: number) => `bg:${id}`,
  repeatDay: (id: number, day: number) => `rp:d:${id}:${day}`,
  repeatPause: (rid: number) => `rp:p:${rid}`,
  repeatResume: (rid: number) => `rp:r:${rid}`,
  repeatStop: (rid: number) => `rp:s:${rid}`,
  order: (rid: number) => `so:n:${rid}`,
  orderPause: (oid: number) => `so:p:${oid}`,
  orderResume: (oid: number) => `so:r:${oid}`,
  orderStop: (oid: number) => `so:s:${oid}`,
};

export function driveKeyboard(id: number, opts: { closed?: boolean } = {}) {
  const kb = new InlineKeyboard();
  if (!opts.closed) {
    kb.text("Pay my share", CB.pay(id)).text("Who has paid", CB.tally(id)).row();
    kb.text("Split evenly", CB.split(id)).text("Set instalments", CB.planMenu(id)).row();
    kb.text("Nudge everyone", CB.remind(id)).text("Close drive", CB.close(id)).row();
    kb.text("🔁 Repeat monthly", CB.repeat(id)).text("🖼 Website badge", CB.badge(id)).row();
  } else {
    kb.text("Who has paid", CB.tally(id)).row();
  }
  return kb;
}

export function payKeyboard(url: string) {
  return new InlineKeyboard().url("Open pay page", url).row().text("Dismiss", CB.dismiss);
}

export function planMenuKeyboard(id: number) {
  return new InlineKeyboard()
    .text("Weekly x4", CB.plan(id, "weekly", 4))
    .text("Weekly x8", CB.plan(id, "weekly", 8))
    .row()
    .text("Daily x5", CB.plan(id, "daily", 5))
    .text("Monthly x3", CB.plan(id, "monthly", 3))
    .row()
    .text("Dismiss", CB.dismiss);
}

export function refreshKeyboard(id: number) {
  return new InlineKeyboard().text("Refresh", CB.tally(id)).text("Dismiss", CB.dismiss);
}

export function confirmNewKeyboard() {
  return new InlineKeyboard().text("Create drive", CB.confirmNew).text("Cancel", CB.cancelNew);
}

export function confirmCloseKeyboard(id: number) {
  return new InlineKeyboard().text("Yes, close it", CB.closeYes(id)).text("Keep it open", CB.dismiss);
}

/** How a coin is written for people: Tether's own spelling for its two dollars. */
export function coinName(symbol: string): string {
  return symbol === "USAT" ? "USA₮" : symbol === "USDT" ? "USD₮" : symbol;
}

// The coins most drives use; everything else is one tap away.
const COMMON = ["USDT", "USDC", "USAT", "cNGN", "wARS", "wBRL"];

/** Which network a new drive opens on. Only shown when Earmark is live on more than one. */
export function newChainKeyboard(chains: ChainDef[]) {
  const kb = new InlineKeyboard();
  for (const c of chains) {
    const what = c.key === "celo" ? "every coin, bills" : Object.values(c.tokens).map((t) => coinName(t.symbol)).join(", ");
    kb.text(`${c.name} · ${what}`, CB.newChain(c.key)).row();
  }
  return kb.text("Cancel", CB.cancelNew);
}

export function newTokenKeyboard(all = false, chain?: ChainDef) {
  const kb = new InlineKeyboard();
  // Another chain has a short list of dollars and no bills, but it can buy through Bitrefill.
  if (chain && chain.key !== "celo") {
    const list = Object.values(chain.tokens).map((t) => t.symbol);
    list.forEach((s) => kb.text(coinName(s), CB.newToken(s)));
    return kb.row().text("🛍 Airtime, data or a gift card", "sp:start").row().text("Cancel", CB.cancelNew);
  }
  const symbols = all ? Object.values(TOKENS).map((t) => t.symbol) : COMMON;
  symbols.forEach((s, i) => {
    kb.text(coinName(s), CB.newToken(s));
    if (i % 3 === 2) kb.row();
  });
  if (symbols.length % 3) kb.row();
  if (!all) kb.text("More coins", CB.newMoreTokens).row();
  return kb
    .text("⚡ It's a bill: a phone top-up or electricity", CB.billStart)
    .row()
    .text("🛍 Airtime, data or a gift card, on any chain", "sp:start")
    .row()
    .text("Cancel", CB.cancelNew);
}

export function billCategoryKeyboard() {
  return new InlineKeyboard()
    .text("📱 Phone top-up", "bl:phone")
    .text("💡 Electricity · Nigeria", CB.billCategory("E"))
    .row()
    .text("🌍 Another kind of bill?", "bl:out")
    .row()
    .text("Cancel", CB.billCancel);
}

export function outsideNigeriaKeyboard() {
  return new InlineKeyboard()
    .text("🌍 Top up a phone abroad", "ab:start")
    .row()
    .text("➕ Drive to a trusted person", "m:new")
    .row()
    .text("Dismiss", CB.dismiss);
}

// Where the group's people abroad most likely are; any other country is typed.
const COUNTRIES: [string, string][] = [
  ["AR", "🇦🇷 Argentina"],
  ["BR", "🇧🇷 Brazil"],
  ["MX", "🇲🇽 Mexico"],
  ["CO", "🇨🇴 Colombia"],
  ["GH", "🇬🇭 Ghana"],
  ["KE", "🇰🇪 Kenya"],
  ["ZA", "🇿🇦 South Africa"],
  ["GB", "🇬🇧 UK"],
  ["US", "🇺🇸 USA"],
];

/** A phone top-up: Nigeria is one country in the list, and goes to the Nigerian airtime flow. */
export function phoneCountryKeyboard() {
  const kb = new InlineKeyboard().text("🇳🇬 Nigeria", "bl:ng");
  COUNTRIES.forEach(([code, label], i) => {
    kb.text(label, `ab:c:${code}`);
    if (i % 3 === 1) kb.row();
  });
  return kb.row().text("Another country", "ab:c:other").row().text("Cancel", "ab:no");
}

export function abroadCountryKeyboard() {
  const kb = new InlineKeyboard();
  COUNTRIES.forEach(([code, label], i) => {
    kb.text(label, `ab:c:${code}`);
    if (i % 3 === 2) kb.row();
  });
  return kb.text("Another country", "ab:c:other").row().text("Cancel", "ab:no");
}

export function abroadOperatorKeyboard(operators: { id: string; name: string }[]) {
  const kb = new InlineKeyboard();
  operators.slice(0, 12).forEach((o, i) => {
    kb.text(o.name, `ab:o:${o.id}`);
    if (i % 2 === 1) kb.row();
  });
  return kb.row().text("Cancel", "ab:no");
}

export function abroadPlanKeyboard(plans: { code: string; label: string }[]) {
  const kb = new InlineKeyboard();
  plans.forEach((p, i) => {
    kb.text(p.label, `ab:p:${p.code}`);
    if (i % 3 === 2) kb.row();
  });
  return kb.row().text("Cancel", "ab:no");
}

export function billProviderKeyboard(category: BillCategory) {
  const kb = new InlineKeyboard();
  const entries = Object.entries(PROVIDERS).filter(([, p]) => p.category === category);
  entries.forEach(([key, p], i) => {
    kb.text(p.label.replace(/ (Electric|airtime)$/, ""), CB.billProvider(key));
    if (i % 3 === 2) kb.row();
  });
  if (entries.length % 3) kb.row();
  return kb.text("Cancel", CB.billCancel);
}

const PRESETS: Record<string, number[]> = {
  AIRTIME: [100, 200, 500, 1000, 2000, 5000],
  ELECTRICITY: [2000, 5000, 10000, 20000, 30000, 50000],
};

export function billAmountKeyboard(category: BillCategory) {
  const kb = new InlineKeyboard();
  (PRESETS[category] ?? PRESETS.AIRTIME).forEach((n, i) => {
    kb.text(`₦${n.toLocaleString("en-US")}`, CB.billNaira(n));
    if (i % 3 === 2) kb.row();
  });
  return kb.text("Other amount", CB.billNaira("other")).row().text("Cancel", CB.billCancel);
}

export function billCoinKeyboard(dollarFirst = false) {
  const usdt = "Collect USD₮: pesos, reais and naira can pay too";
  const kb = new InlineKeyboard();
  if (dollarFirst) kb.text(usdt, CB.billCoin("USDT")).row().text("Collect USA₮", CB.billCoin("USAT"));
  else kb.text("Collect USA₮", CB.billCoin("USAT")).row().text(usdt, CB.billCoin("USDT"));
  return kb.row().text("Cancel", CB.billCancel);
}

export function billConfirmKeyboard() {
  return new InlineKeyboard().text("Open bill drive", CB.billGo).text("Cancel", CB.billCancel);
}

export const MENU = {
  new: "➕ New drive",
  bill: "⚡ Pay a bill",
  shop: "🛍 Airtime & gift cards",
  abroad: "🌍 Airtime abroad",
  split: "➗ Split evenly",
  pay: "💳 Pay my share",
  tally: "🧾 Who has paid",
  remind: "🔔 Nudge everyone",
  plan: "🗓 Instalments",
  verify: "✅ Verify me",
  monthly: "🔁 Monthly",
} as const;

// Inline menu works everywhere, including groups where privacy mode hides plain text.
export function menuKeyboard() {
  return new InlineKeyboard()
    .text(MENU.new, "m:new")
    .text(MENU.bill, "m:bill")
    .row()
    .text(MENU.shop, "m:shop")
    .row()
    .text(MENU.pay, "m:pay")
    .text(MENU.split, "m:split")
    .row()
    .text(MENU.tally, "m:tally")
    .text(MENU.remind, "m:remind")
    .row()
    .text(MENU.plan, "m:plan")
    .text(MENU.monthly, "m:monthly")
    .row()
    .text(MENU.verify, "m:verify")
    .text("Dismiss", CB.dismiss);
}

// A persistent keyboard is only offered in private chats: in a group, privacy mode means
// Telegram never delivers these taps, since the text does not begin with a slash.
export function replyMenu() {
  return {
    keyboard: [
      [{ text: MENU.new }, { text: MENU.bill }],
      [{ text: MENU.shop }],
      [{ text: MENU.pay }, { text: MENU.split }],
      [{ text: MENU.tally }, { text: MENU.remind }],
      [{ text: MENU.plan }, { text: MENU.monthly }],
      [{ text: MENU.verify }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

/** Which day of the month a repeat opens. 1 to 28 only, so every month has the day. */
export function repeatDayKeyboard(id: number, days: readonly number[]) {
  const kb = new InlineKeyboard();
  days.forEach((d, i) => {
    kb.text(`${d}`, CB.repeatDay(id, d));
    if (i % 4 === 3) kb.row();
  });
  return kb.row().text("Cancel", CB.dismiss);
}

export function repeatManageKeyboard(rid: number, paused: boolean, autoPay = false) {
  const kb = new InlineKeyboard()
    .text(paused ? "▶️ Resume" : "⏸ Pause", paused ? CB.repeatResume(rid) : CB.repeatPause(rid))
    .text("⏹ Stop", CB.repeatStop(rid));
  return autoPay ? kb.row().text("🤖 Pay my share automatically", CB.order(rid)) : kb;
}

/** A member's standing order: pause or resume, stop, and in a private chat the link to its page. */
export function orderKeyboard(oid: number, status: string, link?: string) {
  const kb = new InlineKeyboard();
  if (status === "active") kb.text("⏸ Pause", CB.orderPause(oid));
  if (status === "paused") kb.text("▶️ Resume", CB.orderResume(oid));
  kb.text("⏹ Stop", CB.orderStop(oid));
  if (link) kb.row().url(status === "pending" ? "Finish setting it up" : "Open its page", link);
  return kb;
}
