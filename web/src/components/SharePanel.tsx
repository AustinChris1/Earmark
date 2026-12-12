import { useCallback, useEffect, useId, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Copy, KeyRound, Loader2, Send, Trash2, Webhook } from "lucide-react";
import { toast } from "sonner";
import { createWalletClient, custom, getAddress, type Chain } from "viem";
import {
  addHook,
  getHooks,
  HOOK_EVENTS,
  hookMessage,
  removeHook,
  testHook,
  testHookMessage,
  unhookMessage,
  type Drive,
  type HookCreated,
  type HookEvent,
  type HookSummary,
  publicOrigin,
} from "../lib/api";
import { notify } from "../lib/notify";

const EASE = [0.23, 1, 0.32, 1] as const;

/** Signs a message with the wallet in this browser. The server checks it was the wallet that opened the drive. */
async function sign(chain: Chain, message: string): Promise<string> {
  if (!window.ethereum) throw new Error("Open this page in the wallet that opened the drive.");
  const [raw] = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
  const account = getAddress(raw);
  const client = createWalletClient({ chain, account, transport: custom(window.ethereum) });
  return client.signMessage({ account, message });
}

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (key: string, text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(key),
      () => toast.error("Could not copy. Select the text instead."),
    );
  return { copied, copy };
}

const STATUS: Record<HookSummary["status"], { label: string; color: string }> = {
  ok: { label: "Healthy", color: "var(--accent)" },
  failing: { label: "Failing, retrying", color: "var(--danger)" },
  disabled: { label: "Stopped after repeated failures", color: "var(--danger)" },
};

/**
 * Below a drive: its live badge for any website, and webhooks for whoever opened it. Paying never needs
 * any of this, so webhooks stay folded away until asked for.
 */
