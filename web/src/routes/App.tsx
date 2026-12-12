import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { friendlyError, notify } from "../lib/notify";
import { Link, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { animated } from "@react-spring/web";
import { ArrowRight, ChevronDown, Gift, Link2, Loader2, Lock, Plus, RefreshCw, Search, ShoppingBag, Smartphone, Wallet, X, Zap } from "lucide-react";
import { formatUnits, isAddress, parseAbi, parseEventLogs, parseUnits, type Address, type Hex } from "viem";
import { toDataSuffix } from "@celo/attribution-tags";
import { CoinPicker } from "../components/CoinPicker";
import { Shell } from "../components/Shell";
import { driveCode, parseDriveRef } from "../lib/driveCode";
import {
  driveIdOn,
  onchainIdOf,
  SLOT,
  type ChainInfo,
  attachBill,
  attachPurchase,
  coinName,
  getShopCatalogue,
  getShopQuote,
  type ShopItem,
  type ShopKind,
  type ShopQuote,
  getBillProviders,
  getBillQuote,
  getConfig,
  getDrives,
  getIntlCountries,
  getIntlOperators,
  getIntlPlans,
  type BillChoice,
  type BillProvider,
  type BillQuote,
  type IntlCountry,
  type IntlOperator,
  type IntlPlan,
  type DriveSummary,
} from "../lib/api";
import { chainFor, chainsOf, connect, ensureChain, publicFor, publicOn, silentAccount, viemChain, walletFor, walletOn, type Config } from "../lib/wallet";
import { ChainMark } from "../components/ChainMark";
import { useLift } from "../lib/springs";

const EARMARK_ABI = parseAbi([
  "function createDrive(address token, address destination, uint256 target, uint64 deadline, string label) returns (uint256)",
  "function close(uint256 id)",
  "event DriveCreated(uint256 indexed id, address indexed collector, address indexed destination, address token, uint256 target, uint64 deadline, string label)",
]);

type BillDraft = { quote: BillQuote; choice: BillChoice };
type ShopDraft = { quote: ShopQuote; product: string; value: number; phone?: string };

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function pct(raised: bigint, target: bigint) {
  if (target <= 0n) return 0;
  return Math.min(100, Number((raised * 100n) / target));
}

// A drive that hit its target is a success, and reads differently from one somebody shut early.
function driveState(d: DriveSummary): "open" | "paid" | "closed" {
  const raised = BigInt(d.raised);
  const target = BigInt(d.target);
  if (target > 0n && raised >= target) return "paid";
  return d.closed ? "closed" : "open";
}

function DriveRow({ d, mine, onClose, agent, chain }: { d: DriveSummary; mine: boolean; onClose: (id: number) => void; agent?: Address; chain?: ChainInfo }) {
  const isBill = !!agent && d.destination.toLowerCase() === agent.toLowerCase();
  const raised = BigInt(d.raised);
  const target = BigInt(d.target);
  const state = driveState(d);
  const amount = (v: bigint) =>
    `${Number(formatUnits(v, d.token.decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${d.token.symbol}`;

  const pill =
    state === "paid"
      ? { label: "Paid in full", background: "var(--accent-soft)", color: "var(--accent)", border: "none" }
      : state === "closed"
        ? { label: "Closed", background: "transparent", color: "var(--text-muted)", border: "1px solid var(--line)" }
        : { label: "Open", background: "transparent", color: "var(--accent)", border: "1px solid var(--accent)" };

  return (
    <div className="surface rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold leading-tight">{d.label}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
            {isBill ? (
              <>
                <Zap className="h-3 w-3" /> Earmark pays the bill
              </>
            ) : (
              <>
                <Lock className="h-3 w-3" /> pays {short(d.destination)}
              </>
            )}
            <span aria-hidden="true">·</span>
            {d.token.symbol}
            {chain && chain.key !== "celo" && (
              <>
                <span aria-hidden="true">·</span>
                <ChainMark chain={chain} size={14} />
                {chain.name}
              </>
            )}
          </p>
        </div>
        <span
          className="shrink-0 rounded-full px-2.5 py-1 text-xs font-medium"
          style={{ background: pill.background, color: pill.color, border: pill.border }}
        >
          {pill.label}
        </span>
      </div>

      {target > 0n && (
        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-full rounded-full"
              style={{ width: `${pct(raised, target)}%`, background: state === "closed" ? "var(--pending)" : "var(--accent)" }}
            />
          </div>
          <div className="mt-2 flex justify-between text-sm tabular-nums">
            <span className="font-semibold">{amount(raised)}</span>
            <span style={{ color: "var(--text-muted)" }}>of {amount(target)}</span>
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          to={`/d/${driveCode(d.id)}`}
          className="pressable inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold"
          style={
            d.closed
              ? { border: "1px solid var(--line)", color: "var(--text-muted)" }
              : { background: "var(--brand)", color: "var(--brand-ink)" }
          }
        >
          {d.closed ? "View" : "Pay"} <ArrowRight className="h-3.5 w-3.5" />
        </Link>
        {mine && !d.closed && (
          <button
            onClick={() => onClose(d.id)}
            className="rounded-lg text-sm underline underline-offset-4"
            style={{ color: "var(--text-muted)" }}
          >
            Close drive
          </button>
        )}
      </div>
    </div>
  );
}

export function AppPage() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [account, setAccount] = useState<Address | null>(null);
  const [drives, setDrives] = useState<DriveSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  // A bill drive that opened but whose bill is not attached yet (the signature was declined, say).
  const [unattached, setUnattached] = useState<(BillDraft & { id: number }) | null>(null);
  // The same for a purchase: the drive is open, what it buys is not signed for yet.
  const [unattachedShop, setUnattachedShop] = useState<(ShopDraft & { id: number }) | null>(null);
  const navigate = useNavigate();
  const connectBtn = useLift(2);
  const chains = useMemo(() => (cfg ? chainsOf(cfg) : []), [cfg]);
  // Each chain owns a block of 2^28 drive numbers; Celo's is the first.
  const chainOfId = (id: number) => chains.find((c) => c.slot === Math.floor(id / SLOT));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const c = await getConfig();
      setCfg(c);
      // The chain is public. The page is not a directory: only a connected wallet's own drives are read.
      setDrives(account ? await getDrives() : []);
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.startsWith("HTTP ") ? "Earmark is not reachable right now. Try again in a moment." : msg);
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    void load();
    void silentAccount().then((a) => a && setAccount(a));
  }, [load]);

  // Wiring tests never show. Everyone else's drives stay off this page; they arrive by pay link.
  const visible = useMemo(() => drives.filter((d) => !d.test), [drives]);
  const isMine = (d: DriveSummary) => !!account && d.collector.toLowerCase() === account.toLowerCase();
  const isBill = (d: DriveSummary) => !!cfg?.agent && d.destination.toLowerCase() === cfg.agent.toLowerCase();
  const mineOpen = useMemo(() => visible.filter((d) => isMine(d) && driveState(d) === "open"), [visible, account]);
  const payingMe = useMemo(
    () =>
      visible.filter(
        (d) =>
          !!account &&
          !isMine(d) &&
          !isBill(d) &&
          d.destination.toLowerCase() === account.toLowerCase() &&
          driveState(d) === "open",
      ),
    [visible, account, cfg?.agent],
  );
  const finished = useMemo(() => visible.filter((d) => isMine(d) && driveState(d) !== "open"), [visible, account]);

  async function onConnect() {
    if (!cfg) return;
    try {
      const a = await connect(cfg);
      setAccount(a);
      notify.connected(a);
    } catch (e) {
      notify.error(e, "Could not connect the wallet.");
    }
  }

  async function closeDrive(id: number) {
    if (!cfg || !account) return;
    const home = chainOfId(id);
    if (!home) return void notify.error("Earmark cannot tell which network that drive is on. Refresh and try again.");
    setBusy(`Closing drive ${id}`);
    const t = notify.tx(`Closing drive ${driveCode(id)}`, home.explorer);
    let sent: Hex | undefined;
    try {
      await ensureChain({ chainId: home.id, rpcUrl: home.rpcUrl, explorer: home.explorer, name: home.name, native: home.native });
      const wallet = walletOn(home, account);
      const pub = publicOn(home);
      const hash = await wallet.writeContract({
        address: home.earmark,
        abi: EARMARK_ABI,
        functionName: "close",
        args: [onchainIdOf(id)],
        chain: viemChain(home),
        dataSuffix: home.key === "celo" && cfg.tag ? toDataSuffix(cfg.tag) : undefined,
      } as never);
      sent = hash as Hex;
      t.sent(sent);
      if ((await pub.waitForTransactionReceipt({ hash: sent })).status !== "success") {
        throw new Error("Closing failed on chain. The drive is still open.");
      }
      t.done("Drive closed", "Nobody can pay into it any more.", sent);
      await load();
    } catch (e) {
      t.failed(e, "Could not close that drive.", sent);
    } finally {
      setBusy("");
    }
  }

  async function createDrive(form: { amount: string; symbol: string; destination: string; label: string; deadline: string; chain: string }) {
    if (!cfg || !account) return;
    const home = chains.find((c) => c.key === form.chain) ?? chains[0];
    const token = Object.values(home.tokens ?? cfg.tokens).find((t) => t.symbol.toLowerCase() === form.symbol.toLowerCase());
    if (!token) return void notify.error("Pick a token.");
    if (!isAddress(form.destination)) return void notify.error("That destination is not a wallet address.");
    // Off Celo there are no bills, so nothing would ever pay out a drive locked to Earmark's own wallet.
    if (home.key !== "celo" && form.destination.toLowerCase() === cfg.agent.toLowerCase()) {
      return void notify.error(`That is Earmark's own wallet. On ${home.name} a drive pays a person or a business directly.`);
    }
    if (!form.label.trim()) return void notify.error("Give the drive a name.");
    let target: bigint;
    try {
      target = parseUnits(form.amount, token.decimals);
    } catch {
      return void notify.error("The amount must be a number.");
    }
    if (target <= 0n) return void notify.error("The amount must be greater than zero.");
    // A date is the end of that day, UTC, so "by the 30th" still accepts a payment on the 30th.
    let deadline = 0n;
    if (form.deadline) {
      const t = Date.parse(`${form.deadline}T23:59:59Z`);
      if (Number.isNaN(t)) return void notify.error("That closing date is not valid.");
      if (t < Date.now()) return void notify.error("The closing date has already passed.");
      deadline = BigInt(Math.floor(t / 1000));
    }

    setBusy("Opening the drive");
    const t = notify.tx(`Opening "${form.label.trim()}"`, home.explorer);
    let sent: Hex | undefined;
    try {
      await ensureChain({ chainId: home.id, rpcUrl: home.rpcUrl, explorer: home.explorer, name: home.name, native: home.native });
      const wallet = walletOn(home, account);
      const pub = publicOn(home);
      const hash = await wallet.writeContract({
        address: home.earmark,
        abi: EARMARK_ABI,
        functionName: "createDrive",
        args: [token.address, form.destination as Address, target, deadline, form.label.trim()],
        chain: viemChain(home),
        dataSuffix: home.key === "celo" && cfg.tag ? toDataSuffix(cfg.tag) : undefined,
      } as never);
      sent = hash as Hex;
      t.sent(sent);
      const receipt = await pub.waitForTransactionReceipt({ hash: sent });
      if (receipt.status !== "success") {
        throw new Error("Opening the drive failed on chain. Nothing was created.");
      }
      const created = parseEventLogs({ abi: EARMARK_ABI, logs: receipt.logs, eventName: "DriveCreated" }).find(
        (l) => l.address.toLowerCase() === home.earmark.toLowerCase(),
      );
      const code = created ? driveCode(driveIdOn(home, created.args.id)) : null;
      t.done(
        "Drive created",
        code ? `Drive ${code} is open${home.key === "celo" ? "" : ` on ${home.name}`}. Share its link to collect.` : "It is open. Share its link to collect.",
        sent,
      );
      setShowNew(false);
      await load();
    } catch (e) {
      t.failed(e, "Could not open the drive.", sent);
    } finally {
      setBusy("");
    }
  }

  // The opener signs which bill the drive pays, so nobody else can attach their own number to it.
  async function attach(p: BillDraft & { id: number }) {
    if (!cfg || !account) return;
    setBusy("Sign to attach the bill");
    toast.loading("Attaching the bill", { id: "attach", description: "Sign in your wallet. It costs nothing." });
    const signature = await walletFor(cfg, account).signMessage({ account, message: p.quote.sign.replace("{id}", String(p.id)) });
    await attachBill({ ...p.choice, driveId: p.id, number: p.quote.number, coin: p.quote.coin, signature });
    setUnattached(null);
    toast.success("Bill drive ready", { id: "attach", description: `Drive ${driveCode(p.id)} pays the bill when it fills.` });
    navigate(`/d/${driveCode(p.id)}`);
  }

  async function createBillDrive(b: BillDraft) {
    if (!cfg || !account) return;
    if (b.quote.payee.toLowerCase() !== cfg.agent.toLowerCase()) return void notify.error("That price did not come from Earmark. Reload and try again.");
    setBusy("Opening the bill drive");
    const t = notify.tx(`Opening "${b.quote.label}"`, cfg.explorer);
    let sent: Hex | undefined;
    let opened = false;
    try {
      const wallet = walletFor(cfg, account);
      const pub = publicFor(cfg);
      const hash = await wallet.writeContract({
        address: cfg.earmark,
        abi: EARMARK_ABI,
        functionName: "createDrive",
        args: [b.quote.token, b.quote.payee, BigInt(b.quote.target), 0n, b.quote.label],
        chain: chainFor(cfg),
        dataSuffix: cfg.tag ? toDataSuffix(cfg.tag) : undefined,
      } as never);
      sent = hash as Hex;
      t.sent(sent);
      const receipt = await pub.waitForTransactionReceipt({ hash: sent });
      if (receipt.status !== "success") throw new Error("Opening the drive failed on chain. Nothing was created.");
      const created = parseEventLogs({ abi: EARMARK_ABI, logs: receipt.logs, eventName: "DriveCreated" }).find(
        (l) => l.address.toLowerCase() === cfg.earmark.toLowerCase(),
      );
      if (!created) throw new Error("The drive opened but Earmark could not read its number. Refresh the list.");
      const pending = { ...b, id: Number(created.args.id) };
      opened = true;
      t.done("Drive created", `Drive ${driveCode(pending.id)} is open. One more signature attaches the bill.`, sent);
      setUnattached(pending);
      setShowNew(false);
      await attach(pending);
    } catch (e) {
      // Once the drive exists, what failed is attaching the bill, and that toast says so.
      if (opened) toast.error(friendlyError(e, "Could not attach the bill."), { id: "attach" });
      else t.failed(e, "Could not open the bill drive.", sent);
    } finally {
      setBusy("");
    }
  }

  // The opener signs what the drive buys, so nobody else can point it at their own phone or card.
  async function attachShop(p: ShopDraft & { id: number }) {
    if (!cfg || !account) return;
    const home = chains.find((c) => c.key === p.quote.chain);
    if (!home) return;
    setBusy("Sign to say what it buys");
    toast.loading("Saying what the drive buys", { id: "attach", description: "Sign in your wallet. It costs nothing." });
    const signature = await walletOn(home, account).signMessage({ account, message: p.quote.sign.replace("{id}", String(p.id)) });
    await attachPurchase({ driveId: p.id, product: p.product, value: p.value, phone: p.phone, signature });
    setUnattachedShop(null);
    toast.success("Purchase drive ready", { id: "attach", description: `Drive ${driveCode(p.id)} buys it when it fills.` });
    navigate(`/d/${driveCode(p.id)}`);
  }

  async function createShopDrive(b: ShopDraft) {
    if (!cfg || !account) return;
    if (b.quote.payee.toLowerCase() !== cfg.agent.toLowerCase()) return void notify.error("That price did not come from Earmark. Reload and try again.");
    const home = chains.find((c) => c.key === b.quote.chain);
    if (!home) return void notify.error("Earmark is not live on that chain any more. Reload and try again.");
    setBusy("Opening the drive");
    const t = notify.tx(`Opening "${b.quote.label}"`, home.explorer);
    let sent: Hex | undefined;
    let opened = false;
    try {
      await ensureChain({ chainId: home.id, rpcUrl: home.rpcUrl, explorer: home.explorer, name: home.name, native: home.native });
      const wallet = walletOn(home, account);
      const pub = publicOn(home);
      const hash = await wallet.writeContract({
        address: home.earmark,
        abi: EARMARK_ABI,
        functionName: "createDrive",
        args: [b.quote.token, b.quote.payee, BigInt(b.quote.target), 0n, b.quote.label],
        chain: viemChain(home),
        dataSuffix: home.key === "celo" && cfg.tag ? toDataSuffix(cfg.tag) : undefined,
      } as never);
      sent = hash as Hex;
      t.sent(sent);
      const receipt = await pub.waitForTransactionReceipt({ hash: sent });
      if (receipt.status !== "success") throw new Error("Opening the drive failed on chain. Nothing was created.");
      const created = parseEventLogs({ abi: EARMARK_ABI, logs: receipt.logs, eventName: "DriveCreated" }).find(
        (l) => l.address.toLowerCase() === home.earmark.toLowerCase(),
      );
      if (!created) throw new Error("The drive opened but Earmark could not read its number. Refresh the list.");
      const pending = { ...b, id: driveIdOn(home, created.args.id) };
      opened = true;
      t.done("Drive created", `Drive ${driveCode(pending.id)} is open. One more signature says what it buys.`, sent);
      setUnattachedShop(pending);
      setShowNew(false);
      await attachShop(pending);
    } catch (e) {
      if (opened) toast.error(friendlyError(e, "Could not say what the drive buys."), { id: "attach" });
      else t.failed(e, "Could not open the drive.", sent);
    } finally {
      setBusy("");
    }
  }

  async function retryAttachShop() {
    if (!unattachedShop) return;
    try {
      await attachShop(unattachedShop);
    } catch (e) {
      toast.error(friendlyError(e, "Could not say what the drive buys."), { id: "attach" });
    } finally {
      setBusy("");
    }
  }

  async function retryAttach() {
    if (!unattached) return;
    try {
      await attach(unattached);
    } catch (e) {
      toast.error(friendlyError(e, "Could not attach the bill."), { id: "attach" });
    } finally {
      setBusy("");
    }
  }

  return (
    <Shell>
      <main className="mx-auto max-w-3xl px-5 pb-20">
        <div className="flex flex-wrap items-end justify-between gap-4 pt-8">
          <div>
            <h1 className="font-display text-4xl tracking-tight">Drives</h1>
            <p className="mt-1 max-w-md text-sm" style={{ color: "var(--text-muted)" }}>
              Drives you opened. Everyone else pays through the link you send them.
            </p>
          </div>
          {account ? (
            <div className="flex items-center gap-3">
              <span className="surface rounded-full px-3 py-1.5 font-mono text-xs">{short(account)}</span>
              <button
                onClick={() => setShowNew(true)}
                className="pressable inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold"
                style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
              >
                <Plus className="h-4 w-4" /> New drive
              </button>
            </div>
          ) : (
            <animated.button
              {...connectBtn.bind}
              onClick={onConnect}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold"
              style={{ ...connectBtn.style, background: "var(--brand)", color: "var(--brand-ink)" }}
            >
              <Wallet className="h-4 w-4" /> Connect wallet
            </animated.button>
          )}
        </div>

        {/* What is in progress shows as a toast, which follows the transaction to its end. */}
        {error && (
          <p role="alert" className="mt-4 text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        {unattached && !busy && (
          <div className="surface mt-4 rounded-2xl p-4 text-sm">
            <p>
              Drive {driveCode(unattached.id)} is open, but its bill is not attached yet, so nobody should pay into it until it is.
            </p>
            <button
              onClick={retryAttach}
              className="pressable mt-3 rounded-xl px-4 py-2 font-semibold"
              style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
            >
              Sign to attach the bill
            </button>
          </div>
        )}

        {unattachedShop && !busy && (
          <div className="surface mt-4 rounded-2xl p-4 text-sm">
            <p>
              Drive {driveCode(unattachedShop.id)} is open, but what it buys is not signed for yet, so nobody should pay into it until it is.
            </p>
            <button
              onClick={retryAttachShop}
              className="pressable mt-3 rounded-xl px-4 py-2 font-semibold"
              style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
            >
              Sign to say what it buys
            </button>
          </div>
        )}

        <AnimatePresence>
          {showNew && cfg && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
              className="overflow-hidden"
            >
              <NewPanel cfg={cfg} onCancel={() => setShowNew(false)} onSubmit={createDrive} onBill={createBillDrive} onShop={createShopDrive} />
            </motion.div>
          )}
        </AnimatePresence>

        {!account && (
          <div className="mt-8 grid overflow-hidden rounded-[1.75rem] md:grid-cols-[1.1fr_1fr]" style={{ background: "var(--bg-sunken)" }}>
            <img
              src="/images/house-chat.webp"
              alt="Friends on a couch, sorting out a shared bill"
              decoding="async"
              className="h-52 w-full object-cover md:h-full md:min-h-[17rem]"
            />
            <ul className="grid content-center gap-5 p-6 md:p-8">
              {(
                [
                  [Wallet, "Connect a wallet", "See and open your drives"],
                  [Zap, "Pay a bill together", "Nigerian light, airtime, or airtime abroad"],
                  [Link2, "Got a link?", "Paste it below and pay your share"],
                ] as const
              ).map(([Icon, title, line]) => (
                <li key={title} className="flex items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="leading-tight">
                    <span className="block font-semibold">{title}</span>
                    <span className="block text-sm" style={{ color: "var(--text-muted)" }}>
                      {line}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <OpenLink />

        {account && loading && (
          <p className="mt-10 flex items-center gap-2 text-sm" style={{ color: "var(--text-muted)" }}>
            <Loader2 className="h-4 w-4 animate-spin" /> Reading your drives
          </p>
        )}

        {account && !loading && (
          <>
            <section className="mt-10">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  Open{" "}
                  <span className="font-normal tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {mineOpen.length}
                  </span>
                </h2>
                <button
                  onClick={load}
                  disabled={loading}
                  className="pressable inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs"
                  style={{ color: "var(--text-muted)" }}
                >
                  <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Refresh
                </button>
              </div>
              {mineOpen.length === 0 ? (
                <p className="surface mt-3 rounded-2xl p-6 text-sm" style={{ color: "var(--text-muted)" }}>
                  Nothing open in this wallet. Start one here, or in Telegram with /new.
                </p>
              ) : (
                <div className="mt-3 grid gap-3">
                  {mineOpen.map((d) => (
                    <DriveRow key={d.id} d={d} mine onClose={closeDrive} agent={cfg?.agent} chain={chainOfId(d.id)} />
                  ))}
                </div>
              )}
            </section>

            {payingMe.length > 0 && (
              <section className="mt-10">
                <h2 className="text-sm font-semibold">
                  Paying this wallet{" "}
                  <span className="font-normal tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {payingMe.length}
                  </span>
                </h2>
                <div className="mt-3 grid gap-3">
                  {payingMe.map((d) => (
                    <DriveRow key={d.id} d={d} mine={false} onClose={closeDrive} agent={cfg?.agent} chain={chainOfId(d.id)} />
                  ))}
                </div>
              </section>
            )}

            {finished.length > 0 && (
              <section className="mt-10">
                <button
                  onClick={() => setShowClosed((v) => !v)}
                  aria-expanded={showClosed}
                  className="pressable inline-flex items-center gap-1.5 rounded-lg text-sm font-semibold"
                >
                  Finished{" "}
                  <span className="font-normal tabular-nums" style={{ color: "var(--text-muted)" }}>
                    {finished.length}
                  </span>
                  <ChevronDown
                    className="h-4 w-4 transition-transform duration-200"
                    style={{ color: "var(--text-muted)", transform: showClosed ? "rotate(180deg)" : "none" }}
                  />
                </button>
                {showClosed && (
                  <div className="mt-3 grid gap-3">
                    {finished.map((d) => (
                      <DriveRow key={d.id} d={d} mine onClose={closeDrive} agent={cfg?.agent} chain={chainOfId(d.id)} />
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </Shell>
  );
}


function OpenLink() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [bad, setBad] = useState(false);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const id = parseDriveRef(value);
    if (!id) {
      setBad(true);
      return;
    }
    navigate(`/d/${driveCode(id)}`);
  }

  return (
    <form onSubmit={onSubmit} className="mt-6">
      <label htmlFor="pay-link" className="text-sm font-semibold">
        Have a link?
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <div className="min-w-0 flex-1">
          <input
            id="pay-link"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setBad(false);
            }}
            placeholder="Paste a pay link, or a drive number"
            className="field"
            autoComplete="off"
          />
        </div>
        <button
          type="submit"
          className="pressable rounded-xl px-4 py-2.5 text-sm font-semibold"
          style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
        >
          Open
        </button>
      </div>
      {bad && (
        <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          Paste a pay link, or the drive number from it.
        </p>
      )}
    </form>
  );
}

function NewPanel({
  cfg,
  onCancel,
  onSubmit,
  onBill,
  onShop,
}: {
  cfg: Config;
  onCancel: () => void;
  onSubmit: (f: { amount: string; symbol: string; destination: string; label: string; deadline: string; chain: string }) => void;
  onBill: (b: BillDraft) => void;
  onShop: (b: ShopDraft) => void;
}) {
  const [kind, setKind] = useState<"address" | "bill" | "shop">("address");
  return (
    <div className="surface mt-6 rounded-2xl p-6">
      <div className="flex items-center justify-between gap-3">
        <div role="tablist" aria-label="Kind of drive" className="inline-flex rounded-xl p-1" style={{ background: "var(--bg-sunken)" }}>
          {(
            [
              ["address", "Pay an address"],
              ["bill", "Pay a bill"],
              ["shop", "Buy something"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className="pressable rounded-lg px-3 py-1.5 text-sm font-medium"
              style={kind === k ? { background: "var(--bg-raised)", color: "var(--text)", boxShadow: "0 1px 2px rgb(0 0 0 / 0.08)" } : { color: "var(--text-muted)" }}
            >
              {label}
            </button>
          ))}
        </div>
        <button onClick={onCancel} aria-label="Cancel" className="pressable -m-2 rounded-full p-2">
          <X className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
        </button>
      </div>
      {kind === "address" ? (
        <NewDriveForm cfg={cfg} onSubmit={onSubmit} />
      ) : kind === "shop" ? (
        <ShopDriveForm cfg={cfg} onSubmit={onShop} />
      ) : (
        <>
          {chainsOf(cfg).length > 1 && (
            <p className="mt-4 flex items-center gap-1.5 text-sm" style={{ color: "var(--text-muted)" }}>
              <ChainMark chain={chainsOf(cfg)[0]} size={16} /> Bills are paid on Celo, so a bill drive opens there.
            </p>
          )}
          <BillDriveForm onSubmit={onBill} />
        </>
      )}
    </div>
  );
}

function NewDriveForm({
  cfg,
  onSubmit,
}: {
  cfg: Config;
  onSubmit: (f: { amount: string; symbol: string; destination: string; label: string; deadline: string; chain: string }) => void;
}) {
  const chains = chainsOf(cfg);
  const [chainKey, setChainKey] = useState(chains[0].key);
  const home = chains.find((c) => c.key === chainKey) ?? chains[0];
  const symbols = Object.values(home.tokens ?? cfg.tokens).map((t) => t.symbol);
  const [amount, setAmount] = useState("");
  const [symbol, setSymbol] = useState(symbols[0] ?? "USDT");
  // A coin picked on one network may not exist on the next: fall back to that network's first.
  const pickChain = (key: string) => {
    setChainKey(key);
    const next = chains.find((c) => c.key === key);
    const list = Object.values(next?.tokens ?? {}).map((t) => t.symbol);
    if (!list.includes(symbol)) setSymbol(list[0] ?? "USDC");
  };
  const [destination, setDestination] = useState("");
  const [label, setLabel] = useState("");
  const [deadline, setDeadline] = useState("");

  return (
    <>
      {chains.length > 1 && <ChainChoice chains={chains} value={home.key} onChange={pickChain} />}

      <p className="mt-4 text-sm" style={{ color: "var(--text-muted)" }}>
        The destination is locked for the life of the drive. Paste the school, landlord or vendor wallet.
      </p>

      <div className="mt-4 grid gap-3">
        <input
          className="field tabular-nums"
          inputMode="decimal"
          aria-label="Amount"
          placeholder="450"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <CoinPicker symbols={symbols} value={symbol} onChange={setSymbol} label="The drive collects" />
        <input
          className="field"
          placeholder="Destination address, 0x…"
          aria-label="Destination address"
          spellCheck={false}
          autoComplete="off"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
        <input
          className="field"
          placeholder="What is it for? Term 1 fees for Chioma"
          aria-label="What the drive is for"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <label className="grid gap-1 text-sm" style={{ color: "var(--text-muted)" }}>
          Closes on <span className="font-normal">(optional, the drive stops accepting payments after this day)</span>
          <input
            className="field tabular-nums"
            type="date"
            min={new Date().toISOString().slice(0, 10)}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </label>
        <button
          onClick={() => onSubmit({ amount, symbol, destination, label, deadline, chain: home.key })}
          className="pressable rounded-xl py-3 text-[15px] font-semibold"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          {home.key === "celo" ? "Open drive" : `Open drive on ${home.name}`}
        </button>
      </div>
    </>
  );
}

/**
 * Which network the drive runs on. Everyone pays on the network it opens on, so each option says
 * what it holds; Celo is the only one with every coin and bills.
 */
function ChainChoice({
  chains,
  value,
  onChange,
  describe,
  hint = "Everyone pays on the network you pick. Choose the one the group's wallets already use.",
}: {
  chains: ChainInfo[];
  value: string;
  onChange: (key: string) => void;
  describe?: (c: ChainInfo) => string;
  hint?: string;
}) {
  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-semibold">Network</legend>
      <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
        {hint}
      </p>
      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]">
        {chains.map((c) => {
          const on = c.key === value;
          const coins = describe ? describe(c) : c.key === "celo" ? "Every coin, bills" : Object.values(c.tokens ?? {}).map((t) => coinName(t.symbol)).join(", ");
          return (
            <label
              key={c.key}
              className="pressable relative flex cursor-pointer items-start gap-2.5 rounded-xl p-3 text-left has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--accent)]"
              style={
                on
                  ? { background: "var(--accent-soft)", boxShadow: "inset 0 0 0 1.5px var(--accent)" }
                  : { background: "var(--bg)", boxShadow: "inset 0 0 0 1px var(--line)" }
              }
            >
              <input type="radio" name="chain" value={c.key} checked={on} onChange={() => onChange(c.key)} className="sr-only" />
              <ChainMark chain={c} size={22} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold leading-tight">{c.name}</span>
                <span className="mt-0.5 block text-xs leading-snug" style={{ color: "var(--text-muted)" }}>
                  {coins}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const PRESETS = { AIRTIME: [100, 200, 500, 1000, 2000, 5000], ELECTRICITY: [2000, 5000, 10000, 20000, 50000] };

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  wide = false,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  wide?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={wide ? "grid grid-cols-1 gap-1 rounded-xl p-1 sm:grid-cols-3" : "inline-flex flex-wrap rounded-xl p-1"}
      style={{ background: "var(--bg-sunken)" }}
    >
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className="pressable rounded-lg px-3 py-1.5 text-sm font-medium"
          style={value === v ? { background: "var(--bg-raised)", color: "var(--text)", boxShadow: "0 1px 2px rgb(0 0 0 / 0.08)" } : { color: "var(--text-muted)" }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

type BillKind = "ELECTRICITY" | "AIRTIME" | "ABROAD";

// Listed first: the countries whose money Earmark can take, as wARS and wBRL through Ripio.
const FIRST = ["AR", "BR", "MX", "CO"];

function BillDriveForm({ onSubmit }: { onSubmit: (b: BillDraft) => void }) {
  const [providers, setProviders] = useState<BillProvider[]>([]);
  const [category, setCategory] = useState<BillKind>("ELECTRICITY");
  const [provider, setProvider] = useState("");
  const [number, setNumber] = useState("");
  const [naira, setNaira] = useState("");
  const [coin, setCoin] = useState<"USAT" | "USDT">("USAT");
  const [quote, setQuote] = useState<BillQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  // Abroad: AbaPay's live catalogue, one level at a time.
  const [countries, setCountries] = useState<IntlCountry[]>([]);
  const [country, setCountry] = useState("AR");
  const [operators, setOperators] = useState<IntlOperator[]>([]);
  const [operator, setOperator] = useState("");
  const [plans, setPlans] = useState<IntlPlan[]>([]);
  const [plan, setPlan] = useState("");
  const abroad = category === "ABROAD";

  useEffect(() => {
    getBillProviders()
      .then(setProviders)
      .catch(() => setQuoteError("Could not load the providers. Refresh to try again."));
  }, []);

  useEffect(() => {
    if (!abroad || countries.length) return;
    getIntlCountries()
      .then(setCountries)
      .catch(() => setQuoteError("Could not load the countries. Refresh to try again."));
  }, [abroad]);

  useEffect(() => {
    if (!abroad || !country) return;
    setOperators([]);
    setOperator("");
    getIntlOperators(country)
      .then((o) => {
        setOperators(o);
        setOperator(o[0]?.id ?? "");
      })
      .catch(() => setQuoteError("Could not load that country's networks."));
  }, [abroad, country]);

  useEffect(() => {
    if (!abroad || !operator) return;
    setPlans([]);
    setPlan("");
    getIntlPlans(operator)
      .then((p) => {
        setPlans(p);
        setPlan(p[0]?.code ?? "");
      })
      .catch(() => setQuoteError("Could not load that network's top-ups."));
  }, [abroad, operator]);

  const list = providers.filter((p) => p.category === category);
  useEffect(() => {
    if (!abroad && !list.some((p) => p.key === provider)) setProvider(list[0]?.key ?? "");
  }, [category, providers]);

  const choice: BillChoice | null = abroad
    ? country && operator && plan
      ? { country, operator, plan }
      : null
    : provider && Number.isInteger(Number(naira)) && Number(naira) >= 100
      ? { provider, naira: Number(naira) }
      : null;
  const choiceKey = JSON.stringify(choice);

  // A live price from AbaPay once the bill is complete enough to price.
  useEffect(() => {
    setQuote(null);
    setQuoteError("");
    if (!choice || number.replace(/\D/g, "").length < 6) return;
    let live = true;
    const t = setTimeout(() => {
      getBillQuote({ ...choice, number, coin })
        .then((q) => live && setQuote(q))
        .catch((e: Error) => live && setQuoteError(e.message));
    }, 450);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [choiceKey, number, coin]);

  const here = countries.find((c) => c.code === country);
  const what = category === "ELECTRICITY" ? "Prepaid meter number" : "Phone number to top up";
  const chosenLabel = abroad ? operators.find((o) => o.id === operator)?.name : list.find((p) => p.key === provider)?.label;
  const shortName = (name: string) => (here && name.startsWith(`${here.name} `) ? name.slice(here.name.length + 1) : name);

  return (
    <>
      <p className="mt-4 text-sm" style={{ color: "var(--text-muted)" }}>
        The pool sits in Earmark's wallet until the drive is full. Then the provider is paid, and anything unused comes back.
      </p>
      <div className="mt-4 grid gap-3">
        <Segmented
          wide
          label="Kind of bill"
          value={category}
          options={[
            ["ELECTRICITY", "Electricity"],
            ["AIRTIME", "Airtime"],
            ["ABROAD", "Abroad"],
          ]}
          onChange={(v) => {
            setCategory(v);
            setNumber("");
            setCoin(v === "ABROAD" ? "USDT" : "USAT");
          }}
        />

        {abroad ? (
          <>
            <select className="field" aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>
              <optgroup label="Where Ripio ramps pesos and reais">
                {countries
                  .filter((c) => FIRST.includes(c.code))
                  .sort((a, b) => FIRST.indexOf(a.code) - FIRST.indexOf(b.code))
                  .map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Everywhere else">
                {countries
                  .filter((c) => !FIRST.includes(c.code))
                  .map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            </select>
            <select className="field" aria-label="Network" value={operator} onChange={(e) => setOperator(e.target.value)} disabled={!operators.length}>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {shortName(o.name)}
                </option>
              ))}
            </select>
            <div className="field flex items-center gap-2 py-0">
              <span className="tabular-nums" style={{ color: "var(--text-muted)" }}>
                +{here?.prefix ?? ""}
              </span>
              <input
                className="w-full bg-transparent py-3 tabular-nums outline-none"
                inputMode="tel"
                aria-label="Phone number to top up"
                placeholder={`${here?.name ?? "Phone"} number`}
                autoComplete="off"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {plans.slice(0, 9).map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => setPlan(p.code)}
                  className="pressable rounded-full px-3 py-1 text-sm tabular-nums"
                  style={plan === p.code ? { background: "var(--accent)", color: "var(--accent-ink)" } : { border: "1px solid var(--line)" }}
                >
                  {Number(p.amount).toLocaleString("en-US", { maximumFractionDigits: 2 })} {p.currency}
                </button>
              ))}
              {operator && !plans.length && (
                <span className="text-sm" style={{ color: "var(--text-muted)" }}>
                  Loading top-ups…
                </span>
              )}
            </div>
          </>
        ) : (
          <>
            <select className="field" aria-label="Provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
              {list.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              className="field tabular-nums"
              inputMode="numeric"
              aria-label={what}
              placeholder={category === "ELECTRICITY" ? "Meter number, e.g. 45012345678" : "Phone number, e.g. 08031234567"}
              autoComplete="off"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
            <div>
              <div className="field flex items-center gap-2 py-0">
                <span style={{ color: "var(--text-muted)" }}>₦</span>
                <input
                  className="w-full bg-transparent py-3 tabular-nums outline-none"
                  inputMode="numeric"
                  aria-label="Amount in naira"
                  placeholder="Amount in naira"
                  value={naira}
                  onChange={(e) => setNaira(e.target.value.replace(/[^\d]/g, ""))}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {PRESETS[category as "ELECTRICITY" | "AIRTIME"].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setNaira(String(n))}
                    className="pressable rounded-full px-3 py-1 text-sm tabular-nums"
                    style={Number(naira) === n ? { background: "var(--accent)", color: "var(--accent-ink)" } : { border: "1px solid var(--line)" }}
                  >
                    ₦{n.toLocaleString("en-US")}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        <div>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            The drive collects
          </p>
          <div className="mt-2">
            <Segmented
              label="Coin the drive collects"
              value={coin}
              options={[
                ["USAT", "USA₮"],
                ["USDT", "USD₮"],
              ]}
              onChange={setCoin}
            />
          </div>
          <p className="mt-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
            {coin === "USDT"
              ? "People can also pay in USDC, USA₮, Argentine pesos, reais, Colombian pesos, naira or rupiah. Earmark swaps it on Textile FX."
              : "Everyone pays in USA₮. Pick USD₮ if someone will pay in another coin."}
          </p>
        </div>

        <div className="rounded-xl p-3 text-sm leading-relaxed" style={{ background: "var(--accent-soft)" }}>
          {quote ? (
            <p>
              Collects{" "}
              <strong className="tabular-nums">
                {Number(quote.targetHuman).toLocaleString("en-US", { maximumFractionDigits: 4 })} {coinName(quote.coin)}
              </strong>{" "}
              for {quote.amountLabel}
              {chosenLabel ? ` of ${chosenLabel}` : ""}. Price plus 2%. Unused money comes back.
            </p>
          ) : (
            <p style={{ color: quoteError ? "var(--danger)" : "var(--text-muted)" }}>
              {quoteError || "Fill in the bill to see what the drive will collect."}
            </p>
          )}
        </div>

        <button
          disabled={!quote || !choice}
          onClick={() => quote && choice && onSubmit({ quote, choice })}
          className="pressable rounded-xl py-3 text-[15px] font-semibold disabled:opacity-50"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          Open bill drive
        </button>
      </div>
    </>
  );
}

// --- Buy something together through Bitrefill ----------------------------------------------------

const SHOP_FIRST: Record<ShopKind, string[]> = {
  topup: ["NG", "GH", "KE", "ZA", "US", "GB", "IN", "PH"],
  gift: ["NG", "US", "GB", "CA", "DE", "ZA", "GH", "KE"],
};
const REGION = new Intl.DisplayNames(["en"], { type: "region" });
const countryLabel = (code: string) => REGION.of(code) ?? code;
const ALL_COUNTRIES = (() => {
  const out: string[] = [];
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const a of A) for (const b of A) {
    const code = a + b;
    const name = REGION.of(code);
    // Only real, current countries: a code Intl cannot name comes back unchanged.
    if (name && name !== code && !/^(EU|EZ|UN|QO|XA|XB|ZZ|UK)$/.test(code)) out.push(code);
  }
  return out.sort((x, y) => countryLabel(x).localeCompare(countryLabel(y)));
})();
/** Bitrefill takes USDC on these chains; anything else is bridged to Base first. Mirrors agent/src/topups.ts. */
const PAID_DIRECTLY = new Set(["base", "arbitrum", "polygon"]);
const face = (value: number, currency: string) => {
  const n = value.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return currency === "NGN" ? `₦${n}` : currency === "USD" ? `$${n}` : currency === "GBP" ? `£${n}` : currency === "EUR" ? `€${n}` : `${n} ${currency}`;
};

function ShopDriveForm({ cfg, onSubmit }: { cfg: Config; onSubmit: (b: ShopDraft) => void }) {
  const chains = chainsOf(cfg);
  const [kind, setKind] = useState<ShopKind>("topup");
  const [country, setCountry] = useState("NG");
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [productId, setProductId] = useState("");
  const [phone, setPhone] = useState("");
  const [value, setValue] = useState("");
  const [chainKey, setChainKey] = useState(chains.find((c) => c.key === "base")?.key ?? chains[0].key);
  const [quote, setQuote] = useState<ShopQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [pricing, setPricing] = useState(false);

  useEffect(() => {
    let live = true;
    setItems(null);
    setLoadError("");
    setProductId("");
    getShopCatalogue(country)
      .then((r) => live && setItems(r.items))
      .catch((e: Error) => live && setLoadError(e.message || "Could not load what Bitrefill sells there."));
    return () => {
      live = false;
    };
  }, [country]);

  const mine = useMemo(() => (items ?? []).filter((i) => i.kind === kind), [items, kind]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? mine.filter((i) => i.name.toLowerCase().includes(q) || i.categories.some((c) => c.includes(q))) : mine;
  }, [mine, search]);
  const item = mine.find((i) => i.id === productId) ?? null;

  // Pick the first network for a top-up, so the form is never one empty select away from a price.
  useEffect(() => {
    if (kind === "topup" && mine.length && !mine.some((i) => i.id === productId)) setProductId(mine[0].id);
    if (kind === "gift" && productId && !mine.some((i) => i.id === productId)) setProductId("");
  }, [kind, mine]);
  useEffect(() => setValue(""), [productId]);

  const amount = Number(value);
  const valueOk = !!item && Number.isFinite(amount) && amount > 0 && (item.packages.some((k) => k.value === amount) || (!!item.range && amount >= item.range.min && amount <= item.range.max));
  const phoneOk = kind === "gift" || phone.replace(/\D/g, "").length >= 7;

  useEffect(() => {
    setQuote(null);
    setQuoteError("");
    if (!item || !valueOk || !phoneOk) return;
    let live = true;
    setPricing(true);
    const t = setTimeout(() => {
      getShopQuote({ product: item.id, value: amount, phone: kind === "topup" ? phone : undefined, chain: chainKey })
        .then((q) => live && setQuote(q))
        .catch((e: Error) => live && setQuoteError(e.message))
        .finally(() => live && setPricing(false));
    }, 450);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [item?.id, amount, valueOk, phone, phoneOk, chainKey]);

  const home = chains.find((c) => c.key === chainKey) ?? chains[0];
  const ready = !!quote && !quote.unavailable && valueOk && phoneOk;

  return (
    <>
      <p className="mt-4 text-sm" style={{ color: "var(--text-muted)" }}>
        Airtime and data in 150+ countries, or a gift card for a shop. The pool waits in Earmark's wallet on the chain you pick; when it is full, Earmark buys it from Bitrefill and sends back anything unused.
      </p>
      <div className="mt-4 grid gap-3">
        <Segmented
          label="What are you buying?"
          value={kind}
          options={[
            ["topup", "Airtime or data"],
            ["gift", "Gift card"],
          ]}
          onChange={(k) => {
            setKind(k);
            setSearch("");
          }}
        />

        <select className="field" aria-label="Country" value={country} onChange={(e) => setCountry(e.target.value)}>
          <optgroup label="Popular">
            {SHOP_FIRST[kind].map((c) => (
              <option key={c} value={c}>
                {countryLabel(c)}
              </option>
            ))}
          </optgroup>
          <optgroup label="Every country">
            {ALL_COUNTRIES.filter((c) => !SHOP_FIRST[kind].includes(c)).map((c) => (
              <option key={c} value={c}>
                {countryLabel(c)}
              </option>
            ))}
          </optgroup>
        </select>

        {loadError ? (
          <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
            {loadError}
          </p>
        ) : items === null ? (
          <p className="flex items-center gap-2 text-sm" style={{ color: "var(--text-muted)" }}>
            <Loader2 className="h-4 w-4 animate-spin" /> Loading what Bitrefill sells in {countryLabel(country)}…
          </p>
        ) : !mine.length ? (
          <p className="rounded-xl p-3 text-sm" style={{ background: "var(--bg-sunken)", color: "var(--text-muted)" }}>
            Bitrefill sells no {kind === "topup" ? "airtime" : "gift cards"} in {countryLabel(country)} right now. Try another country.
          </p>
        ) : kind === "topup" ? (
          <select className="field" aria-label="Network" value={productId} onChange={(e) => setProductId(e.target.value)}>
            {mine.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        ) : (
          <div>
            <div className="field flex items-center gap-2 py-0">
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} aria-hidden />
              <input
                className="w-full bg-transparent py-3 outline-none"
                aria-label="Search gift cards"
                placeholder={`Search ${mine.length} gift cards: Uber, food, Bolt…`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="mt-2 grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3" role="radiogroup" aria-label="Gift card">
              {shown.slice(0, 48).map((i) => {
                const on = i.id === productId;
                return (
                  <button
                    key={i.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setProductId(i.id)}
                    className="pressable truncate rounded-lg px-3 py-2 text-left text-sm"
                    style={on ? { background: "var(--accent)", color: "var(--accent-ink)", fontWeight: 600 } : { border: "1px solid var(--line)" }}
                    title={i.name}
                  >
                    {i.brand}
                  </button>
                );
              })}
              {!shown.length && (
                <p className="col-span-full text-sm" style={{ color: "var(--text-muted)" }}>
                  Nothing matches “{search}”.
                </p>
              )}
            </div>
            {shown.length > 48 && (
              <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                Showing 48 of {shown.length}. Search to find the rest.
              </p>
            )}
          </div>
        )}

        {item && kind === "topup" && (
          <input
            className="field tabular-nums"
            inputMode="tel"
            aria-label="Phone number to top up"
            placeholder={`Phone number in ${countryLabel(country)}, e.g. ${country === "NG" ? "0803 123 4567" : "+… with the country code"}`}
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        )}

        {item && (
          <div>
            {item.range && (
              <div className="field flex items-center gap-2 py-0">
                <span className="shrink-0 text-sm tabular-nums" style={{ color: "var(--text-muted)" }}>
                  {item.currency}
                </span>
                <input
                  className="w-full bg-transparent py-3 tabular-nums outline-none"
                  inputMode="decimal"
                  aria-label={`Amount in ${item.currency}`}
                  placeholder={`${face(item.range.min, item.currency)} to ${face(item.range.max, item.currency)}`}
                  value={value}
                  onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))}
                />
              </div>
            )}
            {item.packages.length > 0 && (
              <div className={`${item.range ? "mt-2 " : ""}flex flex-wrap gap-2`}>
                {item.packages.slice(0, 12).map((k) => (
                  <button
                    key={`${k.value}-${k.label}`}
                    type="button"
                    onClick={() => setValue(String(k.value))}
                    className="pressable rounded-full px-3 py-1 text-sm tabular-nums"
                    style={amount === k.value ? { background: "var(--accent)", color: "var(--accent-ink)" } : { border: "1px solid var(--line)" }}
                  >
                    {Number.isFinite(Number(k.label)) ? face(k.value, item.currency) : k.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <ChainChoice
          chains={chains}
          value={home.key}
          onChange={setChainKey}
          hint="The group pays USDC on the network you pick. Choose the one their wallets already use."
          describe={(c) => (PAID_DIRECTLY.has(c.key) ? "USDC · paid directly" : "USDC · bridged to Base")}
        />

        <div className="rounded-xl p-3 text-sm leading-relaxed" style={{ background: "var(--accent-soft)" }} aria-live="polite">
          {quote ? (
            quote.unavailable ? (
              <p style={{ color: "var(--danger)" }}>{quote.unavailable}</p>
            ) : (
              <p>
                Collects{" "}
                <strong className="tabular-nums">
                  {Number(quote.targetHuman).toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC
                </strong>{" "}
                on {quote.chainName} for {quote.what}
                {quote.phone ? " of airtime" : " as a gift card"}. Bitrefill's price is about ${quote.usd.toFixed(2)}; the rest covers a rate move
                {quote.bridged ? " and the one-second bridge to Base" : ""}, and comes back if unused.
                {quote.kind === "gift" ? " Only you will see the code." : ""}
              </p>
            )
          ) : (
            <p style={{ color: quoteError ? "var(--danger)" : "var(--text-muted)" }}>
              {quoteError || (pricing ? "Getting Bitrefill's price…" : "Pick what to buy to see what the drive will collect.")}
            </p>
          )}
        </div>

        <button
          disabled={!ready}
          onClick={() => quote && item && onSubmit({ quote, product: item.id, value: amount, phone: kind === "topup" ? phone : undefined })}
          className="pressable inline-flex items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-semibold disabled:opacity-50"
          style={{ background: "var(--accent)", color: "var(--accent-ink)" }}
        >
          {kind === "gift" ? <Gift className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
          Open drive on {home.name}
        </button>
      </div>
    </>
  );
}
