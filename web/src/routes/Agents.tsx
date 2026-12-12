import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowUpRight, Check, Copy, Lock, RotateCw, ShieldCheck, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Shell } from "../components/Shell";
import { getStats, publicOrigin, type Stats } from "../lib/api";
import { driveCode } from "../lib/driveCode";

const EASE = [0.22, 1, 0.36, 1] as const;
const REPO_MCP = "https://github.com/AustinChris1/Earmark/tree/main/mcp";
const SELF_REGISTER = "https://app.ai.self.xyz";

/** The request and reply on the hero are illustrative values in the exact shape the API uses. */
const REQUEST = `POST /api/agent/drives
x-self-agent-signature: 0x…
x-self-agent-timestamp: 1765540800000

{
  "chain": "base",
  "coin": "USDC",
  "destination": "0x5a1c…9e04",
  "amount": "120",
  "label": "Team dinner, 14 Feb"
}`;

const REPLY = `200 OK
{
  "code": "7Kq2Xa",
  "chain": "base",
  "page": "https://earmark.chat/d/7Kq2Xa",
  "destination": "0x5a1c…9e04",
  "target": "120000000",
  "tx": "0x…"
}`;

const INSTALL: { id: string; label: string; code: string; note: string }[] = [
  {
    id: "claude-code",
    label: "Claude Code",
    code: `claude mcp add earmark -- npx -y earmark-chat-mcp

# with keys, to open or pay
claude mcp add earmark \\
  -e SELF_AGENT_KEY=0x… -e X402_PAYER_KEY=0x… \\
  -- npx -y earmark-chat-mcp`,
    note: "Reading and quoting work straight away. Add the keys below to open or pay. Needs Node 20 or later.",
  },
  {
    id: "json",
    label: "Claude Desktop, Cursor",
    code: `{
  "mcpServers": {
    "earmark": {
      "command": "npx",
      "args": ["-y", "earmark-chat-mcp"],
      "env": {
        "SELF_AGENT_KEY": "0x…",
        "X402_PAYER_KEY": "0x…"
      }
    }
  }
}`,
    note: "Leave out a key you do not need: without X402_PAYER_KEY it cannot spend anything.",
  },
  {
    id: "http",
    label: "Plain HTTP",
    code: `# read any drive, no account
curl https://earmark.chat/api/drive/7Kq2Xa

# pay a share: the first call answers 402 with the price
curl -i "https://earmark.chat/x402/drive/7Kq2Xa?amt=2.50&name=my-agent"

# everything else
curl https://earmark.chat/api/openapi.json`,
    note: "Opening needs a request signed with a Self Agent ID, body included: the SDK's signRequest does it.",
  },
];

const TOOLS: { name: string; does: string; needs: string | null }[] = [
  { name: "get_drive", does: "Coin, locked destination, target, raised, every payment, and any bill or monthly repeat behind it.", needs: null },
  { name: "bill_options", does: "Nigerian electricity and airtime, and phone top-ups in 140+ countries.", needs: null },
  { name: "quote_bill", does: "AbaPay's live price for a bill and the target a drive would need. Nothing is paid.", needs: null },
  { name: "open_drive", does: "A drive locked to one wallet, on Celo, Base, Arbitrum, Polygon or Optimism. Earmark pays the gas.", needs: "SELF_AGENT_KEY" },
  { name: "open_bill_drive", does: "A drive for a bill. When it fills, Earmark pays the provider and refunds what is unused.", needs: "SELF_AGENT_KEY" },
  { name: "shop_catalogue", does: "What a country sells through Bitrefill: airtime, data bundles and gift cards, with their amounts.", needs: null },
  { name: "quote_purchase", does: "What a drive on the chosen chain would collect in USDC to buy one, and whether buying is open now.", needs: null },
  { name: "open_shop_drive", does: "A drive on any of the five chains that buys a top-up or a gift card through Bitrefill when it fills.", needs: "SELF_AGENT_KEY" },
  { name: "get_gift_code", does: "The code of a gift card a drive you opened bought. Only the opening agent gets it.", needs: "SELF_AGENT_KEY" },
  { name: "pay_drive", does: "Pays a Celo drive over x402. Real money, from the payer wallet, no gas needed.", needs: "X402_PAYER_KEY" },
  { name: "add_webhook", does: "A signed POST to your URL when a drive is paid, fills or closes. One drive, or every drive the agent opens.", needs: "SELF_AGENT_KEY" },
  { name: "list_webhooks", does: "Each webhook, whether it is healthy, and its last ten deliveries with your server's answer.", needs: "SELF_AGENT_KEY" },
  { name: "test_webhook", does: "Sends a signed test event now, so the receiver can be checked before any money moves.", needs: "SELF_AGENT_KEY" },
  { name: "remove_webhook", does: "Stops a webhook.", needs: "SELF_AGENT_KEY" },
];