export function SharePanel({ drive, chain }: { drive: Drive; chain: Chain }) {
  const origin = publicOrigin();
  const page = `${origin}/d/${drive.code}`;
  const badge = `${origin}/badge/${drive.code}.svg`;
  const snippets = {
    html: `<a href="${page}"><img src="${badge}" width="360" height="76" alt="${drive.label.replace(/"/g, "&quot;")} on Earmark"></a>`,
    markdown: `[![${drive.label.replace(/[[\]]/g, "")} on Earmark](${badge})](${page})`,
  };
  const { copied, copy } = useCopy();

  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [hooks, setHooks] = useState<HookSummary[] | null>(null);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<HookEvent[]>(HOOK_EVENTS.map((e) => e.key));
  const [busy, setBusy] = useState<string | null>(null);
  const [created, setCreated] = useState<HookCreated | null>(null);

  const load = useCallback(() => {
    getHooks(drive.id)
      .then((r) => setHooks(r.hooks))
      .catch(() => setHooks([]));
  }, [drive.id]);
  useEffect(() => {
    if (open && hooks === null) load();
  }, [open, hooks, load]);

  const urlOk = /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(url.trim());

  async function add() {
    const u = url.trim();
    setBusy("add");
    try {
      const signature = await sign(chain, hookMessage(drive.id, u));
      const out = await addHook(drive.id, u, events, signature);
      setCreated(out);
      setUrl("");
      load();
    } catch (e) {
      notify.error(e, "Could not add the webhook.");
    } finally {
      setBusy(null);
    }
  }

  async function act(h: HookSummary, kind: "test" | "remove") {
    setBusy(`${kind}:${h.id}`);
    try {
      if (kind === "test") {
        await testHook(h.id, await sign(chain, testHookMessage(drive.id, h.id)));
        toast.success("Test event sent", { description: `Check ${h.host} for an event of type "test".` });
      } else {
        await removeHook(h.id, await sign(chain, unhookMessage(drive.id, h.id)));
        toast.success("Webhook removed");
        if (created?.id === h.id) setCreated(null);
      }
      load();
    } catch (e) {
      notify.error(e, kind === "test" ? "Could not send a test." : "Could not remove it.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="surface mt-4 rounded-2xl p-5 lg:col-start-1 lg:row-start-4 lg:p-6">
      <p className="text-sm font-semibold">Put it on a website</p>
      <p className="mt-1 text-[13px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
        A live badge that links here. It updates every minute.
      </p>
      <a href={page} className="mt-4 block w-fit max-w-full rounded-[14px]" aria-label={`${drive.label}, on Earmark`}>
        <img src={`/badge/${drive.code}.svg`} alt="" width={360} height={76} className="h-auto max-w-full" loading="lazy" decoding="async" />
      </a>
      <div className="mt-3 flex flex-wrap gap-2">
        {(["html", "markdown"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => void copy(k, snippets[k])}
            className="pressable inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[13px] font-semibold transition-colors hover:bg-[var(--bg-sunken)]"
            style={{ borderColor: "var(--line)" }}
          >
            {copied === k ? <Check className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
            {copied === k ? "Copied" : k === "html" ? "Copy HTML" : "Copy Markdown"}
          </button>
        ))}
      </div>

      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex w-full items-center justify-between gap-4 rounded-lg text-left"
        >
          <span className="flex items-center gap-2.5">
            <Webhook className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden />
            <span>
              <span className="block text-sm font-semibold">Webhooks</span>
              <span className="block text-[13px]" style={{ color: "var(--text-muted)" }}>
                For developers: a signed POST when this drive is paid, fills or closes
              </span>
            </span>
          </span>
          <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ type: "spring", stiffness: 300, damping: 22 }} style={{ color: "var(--text-muted)" }}>
            <ChevronDown className="h-4 w-4" aria-hidden />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              id={panelId}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="overflow-hidden"
            >
              <div className="pt-4">
                {created && (
                  <div className="mb-4 rounded-xl p-4" style={{ background: "var(--accent-soft)" }} role="status">
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      <KeyRound className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden />
                      Copy this secret now. It is not shown again.
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <code className="min-w-0 flex-1 truncate rounded-lg px-3 py-2 font-mono text-[12.5px]" style={{ background: "var(--bg-raised)" }}>
                        {created.secret}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copy("secret", created.secret)}
                        className="pressable inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold"
                        style={{ background: "var(--text)", color: "var(--bg)" }}
                      >
                        {copied === "secret" ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
                        {copied === "secret" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="mt-2 text-[12.5px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                      Each request carries <span className="font-mono">Earmark-Signature</span>. Check it with this secret;{" "}
                      <a href="/agents#webhooks" className="underline underline-offset-4">
                        here is how
                      </a>
                      .
                    </p>
                  </div>
                )}

                {hooks === null ? (
                  <p className="flex items-center gap-2 text-[13px]" style={{ color: "var(--text-muted)" }}>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Looking for webhooks on this drive
                  </p>
                ) : hooks.length > 0 ? (
                  <ul className="mb-4 grid gap-2">
                    {hooks.map((h) => (
                      <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-3" style={{ borderColor: "var(--line)" }}>
                        <span className="min-w-0">
                          <span className="block truncate font-mono text-[13px] font-semibold">{h.host}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[12px]" style={{ color: STATUS[h.status].color }}>
                            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: STATUS[h.status].color }} aria-hidden />
                            {STATUS[h.status].label}
                            <span style={{ color: "var(--text-muted)" }}>· {h.events.length === 3 ? "every event" : h.events.map((e) => e.replace("drive.", "")).join(", ")}</span>
                          </span>
                        </span>
                        <span className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={() => void act(h, "test")}
                            className="pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: "var(--line)" }}
                          >
                            {busy === `test:${h.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}
                            Test
                          </button>
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={() => void act(h, "remove")}
                            className="pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-50"
                            style={{ borderColor: "var(--line)", color: "var(--danger)" }}
                            aria-label={`Remove the webhook to ${h.host}`}
                          >
                            {busy === `remove:${h.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Trash2 className="h-3.5 w-3.5" aria-hidden />}
                            Remove
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}

                <label className="block text-[13px] font-semibold" htmlFor={`${panelId}-url`}>
                  Your URL
                </label>
                <input
                  id={`${panelId}-url`}
                  type="url"
                  inputMode="url"
                  placeholder="https://your.app/earmark"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border px-3.5 py-2.5 font-mono text-[13px] outline-none focus:border-[var(--accent)]"
                  style={{ borderColor: "var(--line)", background: "var(--bg)" }}
                />
                <fieldset className="mt-3">
                  <legend className="text-[13px] font-semibold">Send me</legend>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {HOOK_EVENTS.map((e) => {
                      const on = events.includes(e.key);
                      return (
                        <label
                          key={e.key}
                          className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-[13px] transition-colors"
                          style={{ borderColor: on ? "var(--accent)" : "var(--line)", background: on ? "var(--accent-soft)" : "transparent" }}
                        >
                          <input
                            type="checkbox"
                            className="accent-[var(--accent)]"
                            checked={on}
                            onChange={() => setEvents((list) => (on ? list.filter((x) => x !== e.key) : [...list, e.key]))}
                          />
                          {e.label}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                <button
                  type="button"
                  disabled={!urlOk || !events.length || !!busy}
                  onClick={() => void add()}
                  className="pressable mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
                >
                  {busy === "add" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Webhook className="h-4 w-4" aria-hidden />}
                  Sign and add
                </button>
                <p className="mt-2 text-[12.5px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Only the wallet that opened this drive can add one: your wallet signs a message, nothing is sent on chain and nothing is paid.
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
