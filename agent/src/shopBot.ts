import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Address } from "viem";
import { account } from "./chain.js";
import { liveChains, tokenOn, type ChainDef, type ChainKey } from "./chains.js";
import type { TokenInfo } from "./config.js";
import { getDrive, type PurchaseRow } from "./db.js";
import { escape, fmt } from "./format.js";
import { unusedLine } from "./bills.js";
import {
  callingCode,
  countryCode,
  countryName,
  faceValue,
  flag,
  maskPhone,
  normalPhone,
  onPurchaseSettled,
  purchaseCode,
  quoteShop,
  recordPurchase,
  shopCatalogue,
  shopUnavailable,
  type CatalogueItem,
  type ShopKind,
  type ShopOutcome,
} from "./shop.js";
import { payRoute } from "./topups.js";

/**
 * "🛍 Airtime & gift cards" in Telegram: every step is a button, and the few typed answers (a phone
 * number, a country that is not on the buttons, a free amount, a search) are asked for plainly.
 */

const HTML = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };
const PAGE = 8;

export const SHOP_LABEL = "🛍 Airtime & gift cards";

type Draft = {
  step: "kind" | "country" | "product" | "search" | "phone" | "value" | "chain" | "confirm";
  kind?: ShopKind;
  country?: string;
  /** What the product buttons point at, by position, so callback data stays short. */
  list?: string[];
  page?: number;
  search?: string;
  item?: CatalogueItem;
  phone?: string;
  value?: number;
  chain?: ChainKey;
};

const drafts = new Map<string, Draft>();

const COUNTRIES: Record<ShopKind, string[]> = {
  topup: ["NG", "GH", "KE", "ZA", "US", "GB", "IN", "PH"],
  gift: ["NG", "US", "GB", "CA", "DE", "ZA", "GH", "KE"],
};

export type ShopDeps = {
  keyOf(ctx: Context): string;
  requireHuman(ctx: Context): Promise<boolean>;
  ask(ctx: Context, text: string): Promise<unknown>;
  openDrive(ctx: Context, args: { token: TokenInfo; destination: Address; target: bigint; label: string; chain?: ChainDef }): Promise<number | undefined>;
};

let deps: ShopDeps;

function kindKeyboard() {
  return new InlineKeyboard()
    .text("📱 Airtime or data", "sp:k:topup")
    .text("🎁 Gift card", "sp:k:gift")
    .row()
    .text("Cancel", "sp:no");
}

function countryKeyboard(kind: ShopKind) {
  const kb = new InlineKeyboard();
  COUNTRIES[kind].forEach((c, i) => {
    kb.text(`${flag(c)} ${countryName(c).replace("United States", "USA").replace("United Kingdom", "UK")}`, `sp:c:${c}`);
    if (i % 2 === 1) kb.row();
  });
  return kb.text("🌍 Another country", "sp:c:other").row().text("Cancel", "sp:no");
}

function itemsFor(d: Draft, all: CatalogueItem[]) {
  const mine = all.filter((i) => i.kind === d.kind);
  if (!d.search) return mine;
  const q = d.search.toLowerCase();
  return mine.filter((i) => i.name.toLowerCase().includes(q) || i.categories.some((c) => c.includes(q)));
}

function productKeyboard(d: Draft, items: CatalogueItem[]) {
  const page = d.page ?? 0;
  const shown = items.slice(page * PAGE, page * PAGE + PAGE);
  d.list = shown.map((i) => i.id);
  const kb = new InlineKeyboard();
  shown.forEach((i, n) => {
    kb.text(i.brand.slice(0, 28), `sp:p:${n}`);
    if (n % 2 === 1) kb.row();
  });
  if (shown.length % 2) kb.row();
  if (page > 0) kb.text("◂ Back", "sp:pg:-1");
  if ((page + 1) * PAGE < items.length) kb.text("More ▸", "sp:pg:1");
  if (d.kind === "gift") kb.text("🔎 Search", "sp:s");
  return kb.row().text("Cancel", "sp:no");
}

function valueKeyboard(item: CatalogueItem) {
  const kb = new InlineKeyboard();
  const picks = item.packages.slice(0, 9);
  picks.forEach((k, i) => {
    kb.text(Number.isFinite(Number(k.label)) ? faceValue(k.value, item.currency) : k.label.slice(0, 24), `sp:v:${i}`);
    if (i % 3 === 2) kb.row();
  });
  if (picks.length % 3) kb.row();
  if (item.range) kb.text("Another amount", "sp:v:other").row();
  return kb.text("Cancel", "sp:no");
}