/** The body of a real delivery, field for field; the values are examples. */
const EVENT = `{
  "id": "ev_Q2xk9TfA",
  "type": "drive.payment",
  "created": "2026-12-12T10:04:11.000Z",
  "drive": {
    "id": 16, "code": "4UJgqE", "chain": "celo",
    "label": "Mum's rent", "coin": "wARS", "decimals": 18,
    "token": "0x…", "destination": "0xc4f8…4787",
    "target": "2000000000000000000000",
    "raised": "1800000000000000000000",
    "closed": false,
    "page": "https://earmark.chat/d/4UJgqE"
  },
  "payment": {
    "tx": "0x…", "payer": "0x…", "name": "Ada",
    "amount": "200000000000000000000"
  }
}`;

const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

// Read the body raw: express.raw({ type: "application/json" })
export function fromEarmark(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  return v1?.length === want.length && timingSafeEqual(Buffer.from(v1), Buffer.from(want));
}`;

const ADD_HOOK = `POST /api/agent/hooks          (signed, like opening a drive)
{ "url": "https://your.app/earmark",
  "events": ["drive.payment", "drive.filled"] }

201 Created
{ "id": "hk_…", "drive": "all", "status": "ok",
  "secret": "whsec_…" }   ← shown once`;

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setDone(true), () => toast.error("Could not copy. Select the text instead."));
      }}
      className="pressable inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
      style={{ background: "rgb(255 255 255 / 0.08)", color: "#f7f7f2" }}
      aria-label="Copy"
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? "Copied" : "Copy"}
    </button>
  );
}

/** Code always sits on the dark surface, in both themes, so it reads as code and not as page. */
function Code({ children, className = "" }: { children: string; className?: string }) {
  return (
    <pre className={`overflow-x-auto font-mono text-[13px] leading-relaxed ${className}`} style={{ color: "#e9e9df" }}>
      <code>{children}</code>
    </pre>
  );
}

/** The one authored moment: the request goes out, the reply comes back with the destination sealed. */
function Exchange() {
  const still = useReducedMotion();
  return (
    <div className="relative min-w-0">
      <motion.div
        className="rounded-2xl p-5 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.6)]"
        style={{ background: "#141410" }}
        initial={still ? false : { opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: EASE }}
      >
        <p className="mb-3 flex items-center gap-2 text-xs" style={{ color: "#9d9d90" }}>
          <Terminal className="h-3.5 w-3.5" aria-hidden /> Your agent
        </p>
        <Code>{REQUEST}</Code>
      </motion.div>
      <div className="relative mt-3 ml-6 md:ml-12">
      <motion.div
        className="rounded-2xl p-5 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.6)]"
        style={{ background: "#0a0a08", border: "1px solid #2a2a22" }}
        initial={still ? false : { opacity: 0, y: 24, clipPath: "inset(0 0 100% 0 round 1rem)" }}
        animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0 round 1rem)" }}
        transition={{ duration: 0.8, delay: 0.55, ease: EASE }}
      >
        <p className="mb-3 flex items-center gap-2 text-xs" style={{ color: "#9d9d90" }}>
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: "#56df7c" }} aria-hidden /> Earmark, after the drive is on chain
        </p>
        <Code>{REPLY}</Code>
      </motion.div>
        {/* Outside the clipped card, so the reveal can't cut the stamp off. */}
        <motion.span
          className="absolute -top-4 right-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
          style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
          initial={still ? false : { scale: 1.6, opacity: 0, rotate: -10 }}
          animate={{ scale: 1, opacity: 1, rotate: -3 }}
          transition={{ duration: 0.35, delay: 1.35, ease: [0.5, 0, 0.75, 0] }}
        >
          <Lock className="h-3.5 w-3.5" aria-hidden /> destination locked
        </motion.span>
      </div>
      <p className="mt-3 ml-6 text-xs md:ml-12" style={{ color: "var(--text-muted)" }}>
        Example values, in the shape the API returns.
      </p>
    </div>
  );
}

function Install() {
  const [tab, setTab] = useState(INSTALL[0].id);
  const active = INSTALL.find((i) => i.id === tab)!;
  return (
    <section id="install" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-24">
      <div className="grid gap-10 md:grid-cols-[0.8fr_1.2fr]">
        <div className="min-w-0">
          <h2 className="font-display text-4xl leading-[1.05] tracking-[-0.02em] text-balance md:text-5xl">Plug it in.</h2>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            An MCP server for Claude, Cursor or any MCP client, or the same routes over plain HTTP. Reading needs nothing at all.
          </p>
          <dl className="mt-8 grid gap-4 text-sm">
            <div>
              <dt className="font-mono text-[13px] font-semibold">SELF_AGENT_KEY</dt>
              <dd className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                To open drives. The key of an agent registered with{" "}
                <a href={SELF_REGISTER} className="underline underline-offset-4" target="_blank" rel="noreferrer">
                  Self Agent ID
                </a>
                , checked on Celo before anything opens.
              </dd>
            </div>
            <div>
              <dt className="font-mono text-[13px] font-semibold">X402_PAYER_KEY</dt>
              <dd className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                To pay drives. A Celo wallet holding the drive's coin. It needs no CELO for gas.
              </dd>
            </div>
          </dl>
        </div>
        <div className="min-w-0 overflow-hidden rounded-2xl" style={{ background: "#141410" }}>
          <div role="tablist" aria-label="Where to install" className="flex flex-wrap gap-1 border-b p-2" style={{ borderColor: "#2a2a22" }}>
            {INSTALL.map((i) => (
              <button
                key={i.id}
                role="tab"
                type="button"
                aria-selected={tab === i.id}
                onClick={() => setTab(i.id)}
                className="pressable rounded-lg px-3 py-1.5 text-sm font-semibold"
                style={tab === i.id ? { background: "var(--brand)", color: "var(--brand-ink)" } : { color: "#9d9d90" }}
              >
                {i.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="p-5">
            <div className="flex justify-end">
              <CopyButton text={active.code} />
            </div>
            <Code className="mt-2">{active.code}</Code>
            <p className="mt-4 border-t pt-4 text-[13px]" style={{ borderColor: "#2a2a22", color: "#9d9d90" }}>
              {active.note}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Tools() {
  return (
    <section className="py-20 md:py-24" style={{ background: "var(--bg-sunken)" }}>
      <div className="mx-auto max-w-6xl px-5">
        <h2 className="font-display text-4xl tracking-[-0.02em] md:text-5xl">{TOOLS.length} tools.</h2>
        <ul className="mt-10 divide-y border-y" style={{ borderColor: "var(--line)" }}>
          {TOOLS.map((t) => (
            <li key={t.name} className="grid gap-1 py-4 md:grid-cols-[13rem_1fr_11rem] md:items-baseline md:gap-6" style={{ borderColor: "var(--line)" }}>
              <span className="font-mono text-[15px] font-semibold">{t.name}</span>
              <span className="text-[15px]" style={{ color: "var(--text-muted)" }}>
                {t.does}
              </span>
              <span className="text-xs md:text-right">
                {t.needs ? (
                  <span className="rounded-full px-2.5 py-1 font-mono" style={{ background: "var(--bg-raised)", border: "1px solid var(--line)" }}>
                    {t.needs}
                  </span>
                ) : (
                  <span style={{ color: "var(--accent)" }}>no key needed</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Dark panel with a title bar and a copy button, for code the reader will paste. */
function Panel({ title, code }: { title: string; code: string }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-2xl" style={{ background: "#141410" }}>
      <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5" style={{ borderColor: "#2a2a22" }}>
        <span className="text-xs font-semibold" style={{ color: "#9d9d90" }}>
          {title}
        </span>
        <CopyButton text={code} />
      </div>
      <Code className="p-4">{code}</Code>
    </div>
  );
}

function Webhooks() {
  const facts = [
    { icon: ShieldCheck, title: "Signed", line: "Earmark-Signature: t=<unix>,v1=<HMAC-SHA256 of \"t.body\">, with a secret shown once." },
    { icon: RotateCw, title: "Retried", line: "After 30 seconds, 2 and 10 minutes, an hour and six hours. Answer 2xx to stop." },
    { icon: Lock, title: "Public https only", line: "Never a private or internal address, checked again on every send." },
  ];
  return (
    <section id="webhooks" className="mx-auto max-w-6xl scroll-mt-24 px-5 py-20 md:py-24">
      <div className="grid gap-10 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="min-w-0">
          <h2 className="font-display text-4xl leading-[1.05] tracking-[-0.02em] text-balance md:text-5xl">Hear every payment.</h2>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Earmark POSTs to your URL when a drive is paid (<span className="font-mono text-[13px]">drive.payment</span>), reaches its target (
            <span className="font-mono text-[13px]">drive.filled</span>) or closes (<span className="font-mono text-[13px]">drive.closed</span>). An agent
            adds them over the API or the MCP server; the wallet that opened a drive adds one from the drive's page.
          </p>
          <ul className="mt-8 grid gap-5">
            {facts.map(({ icon: Icon, title, line }) => (
              <li key={title} className="flex gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <span className="text-[14px] leading-relaxed">
                  <span className="block font-semibold">{title}</span>
                  <span style={{ color: "var(--text-muted)" }}>{line}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid min-w-0 gap-4">
          <Panel title="Add one" code={ADD_HOOK} />
          <Panel title="What arrives" code={EVENT} />
          <Panel title="Check it came from Earmark (Node)" code={VERIFY} />
        </div>
      </div>
    </section>
  );
}

function Badge({ featured }: { featured: Stats["featured"] }) {
  const code = featured ? driveCode(featured.id) : "4UJgqE";
  const origin = publicOrigin();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const src = `${origin}/badge/${code}.svg${theme === "light" ? "?theme=light" : ""}`;
  const html = `<a href="${origin}/d/${code}">\n  <img src="${src}" width="360" height="76" alt="Pay on Earmark">\n</a>`;
  const md = `[![Pay on Earmark](${src})](${origin}/d/${code})`;
  return (
    <section className="py-20 md:py-24" style={{ background: "var(--bg-sunken)" }}>
      <div className="mx-auto grid max-w-6xl gap-10 px-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-center">
        <div className="min-w-0">
          <h2 className="font-display text-4xl leading-[1.05] tracking-[-0.02em] text-balance md:text-5xl">Show it anywhere.</h2>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Every drive has a live badge: its label, how much is in, and a way to pay. Put it on a website, a README or a newsletter. It updates every minute
            and links to the drive's page.
          </p>
          <div role="radiogroup" aria-label="Badge colours" className="mt-6 inline-flex rounded-xl p-1" style={{ background: "var(--bg-raised)", border: "1px solid var(--line)" }}>
            {(["dark", "light"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={theme === t}
                onClick={() => setTheme(t)}
                className="pressable rounded-lg px-3.5 py-1.5 text-sm font-semibold capitalize"
                style={theme === t ? { background: "var(--text)", color: "var(--bg)" } : { color: "var(--text-muted)" }}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="grid min-w-0 gap-4">
          <a href={`/d/${code}`} className="block w-fit max-w-full rounded-[14px]">
            <img key={src} src={`/badge/${code}.svg${theme === "light" ? "?theme=light" : ""}`} alt={`${featured?.label ?? "A drive"}: progress on Earmark`} width={360} height={76} className="h-auto max-w-full" />
          </a>
          <Panel title="HTML" code={html} />
          <Panel title="Markdown" code={md} />
        </div>
      </div>
    </section>
  );
}

function Rules() {
  const does = [
    "Opens the drive on the chain you name and pays the gas",
    "Signs every webhook and sends it only to public https addresses",
    "Checks the Self Agent ID on Celo before opening anything",
    "Pays a bill drive's provider when it fills, and refunds what is unused",
    "Refunds everyone if the bill cannot be paid",
  ];
  const cannot = [
    "Change a destination once the drive is open",
    "Withdraw from a wallet drive: the contract has no owner and no withdraw",
    "Open more than 5 drives a day for one agent",
    "Record a payment as an agent's unless the agent's own wallet paid it",
  ];
  return (
    <section className="mx-auto max-w-6xl px-5 py-20 md:py-24">
      <h2 className="max-w-2xl font-display text-4xl leading-[1.05] tracking-[-0.02em] text-balance md:text-5xl">The lock holds against your agent too.</h2>
      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Earmark does</h3>
          <ul className="mt-3 grid gap-2.5 text-[15px]">
            {does.map((d) => (
              <li key={d} className="flex gap-2.5">
                <Check className="mt-1 h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} aria-hidden />
                {d}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold">Nobody can</h3>
          <ul className="mt-3 grid gap-2.5 text-[15px]">
            {cannot.map((d) => (
              <li key={d} className="flex gap-2.5">
                <Lock className="mt-1 h-4 w-4 shrink-0" style={{ color: "var(--danger)" }} aria-hidden />
                {d}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function AgentsPage() {
  useEffect(() => {
    document.title = "Earmark for agents and apps: drives, webhooks and badges";
    return () => {
      document.title = "Earmark: group bills that can only pay the locked destination";
    };
  }, []);
  const [featured, setFeatured] = useState<Stats["featured"]>(null);
  useEffect(() => {
    getStats().then((s) => setFeatured(s.featured)).catch(() => setFeatured(null));
  }, []);
  const links = [
    { href: "/api/openapi.json", label: "OpenAPI" },
    { href: "/llms.txt", label: "llms.txt" },
    { href: REPO_MCP, label: "MCP source" },
  ];
  return (
    <Shell>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-8 pb-20 md:grid-cols-[1fr_1.05fr] md:gap-10 md:pt-14 md:pb-24">
          <div className="min-w-0">
            <h1 className="font-display text-[3rem] leading-[1.02] tracking-[-0.02em] text-balance md:text-[4.4rem]">
              Let your agent <span className="highlight px-1.5">collect</span> from a group.
            </h1>
            <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
              Rent, a group gift, a shared order, a bill. Your agent opens a drive on Celo or one of four other chains, people pay from Telegram, a browser
              or their own agents, and the money can only reach the destination locked when it opened. A webhook tells you the moment each share lands.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a href="#install" className="pressable inline-flex items-center gap-2 rounded-xl px-5 py-3.5 text-[15px] font-semibold" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                Add the MCP server
              </a>
              {links.map((l) => (
                <a
                  key={l.label}
                  href={l.href}
                  target={l.href.startsWith("http") ? "_blank" : undefined}
                  rel="noreferrer"
                  className="pressable inline-flex items-center gap-1 rounded-xl px-3.5 py-3 text-sm font-semibold"
                  style={{ border: "1px solid var(--line)" }}
                >
                  {l.label} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                </a>
              ))}
            </div>
          </div>
          <Exchange />
        </section>
        <Install />
        <Tools />
        <Webhooks />
        <Badge featured={featured} />
        <Rules />
      </main>
    </Shell>
  );
}
