import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, Copy, ExternalLink, KeyRound, Loader2, Pause, Play, ShieldCheck, Square, Wallet } from "lucide-react";
import { toast } from "sonner";
import { createPublicClient, encodeFunctionData, formatUnits, http, isAddress, parseAbi, parseUnits, type Address, type Hex } from "viem";
import { publicKeyToAddress } from "viem/accounts";
import { celo } from "viem/chains";
import { Shell } from "../components/Shell";
import { changeOrder, confirmOrder, getOrder, ordinal, prepareOrder, type Order } from "../lib/api";
import { notify } from "../lib/notify";

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function transfer(address to, uint256 amount) returns (bool)"]);
const reader = createPublicClient({ chain: celo, transport: http("https://forno.celo.org") });
const scan = (tx: string) => `https://celoscan.io/tx/${tx}`;
const walletKey = (token: string) => `earmark-order-wallet:${token}`;

type Passkey = { address: Address; signer: unknown };

/** Earmark keeps the session's private key; the browser only ever sees its public half. */
const sessionSignerOf = (publicKey: Hex) => ({
  type: "privateKey" as const,
  address: publicKeyToAddress(publicKey),
  publicKey,
  signDigest: async (): Promise<Hex> => {
    throw new Error("Earmark holds this key, not the browser.");
  },
});

/** Altana's SDK is large and only this page needs it, so it loads here and nowhere else. */
async function altana() {
  const sdk = await import("@altananetwork/sdk");
  const client = sdk.createClient({ chains: [sdk.CELO], appCode: ["earmark"], agentIdentity: false });
  return { sdk, client };
}

/** The member's passkey wallet: the one made on this visit, or found again with the passkey. */
async function passkeyFor(expected: Address | null, current: Passkey | null): Promise<Passkey> {
  if (current && (!expected || current.address.toLowerCase() === expected.toLowerCase())) return current;
  const { client } = await altana();
  const w = await client.recoverFromPasskey();
  if (expected && w.address.toLowerCase() !== expected.toLowerCase()) {
    throw new Error("That passkey opens a different wallet. Pick the passkey you made for this standing order.");
  }
  return { address: w.address, signer: w.signer };
}

