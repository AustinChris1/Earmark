import { formatUnits } from "viem";
import { type TokenInfo } from "./config.js";
import { addressUrl, chainOfDrive, tokenOfDrive } from "./chains.js";
import type { DriveRow, InstalmentRow, PaymentRow, ShareRow } from "./db.js";

export function fmt(amount: bigint | string, token: TokenInfo): string {
  const n = Number(formatUnits(BigInt(amount), token.decimals));
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${token.symbol}`;
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

/** The exact amount, without the two-decimal rounding `fmt` uses on ordinary totals. */
export function exactAmount(amount: bigint | string, token: TokenInfo): string {
  return `${formatUnits(BigInt(amount), token.decimals)} ${token.symbol}`;
}

export function memoName(memo: string, payer: string): string {
  const m = /^tg:(\d+):(.*)$/.exec(memo);
  if (m && m[2]) return m[2];
  const direct = /^direct:(0x[0-9a-fA-F]{40})$/i.exec(memo);
  if (direct) return shortAddr(direct[1]);
  if (memo) return memo;
  return shortAddr(payer);
}

export function memoTgId(memo: string): string | null {
  const m = /^tg:(\d+):/.exec(memo);
  return m ? m[1] : null;
}

export function sumPaid(payments: PaymentRow[]): bigint {
  return payments.reduce((acc, p) => acc + BigInt(p.amount), 0n);
}

// Ten cells, so the bar reads the same on a narrow phone as on a desktop.
export function progressBar(raised: bigint, target: bigint): string {
  if (target <= 0n) return "";
  const filled = Math.max(0, Math.min(10, Number((raised * 10n) / target)));
  const pct = Math.min(100, Number((raised * 100n) / target));
  return `${"▰".repeat(filled)}${"▱".repeat(10 - filled)}  ${pct}%`;
}

export function driveCard(d: DriveRow, payments: PaymentRow[], _publicUrl: string, holdsPool = false): string {
  const token = tokenOfDrive(d.id, d.token)!;
  const home = chainOfDrive(d.id);
  const raised = sumPaid(payments);
  const target = BigInt(d.target);
  const show = (n: bigint) => (holdsPool ? exactAmount(n, token) : fmt(n, token));
  const lines = [`📌 <b>${escape(d.label)}</b>`, ""];
  if (target > 0n) {
    lines.push(`<code>${progressBar(raised, target)}</code>`);
    lines.push(`<b>${show(raised)}</b> of ${show(target)}`);
  } else {
    lines.push(`Raised so far: <b>${show(raised)}</b>`);
  }
  // The full address, in <code> so Telegram copies it on tap, plus the explorer so it can be checked.
  // A bill drive's pool really does sit at this address. A wallet drive still pays the person directly.
  if (holdsPool) {
    const left = target > raised ? target - raised : 0n;
    lines.push(
      "",
      "The pool waits in Earmark's wallet until the bill is paid:",
      `<code>${d.destination}</code>`,
      `<a href="${addressUrl(home, d.destination)}">Check it on ${home?.explorerName ?? "Celoscan"}</a>`,
    );
    if (!d.closed && target === 0n) {
      lines.push("Send this coin here, or pay with the button. A transfer counts when only one open drive can take it.");
    } else if (!d.closed && left > 0n) {
      lines.push(
        `Send <b>${exactAmount(left, token)}</b> here, or pay with the button. A transfer counts when only one open drive can take it.`,
      );
    }
  } else {
    lines.push(
      "",
      `🔒 Pays only to this address, locked when the drive opened:`,
      `<code>${d.destination}</code>`,
      `<a href="${addressUrl(home, d.destination)}">Check it on ${home?.explorerName ?? "Celoscan"}</a>`,
    );
  }
  if (d.deadline) lines.push(`Closes ${new Date(d.deadline * 1000).toUTCString()}`);
  if (d.closed) lines.push("Status: closed");
  return lines.join("\n");
}

export function tallyText(d: DriveRow, payments: PaymentRow[], shares: ShareRow[]): string {
  const token = tokenOfDrive(d.id, d.token)!;
  const raised = sumPaid(payments);
  const target = BigInt(d.target);
  const byPayer = new Map<string, bigint>();
  for (const p of payments) {
    const key = memoName(p.memo, p.payer);
    byPayer.set(key, (byPayer.get(key) ?? 0n) + BigInt(p.amount));
  }
  const paidTg = new Set(payments.map((p) => memoTgId(p.memo)).filter(Boolean));
  const lines = [`🧾 <b>${escape(d.label)}</b>`];
  for (const [name, amt] of byPayer) lines.push(`✅ ${escape(name)}: ${fmt(amt, token)}`);
  const outstanding = shares.filter((s) => !paidTg.has(s.tg_id));
  for (const s of outstanding) lines.push(`⏳ ${escape(s.name)}: ${fmt(s.amount, token)} outstanding`);
  lines.push(
    target > 0n
      ? `Total: <b>${fmt(raised, token)}</b> / ${fmt(target, token)} (${fmt(target - raised, token)} to go)`
      : `Total: <b>${fmt(raised, token)}</b>`,
  );
  return lines.join("\n");
}

export function escape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// A numeric id becomes a real mention (Telegram notifies them); an @username already links on its own.
export function mention(tgId: string, name: string): string {
  return /^\d+$/.test(tgId) ? `<a href="tg://user?id=${tgId}">${escape(name)}</a>` : escape(name);
}

export function dueLabel(ts: number): string {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const days = Math.round((ts * 1000 - startOfToday) / 86_400_000);
  if (days <= 0) return "due now";
  if (days === 1) return "due tomorrow";
  return `due ${new Date(ts * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
}

export function planText(d: DriveRow, inst: InstalmentRow[]): string {
  const token = tokenOfDrive(d.id, d.token)!;
  const byMember = new Map<string, InstalmentRow[]>();
  for (const r of inst) {
    const list = byMember.get(r.tg_id) ?? [];
    list.push(r);
    byMember.set(r.tg_id, list);
  }
  const lines = [`🗓 <b>${escape(d.label)}</b> instalment plan`];
  for (const [, rows] of byMember) {
    const paid = rows.filter((r) => r.paid_at !== null).length;
    const next = rows.find((r) => r.paid_at === null);
    const tail = next ? `next ${fmt(next.amount, token)} ${dueLabel(next.due_at)}` : "complete";
    lines.push(`${paid === rows.length ? "✅" : "•"} ${escape(rows[0].name)}: ${paid}/${rows.length} paid, ${tail}`);
  }
  return lines.join("\n");
}