function chainKeyboard() {
  const kb = new InlineKeyboard();
  for (const c of liveChains()) {
    if (!tokenOn(c, "USDC")) continue;
    const how = payRoute(c.key).bridge ? "bridged to Base in a second" : "paid directly";
    kb.text(`${c.name} · USDC · ${how}`, `sp:n:${c.key}`).row();
  }
  return kb.text("Cancel", "sp:no");
}

export async function startShop(ctx: Context) {
  if (!ctx.from) return;
  if (!(await deps.requireHuman(ctx))) return;
  const off = await shopUnavailable("base").catch((e: Error) => e.message);
  if (off && /switched off|not set up/.test(off)) return ctx.reply(`Buying through Bitrefill is not available right now. ${escape(off)}`, HTML);
  drafts.set(deps.keyOf(ctx), { step: "kind" });
  return ctx.reply(
    [
      `<b>Buy something together.</b>`,
      `Airtime and data in 150+ countries, or a gift card for a shop. Everyone chips in USDC on the chain you pick; when the drive is full, Earmark buys it through Bitrefill.`,
      ``,
      `What are you buying?`,
    ].join("\n"),
    { ...HTML, reply_markup: kindKeyboard() },
  );
}

async function showProducts(ctx: Context, d: Draft, edit: boolean) {
  const all = await shopCatalogue(d.country!).catch(() => [] as CatalogueItem[]);
  const items = itemsFor(d, all);
  const where = `${flag(d.country!)} ${escape(countryName(d.country!))}`;
  if (!items.length) {
    const none = d.search
      ? `Nothing matches “${escape(d.search)}” in ${where}. Try another word.`
      : `Bitrefill sells no ${d.kind === "topup" ? "airtime" : "gift cards"} in ${where} right now.`;
    if (d.search) {
      d.search = undefined;
      d.step = "search";
      return deps.ask(ctx, none);
    }
    drafts.delete(deps.keyOf(ctx));
    return ctx.reply(none, HTML);
  }
  d.step = "product";
  const text = d.kind === "topup" ? `Which network in ${where}?` : `Which gift card in ${where}?${d.search ? ` Matching “${escape(d.search)}”.` : ""}`;
  const opts = { ...HTML, reply_markup: productKeyboard(d, items) };
  if (edit) return ctx.editMessageText(text, opts).catch(() => ctx.reply(text, opts));
  return ctx.reply(text, opts);
}

async function askValue(ctx: Context, d: Draft) {
  const item = d.item!;
  d.step = "value";
  if (item.packages.length) {
    return ctx.reply(`How much ${escape(item.brand)}?`, { ...HTML, reply_markup: valueKeyboard(item) });
  }
  const r = item.range!;
  return deps.ask(ctx, `How much ${escape(item.brand)}? Send an amount between ${faceValue(r.min, item.currency)} and ${faceValue(r.max, item.currency)}.`);
}

async function askChain(ctx: Context, d: Draft) {
  d.step = "chain";
  return ctx.reply("Which chain should the drive collect USDC on? Pick the one the group already holds.", { reply_markup: chainKeyboard() });
}

async function showConfirm(ctx: Context, d: Draft) {
  const working = await ctx.reply("Getting Bitrefill's price…");
  try {
    const q = await quoteShop({ product: d.item!.id, value: d.value!, phone: d.phone, chain: d.chain });
    await ctx.api.deleteMessage(working.chat.id, working.message_id).catch(() => {});
    const why = await shopUnavailable(q.chain.key);
    if (why) {
      drafts.delete(deps.keyOf(ctx));
      return ctx.reply(escape(why), HTML);
    }
    d.step = "confirm";
    const lines = [
      `<b>Ready to open</b>`,
      ``,
      q.kind === "topup" ? `📱 ${escape(q.what)} top-up for <code>${maskPhone(q.phone!)}</code>` : `🎁 ${escape(q.what)} gift card`,
      `The drive collects <b>${fmt(q.target, q.coin)}</b> on ${escape(q.chain.name)}: Bitrefill's price now, about $${q.usd.toFixed(2)}, plus a little in case the rate moves${q.route.bridge ? " and for the one-second bridge to Base" : ""}. Anything unused goes back to whoever paid.`,
    ];
    if (q.kind === "gift") lines.push(`When it is bought, only you can see the code.`);
    lines.push(``, `Opening the drive cannot be undone.`);
    return ctx.reply(lines.join("\n"), { ...HTML, reply_markup: new InlineKeyboard().text("Open drive", "sp:go").text("Cancel", "sp:no") });
  } catch (e) {
    drafts.delete(deps.keyOf(ctx));
    return ctx.api.editMessageText(working.chat.id, working.message_id, `Could not price that: ${(e as Error).message}`).catch(() => {});
  }
}