export function OrderPage() {
  const { token = "" } = useParams();
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [balance, setBalance] = useState<bigint | null>(null);
  const passkey = useRef<Passkey | null>(null);
  const [walletAddr, setWalletAddr] = useState<Address | null>(null);
  const [celoBalance, setCeloBalance] = useState<bigint | null>(null);
  const [setup, setSetup] = useState<{ lines: string[]; short: string[] } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const o = await getOrder(token);
      setOrder(o);
      setAmount((a) => a || (Number(o.amount) > 0 ? o.amount : ""));
      setWalletAddr(o.wallet ?? ((localStorage.getItem(walletKey(token)) as Address | null) || null));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [token]);
  useEffect(() => void refresh(), [refresh]);

  // The wallet's balance, so the member can see their money arrive and what is left.
  useEffect(() => {
    if (!order || !walletAddr) return;
    let live = true;
    const read = () =>
      reader
        .readContract({ address: order.coin.address, abi: ERC20, functionName: "balanceOf", args: [walletAddr] })
        .then((b) => live && setBalance(b))
        .catch(() => {})
        .then(() => reader.getBalance({ address: walletAddr }))
        .then((b) => live && b !== undefined && setCeloBalance(b))
        .catch(() => {});
    void read();
    const t = setInterval(read, 8000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [order, walletAddr]);

  // What switching it on costs, quoted live by Altana's relay. A new wallet's first key pays a one-time
  // registration fee in CELO; the member should see that before the passkey prompt, not after it fails.
  useEffect(() => {
    if (!order || order.status !== "pending" || !walletAddr || !passkey.current) return;
    let live = true;
    void (async () => {
      try {
        const { sdk, client } = await altana();
        const q = await client.quoteGrantSession({
          wallet: { address: walletAddr },
          signer: passkey.current!.signer as Parameters<typeof client.quoteGrantSession>[0]["signer"],
          sessionSigner: sessionSignerOf(order.sessionPublicKey),
          permissions: {
            calls: order.permissions.calls,
            spend: [{ token: order.coin.address, period: "month", limit: 1n }],
          },
          expiry: Math.floor(Date.now() / 1000) + 365 * 86400,
          chainId: 42220,
          feeToken: order.coin.address,
          register: false,
        } as Parameters<typeof client.quoteGrantSession>[0]);
        if (!live) return;
        const lines = (q.lines ?? []).map((l) => sdk.formatQuoteLine(l, sdk.CELO));
        const short = (q.lines ?? []).map((l) => (l as { reason?: string }).reason).filter((r): r is string => !!r);
        setSetup({ lines, short });
      } catch {
        if (live) setSetup(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [order, walletAddr, celoBalance, balance]);

  async function act(name: string, fn: () => Promise<void>, failure: string) {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      notify.error(e, failure);
    } finally {
      setBusy(null);
    }
  }

  const makeWallet = () =>
    act(
      "wallet",
      async () => {
        const { client } = await altana();
        const w = await client.createPasskeyWallet({ name: "Earmark" });
        passkey.current = { address: w.address, signer: w.signer };
        localStorage.setItem(walletKey(token), w.address);
        setWalletAddr(w.address);
        toast.success("Your wallet is ready", { description: "It is yours, behind the passkey on this device. Earmark cannot open it." });
      },
      "Could not make the wallet.",
    );

  const grant = () =>
    act(
      "grant",
      async () => {
        if (!order || !walletAddr) return;
        const o = await prepareOrder(token, walletAddr, amount);
        setOrder(o);
        const { client } = await altana();
        const pk = await passkeyFor(walletAddr, passkey.current);
        passkey.current = pk;
        const sessionSigner = sessionSignerOf(o.sessionPublicKey);
        await client.grantSession({
          wallet: { address: walletAddr },
          signer: pk.signer as Parameters<typeof client.grantSession>[0]["signer"],
          sessionSigner,
          permissions: {
            calls: o.permissions.calls,
            spend: o.permissions.spend.map((s) => ({ token: s.token, period: s.period, limit: BigInt(s.limit) })),
          },
          expiry: o.expiry,
          chainId: 42220,
          feeToken: o.coin.address,
          register: false,
        });
        setOrder(await confirmOrder(token));
        toast.success("Standing order on", { description: `Your share goes in every month, up to ${o.cap} ${o.coin.symbol}.` });
      },
      "Could not switch it on.",
    );

  const change = (action: "pause" | "resume" | "stop") =>
    act(action, async () => setOrder(await changeOrder(token, action)), "Could not change it.");

  const revoke = () =>
    act(
      "revoke",
      async () => {
        if (!order || !walletAddr) return;
        const { client } = await altana();
        const pk = await passkeyFor(walletAddr, passkey.current);
        passkey.current = pk;
        await client.revokeSession({
          wallet: { address: walletAddr },
          signer: pk.signer as Parameters<typeof client.revokeSession>[0]["signer"],
          session: order.sessionPublicKey,
          feeToken: order.coin.address,
        });
        if (order.status !== "stopped") setOrder(await changeOrder(token, "stop"));
        toast.success("Key removed from your wallet", { description: "Nothing can pay from it with Earmark's key again." });
      },
      "Could not remove the key.",
    );

  if (error) {
    return (
      <Shell>
        <main className="mx-auto max-w-xl px-4 py-16">
          <h1 className="text-2xl font-bold">Standing order</h1>
          <p className="mt-3" style={{ color: "var(--text-muted)" }}>
            {error}
          </p>
        </main>
      </Shell>
    );
  }
  if (!order) {
    return (
      <Shell>
        <main className="mx-auto flex max-w-xl justify-center px-4 py-24">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />
        </main>
      </Shell>
    );
  }

  const sym = order.coin.symbol;
  const fmt = (v: bigint) => Number(formatUnits(v, order.coin.decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const want = /^\d+(\.\d+)?$/.test(amount) ? parseUnits(amount, order.coin.decimals) : 0n;
  const funded = balance !== null && want > 0n && balance >= want;
  const until = order.expiry ? new Date(order.expiry * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
  const headroom = want / 100n > parseUnits("0.5", order.coin.decimals) ? want / 100n : parseUnits("0.5", order.coin.decimals);
  const capText = order.status === "pending" ? (want > 0n ? `${fmt(want + headroom)} ${sym}` : null) : `${order.cap} ${sym}`;
  const shareText = order.status === "pending" ? (want > 0n ? `${fmt(want)} ${sym}` : null) : `${order.amount} ${sym}`;

  return (
    <Shell>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
        <h1 className="max-w-2xl font-display text-3xl leading-[1.08] tracking-[-0.02em] text-balance sm:text-4xl">
          {order.name}'s share of {order.collection?.label ?? "a monthly collection"}, paid every month
        </h1>
        {order.collection && (
          <p className="mt-2 text-sm" style={{ color: "var(--text-muted)" }}>
            The collection opens on the {ordinal(order.collection.day)} of every month.{" "}
            <Link to={`/d/${order.collection.drive}`} className="underline underline-offset-4">
              This month's drive
            </Link>
          </p>
        )}

        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] lg:gap-10">
        <Allowing share={shareText} cap={capText} sym={sym} until={until} status={order.status} />
        <div className="min-w-0 lg:row-start-1">
        {order.status === "pending" ? (
          <ol className="space-y-4">
            <Step n={1} title="Make your own wallet" done={!!walletAddr}>
              <p>
                A wallet behind a passkey on this phone or computer, so nobody else can open it, Earmark included. You can move your money out of it
                whenever you like.
              </p>
              {walletAddr ? (
                <Addr address={walletAddr} />
              ) : (
                <Button onClick={makeWallet} busy={busy === "wallet"} icon={<KeyRound className="h-4 w-4" />}>
                  Make my wallet with a passkey
                </Button>
              )}
            </Step>

            <Step n={2} title={`Put ${sym} in it`} done={funded}>
              <label className="block">
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                  Your share each month, in {sym}
                </span>
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.trim())}
                  inputMode="decimal"
                  placeholder="25"
                  className="mt-1 block w-40 rounded-lg px-3 py-2 tabular-nums"
                  style={{ border: "1px solid var(--line)", background: "var(--bg)" }}
                />
              </label>
              <p className="mt-2">
                Send {sym} on Celo to your wallet address above, from MiniPay, Valora, MetaMask or an exchange. Each month takes your share plus a
                fee of a few cents, which comes out of the {sym}: the monthly payments need no CELO.
              </p>
              {walletAddr && balance !== null && (
                <p className="mt-2 font-semibold tabular-nums">
                  In your wallet: {fmt(balance)} {sym}
                </p>
              )}
            </Step>

            <Step n={3} title="Allow Earmark to pay your share" done={false}>
              <p>
                Your wallet will allow Earmark's key to send at most{" "}
                <b>
                  {capText ?? `your share plus fees in ${sym}`} a month
                </b>
                , only in {sym}, for 12 months. The wallet enforces that on chain. Earmark sends it to the collection's drive, where it lands at the
                locked destination, credited to {order.name}.
              </p>
              <p className="text-xs">
                Switching it on costs a one-time fee from your wallet. A wallet's first key also pays Altana's registration fee, which is charged
                in CELO, so keep some CELO in the wallet for this step.
                {celoBalance !== null && ` In your wallet: ${Number(formatUnits(celoBalance, 18)).toLocaleString("en-US", { maximumFractionDigits: 3 })} CELO.`}
              </p>
              {setup && (
                <div className="rounded-lg p-2.5 text-xs" style={{ background: "var(--bg-sunken)" }}>
                  {setup.lines.map((l) => (
                    <p key={l}>{l}</p>
                  ))}
                  {setup.short.map((r) => (
                    <p key={r} style={{ color: "var(--danger)" }}>
                      {r}
                    </p>
                  ))}
                </div>
              )}
              <Button onClick={grant} busy={busy === "grant"} disabled={!walletAddr || want === 0n} icon={<ShieldCheck className="h-4 w-4" />}>
                Confirm with my passkey
              </Button>
              {walletAddr && !funded && want > 0n && (
                <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
                  You can allow it now and add the money later; a month with too little in the wallet is tried again until the drive is paid.
                </p>
              )}
            </Step>
          </ol>
        ) : (
          <section className="rounded-xl p-5" style={{ border: "1px solid var(--line)" }}>
            <p className="flex items-center gap-2 font-semibold">
              {order.status === "active" ? <Check className="h-4 w-4" style={{ color: "var(--accent)" }} /> : order.status === "paused" ? <Pause className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              {order.status === "active" ? `On: ${order.amount} ${sym} every month` : order.status === "paused" ? "Paused" : "Stopped"}
            </p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
              Your wallet allows at most {order.cap} {sym} a month{until ? `, until ${until}` : ""}.
            </p>
            {order.note && (
              <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
                {order.note}
              </p>
            )}
            {walletAddr && (
              <div className="mt-3 text-sm">
                <Addr address={walletAddr} />
                {balance !== null && <p className="mt-1 tabular-nums">In your wallet: {fmt(balance)} {sym}</p>}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {order.status === "active" && (
                <Button onClick={() => change("pause")} busy={busy === "pause"} quiet icon={<Pause className="h-4 w-4" />}>
                  Pause
                </Button>
              )}
              {order.status === "paused" && (
                <Button onClick={() => change("resume")} busy={busy === "resume"} quiet icon={<Play className="h-4 w-4" />}>
                  Resume
                </Button>
              )}
              {order.status !== "stopped" && (
                <Button onClick={() => change("stop")} busy={busy === "stop"} quiet icon={<Square className="h-4 w-4" />}>
                  Stop
                </Button>
              )}
              {walletAddr && (
                <Button onClick={revoke} busy={busy === "revoke"} quiet icon={<KeyRound className="h-4 w-4" />}>
                  Remove Earmark's key from my wallet
                </Button>
              )}
            </div>
            {order.status === "stopped" && (
              <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                Earmark deleted its key, so it cannot pay from your wallet again. Removing the key from the wallet as well makes that true on chain.
              </p>
            )}
          </section>
        )}

        {walletAddr && order.wallet && <MoveOut order={order} wallet={walletAddr} passkey={passkey} balance={balance} />}

        {order.payments.length > 0 && (
          <section className="mt-8">
            <h2 className="font-semibold">What it paid</h2>
            <ul className="mt-2 divide-y text-sm" style={{ borderColor: "var(--line)" }}>
              {order.payments.map((p) => (
                <li key={p.period} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {p.period} · <Link to={`/d/${p.drive}`} className="underline underline-offset-4">drive {p.drive}</Link>
                  </span>
                  <span className="tabular-nums">
                    {p.amount} {sym} · {p.status}
                    {(p.payTx ?? p.refundTx) && (
                      <a href={scan((p.payTx ?? p.refundTx)!)} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-0.5 underline">
                        receipt <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-10 text-xs" style={{ color: "var(--text-muted)" }}>
          This page's link is how you manage the order. Keep it to yourself.
        </p>
        </div>
        </div>
      </main>
    </Shell>
  );
}

/** The member's money is never stuck: they can send it anywhere with their passkey. */
function MoveOut({ order, wallet, passkey, balance }: { order: Order; wallet: Address; passkey: React.MutableRefObject<Passkey | null>; balance: bigint | null }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [busy, setBusy] = useState(false);
  if (!balance) return null;

  async function send() {
    setBusy(true);
    try {
      if (!isAddress(to)) throw new Error("That is not a wallet address.");
      const value = parseUnits(amt, order.coin.decimals);
      const { client } = await altana();
      const pk = await passkeyFor(wallet, passkey.current);
      passkey.current = pk;
      const r = await client.execute({
        wallet: { address: wallet },
        signer: pk.signer as Parameters<typeof client.grantSession>[0]["signer"],
        chainId: 42220,
        feeToken: order.coin.address,
        calls: [{ to: order.coin.address, data: encodeFunctionData({ abi: ERC20, functionName: "transfer", args: [to, value] }) }],
      } as Parameters<typeof client.execute>[0]);
      if (r.status === "FAILED") throw new Error("The wallet did not send it.");
      toast.success("Sent", { description: r.transactionHash ? `Receipt: ${scan(r.transactionHash)}` : undefined });
      setOpen(false);
    } catch (e) {
      notify.error(e, "Could not send it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 text-sm">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="pressable inline-flex items-center gap-1.5 underline underline-offset-4" style={{ color: "var(--text-muted)" }}>
          <Wallet className="h-4 w-4" /> Move money out of my wallet
        </button>
      ) : (
        <div className="rounded-xl p-4" style={{ border: "1px solid var(--line)" }}>
          <p className="font-semibold">Send {order.coin.symbol} from your wallet</p>
          <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="0x… address" className="mt-2 w-full rounded-lg px-3 py-2" style={{ border: "1px solid var(--line)", background: "var(--bg)" }} />
          <input value={amt} onChange={(e) => setAmt(e.target.value.trim())} inputMode="decimal" placeholder="Amount" className="mt-2 w-40 rounded-lg px-3 py-2 tabular-nums" style={{ border: "1px solid var(--line)", background: "var(--bg)" }} />
          <div className="mt-3 flex gap-2">
            <Button onClick={send} busy={busy}>Send with my passkey</Button>
            <button type="button" onClick={() => setOpen(false)} className="pressable rounded-lg px-3 py-1.5" style={{ color: "var(--text-muted)" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** What the member is agreeing to, in one place, kept in view while they go through the steps. */
function Allowing({ share, cap, sym, until, status }: { share: string | null; cap: string | null; sym: string; until: string | null; status: Order["status"] }) {
  const rows: [string, string][] = [
    ["Each month", share ? `${share} into the collection` : "Your share, once you choose it"],
    ["Most it can send", cap ? `${cap} a month, fees included` : `Your share plus a small fee, in ${sym}`],
    ["Ends", until ?? "12 months after you switch it on"],
  ];
  return (
    <aside className="surface rounded-xl p-5 text-sm lg:sticky lg:top-24 lg:col-start-2 lg:row-start-1" aria-label="What you are allowing">
      <h2 className="font-display text-xl">{status === "pending" ? "What you're allowing" : "What your wallet allows"}</h2>
      <dl className="mt-3 divide-y" style={{ borderColor: "var(--line)" }}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 py-2.5" style={{ borderColor: "var(--line)" }}>
            <dt className="text-xs" style={{ color: "var(--text-muted)" }}>
              {k}
            </dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 leading-relaxed" style={{ color: "var(--text-muted)" }}>
        Earmark's key can only send {sym}, and never more than that in a month. Your wallet checks both on chain, not Earmark. Each month
        Earmark takes your share and pays it into the collection's drive in the same run, credited to you; if the drive can't take it, the
        money comes back to this wallet.
      </p>
      <p className="mt-3 leading-relaxed" style={{ color: "var(--text-muted)" }}>
        Pause or stop it here or with /orders in the bot, any time.
      </p>
    </aside>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <li className="rounded-xl p-5 text-sm leading-relaxed" style={{ border: "1px solid var(--line)" }}>
      <p className="flex items-center gap-2 text-base font-semibold">
        <span
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs"
          style={done ? { background: "var(--accent)", color: "var(--accent-ink)" } : { border: "1px solid var(--line)" }}
        >
          {done ? <Check className="h-3.5 w-3.5" /> : n}
        </span>
        {title}
      </p>
      <div className="mt-2 space-y-2" style={{ color: "var(--text-muted)" }}>
        {children}
      </div>
    </li>
  );
}

function Button({ onClick, busy, disabled, quiet, icon, children }: { onClick: () => void; busy?: boolean; disabled?: boolean; quiet?: boolean; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className="pressable mt-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold disabled:opacity-60"
      style={quiet ? { border: "1px solid var(--line)" } : { background: "var(--brand)", color: "var(--brand-ink)" }}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

function Addr({ address }: { address: Address }) {
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(address);
        toast.success("Address copied");
      }}
      className="pressable mt-1 inline-flex max-w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-mono text-xs"
      style={{ border: "1px solid var(--line)", color: "var(--text)" }}
    >
      <span className="truncate">{address}</span>
      <Copy className="h-3.5 w-3.5 shrink-0" />
    </button>
  );
}