async function open(ctx: Context, d: Draft) {
  drafts.delete(deps.keyOf(ctx));
  let q: Awaited<ReturnType<typeof quoteShop>>;
  try {
    q = await quoteShop({ product: d.item!.id, value: d.value!, phone: d.phone, chain: d.chain });
  } catch (e) {
    return ctx.reply(`Could not price that: ${escape((e as Error).message)}`, HTML);
  }
  const id = await deps.openDrive(ctx, { token: q.coin, destination: account.address as Address, target: q.target, label: q.label, chain: q.chain });
  if (!id) return;
  await recordPurchase(id, q);
  const lines = [
    `🛍 This drive <b>buys ${escape(q.kind === "topup" ? `${q.what} of airtime` : `a ${q.what} gift card`)}</b>. When it reaches <b>${fmt(q.target, q.coin)}</b>, Earmark buys it through Bitrefill${q.route.bridge ? ", after a one-second bridge to Base" : ` on ${escape(q.chain.name)}`}.`,
    ``,
    q.kind === "topup" ? `It lands on <code>${maskPhone(q.phone!)}</code> and Earmark says so here.` : `Earmark posts here when it is bought, and only you can see the code.`,
    `The money waits in Earmark's wallet until then. Whatever is not used goes back to the people who paid, and if it cannot be bought, everyone gets their share back.`,
  ];
  await ctx.reply(lines.join("\n"), HTML);
}

/** Typed answers to the shop flow. True when the message was one. */
export async function shopReply(ctx: Context, text: string): Promise<boolean> {
  const key = deps.keyOf(ctx);
  const d = drafts.get(key);
  if (!d || !["country", "search", "phone", "value"].includes(d.step)) return false;
  if (d.step === "country") {
    const code = countryCode(text);
    if (!code) {
      await deps.ask(ctx, "I could not find that country. Send its name, like <code>Ghana</code>, or its code, like <code>GH</code>.");
      return true;
    }
    d.country = code;
    d.page = 0;
    await showProducts(ctx, d, false);
    return true;
  }
  if (d.step === "search") {
    d.search = text.trim().slice(0, 40);
    d.page = 0;
    await showProducts(ctx, d, false);
    return true;
  }
  if (d.step === "phone") {
    const n = normalPhone(d.country!, text);
    if (!n) {
      await deps.ask(ctx, `That does not look like a phone number in ${escape(countryName(d.country!))}. Send it with the country code, like <code>+${callingCode(d.country!) ?? "…"} …</code>.`);
      return true;
    }
    d.phone = n;
    await askValue(ctx, d);
    return true;
  }
  const item = d.item!;
  const n = Number(text.replace(/[^\d.]/g, ""));
  const r = item.range;
  if (!r || !Number.isFinite(n) || n < r.min || n > r.max) {
    await deps.ask(ctx, r ? `Send an amount between ${faceValue(r.min, item.currency)} and ${faceValue(r.max, item.currency)}.` : "Pick one of the amounts above.");
    return true;
  }
  d.value = n;
  await askChain(ctx, d);
  return true;
}

async function onCallback(ctx: Context, data: string) {
  if (!ctx.from) return;
  const key = deps.keyOf(ctx);
  const [, act, arg] = data.split(":");

  if (act === "code") {
    try {
      const code = await purchaseCode(Number(arg), { tg: String(ctx.from.id) });
      // A callback alert is shown only to whoever tapped, so the code never appears in the group.
      await ctx.answerCallbackQuery({ text: code.length > 190 ? `${code.slice(0, 180)}… (full code sent to you privately)` : code, show_alert: true });
      if (code.length > 190) await ctx.api.sendMessage(ctx.from.id, `🔑 Your code for drive ${arg}:\n<code>${escape(code)}</code>`, HTML).catch(() => {});
    } catch (e) {
      await ctx.answerCallbackQuery({ text: (e as Error).message.slice(0, 190), show_alert: true });
    }
    return;
  }
  if (act === "start") {
    await ctx.answerCallbackQuery();
    await ctx.deleteMessage().catch(() => {});
    return startShop(ctx);
  }
  if (act === "no") {
    drafts.delete(key);
    await ctx.answerCallbackQuery({ text: "Cancelled" });
    return ctx.deleteMessage().catch(() => {});
  }
  const d = drafts.get(key);
  if (!d) return ctx.answerCallbackQuery({ text: `Tap ${SHOP_LABEL} in the menu to start your own.`, show_alert: true });
  await ctx.answerCallbackQuery();

  if (act === "k" && d.step === "kind" && (arg === "topup" || arg === "gift")) {
    d.kind = arg;
    d.step = "country";
    return ctx.editMessageText(arg === "topup" ? "Which country is the phone in?" : "Which country is the gift card for?", { reply_markup: countryKeyboard(arg) }).catch(() => {});
  }
  if (act === "c" && d.step === "country") {
    if (arg === "other") {
      await ctx.deleteMessage().catch(() => {});
      return deps.ask(ctx, "Which country? Send its name, like <code>Ghana</code>, or its code, like <code>GH</code>.");
    }
    d.country = arg;
    d.page = 0;
    return showProducts(ctx, d, true);
  }
  if (act === "pg" && d.step === "product") {
    d.page = Math.max(0, (d.page ?? 0) + Number(arg));
    return showProducts(ctx, d, true);
  }
  if (act === "s" && d.step === "product") {
    d.step = "search";
    return deps.ask(ctx, "Search for a shop or a kind of card, like <code>Bolt</code>, <code>food</code> or <code>Uber</code>.");
  }
  if (act === "p" && d.step === "product") {
    const id = d.list?.[Number(arg)];
    const item = id && (await shopCatalogue(d.country!)).find((i) => i.id === id);
    if (!item) return ctx.reply("That one is gone. Pick again.");
    d.item = item;
    await ctx.deleteMessage().catch(() => {});
    if (item.kind === "topup") {
      d.step = "phone";
      return deps.ask(ctx, `<b>${escape(item.name)}</b>\nSend the phone number to top up.`);
    }
    return askValue(ctx, d);
  }
  if (act === "v" && d.step === "value") {
    if (arg === "other") {
      const r = d.item!.range!;
      return deps.ask(ctx, `Send an amount between ${faceValue(r.min, d.item!.currency)} and ${faceValue(r.max, d.item!.currency)}.`);
    }
    const k = d.item!.packages[Number(arg)];
    if (!k) return;
    d.value = k.value;
    await ctx.deleteMessage().catch(() => {});
    return askChain(ctx, d);
  }
  if (act === "n" && d.step === "chain") {
    d.chain = arg as ChainKey;
    await ctx.deleteMessage().catch(() => {});
    return showConfirm(ctx, d);
  }
  if (act === "go" && d.step === "confirm") {
    await ctx.deleteMessage().catch(() => {});
    return open(ctx, d);
  }
}

/** Tells the drive's chat how the purchase went. The code itself never goes to the group. */
async function announce(bot: Bot, driveId: number, row: PurchaseRow, outcome: ShopOutcome) {
  const d = await getDrive(driveId);
  if (!d || d.chat_id.startsWith("agent:")) return;
  const usdc = { symbol: "USDC", decimals: 6 } as TokenInfo;
  const what = `${escape(row.product_name.replace(new RegExp(`\\s*${countryName(row.country)}$`, "i"), ""))} ${faceValue(row.value, row.currency)}`;
  if (outcome.status === "delivered") {
    if (row.kind === "topup") {
      const text = `📱 <b>Bought.</b> ${what} landed on <code>${row.phone ? maskPhone(row.phone) : ""}</code> through Bitrefill.${unusedLine(outcome.refunds, usdc)}`;
      await bot.api.sendMessage(d.chat_id, text, HTML);
      return;
    }
    const who = d.collector_name ? escape(d.collector_name) : "whoever opened the drive";
    const text = `🎁 <b>Bought.</b> The ${what} gift card is ready. Only ${who} can see the code: tap below.${unusedLine(outcome.refunds, usdc)}`;
    await bot.api.sendMessage(d.chat_id, text, { ...HTML, reply_markup: new InlineKeyboard().text("🔑 Show my code", `sp:code:${driveId}`) });
    return;
  }
  await bot.api.sendMessage(d.chat_id, `↩️ <b>Not bought.</b> ${what}: ${escape(outcome.reason)}\nEveryone's share went back to the wallet it came from.`, HTML);
}

export function registerShop(b: Bot, d: ShopDeps) {
  deps = d;
  b.command("shop", (ctx) => startShop(ctx));
  b.callbackQuery(/^sp:/, (ctx) => onCallback(ctx, ctx.callbackQuery.data));
  onPurchaseSettled((id, row, outcome) => announce(b, id, row, outcome));
}
