import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bot, Loader2, Repeat } from "lucide-react";
import { toast } from "sonner";
import { createWalletClient, custom, getAddress, type Chain } from "viem";
import { friendlyError, notify } from "../lib/notify";
import { ordinal, repeatMessage, setRepeat, startOrder, stopRepeat, stopRepeatMessage, type Drive } from "../lib/api";

const DAYS = [1, 5, 10, 15, 20, 25, 28];

/** The wallet in the browser, after the person agrees to connect it. */
async function wallet(chain: Chain) {
  if (!window.ethereum) throw new Error("Open this page in the wallet that opened the drive.");
  const [raw] = (await window.ethereum.request({ method: "eth_requestAccounts" })) as string[];
  const account = getAddress(raw);
  return { account, client: createWalletClient({ chain, account, transport: custom(window.ethereum) }) };
}

/**
 * Monthly collections on the website. Anyone sees that a drive repeats and is sent to this month's
 * drive. Only the wallet that opened the drive can make it monthly or stop it, by signing a message.
 */
export function RepeatPanel({ drive, chain, onChange }: { drive: Drive; chain: Chain; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(1);
  const [busy, setBusy] = useState(false);
  const r = drive.repeat;

  async function start() {
    setBusy(true);
    try {
      const { account, client } = await wallet(chain);
      const signature = await client.signMessage({ account, message: repeatMessage(drive.id, day) });
      const out = await setRepeat(drive.id, day, signature);
      toast.success("Opens every month", { description: `Next drive on ${out.nextOn}. Share this page: it always leads to this month's drive.` });
      setOpen(false);
      onChange();
    } catch (e) {
      notify.error(e, "Could not make it monthly.");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      const { account, client } = await wallet(chain);
      const signature = await client.signMessage({ account, message: stopRepeatMessage(drive.id) });
      await stopRepeat(drive.id, signature);
      toast.success("Stopped", { description: "No more monthly drives. Drives already open stay open." });
      onChange();
    } catch (e) {
      notify.error(e, "Could not stop it.");
    } finally {
      setBusy(false);
    }
  }

  if (r) {
    const isLatest = r.latest === drive.code;
    return (
      <div className="mt-4 rounded-xl p-4 text-sm leading-relaxed" style={{ border: "1px solid var(--line)", background: "var(--bg-sunken)" }}>
        <p className="flex items-center gap-2 font-semibold">
          <Repeat className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden />
          Opens again on the {ordinal(r.day)} of every month
        </p>
        <p className="mt-1" style={{ color: "var(--text-muted)" }}>
          {r.paused ? "Paused for now." : `Next drive on ${r.nextOn}.`} Same coin, same locked destination, same amount
          {drive.bill ? ", and the bill is priced again each month" : drive.purchase ? ", priced again at Bitrefill each month" : ""}.
        </p>
        {r.note && (
          <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
            Last month could not open: {friendlyError(new Error(r.note))}
          </p>
        )}
        {!isLatest && (
          <Link to={`/d/${r.latest}`} className="mt-2 inline-block font-semibold underline underline-offset-4" style={{ color: "var(--accent)" }}>
            Go to this month's drive
          </Link>
        )}
        {r.orders?.enabled && <AutoPay drive={drive} count={r.orders.count} />}
        {r.setUpOn === "web" && (
          <button
            type="button"
            onClick={stop}
            disabled={busy}
            className="pressable mt-3 block rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
            style={{ border: "1px solid var(--line)", color: "var(--text-muted)" }}
          >
            {busy ? <Loader2 className="inline h-3.5 w-3.5 animate-spin" /> : "I set this up: stop it"}
          </button>
        )}
      </div>
    );
  }

  if (drive.closed) return null;

  return (
    <div className="mt-4 text-sm">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pressable inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold"
          style={{ border: "1px solid var(--line)", color: "var(--text-muted)" }}
        >
          <Repeat className="h-4 w-4" aria-hidden /> I opened this drive: repeat it monthly
        </button>
      ) : (
        <div className="rounded-xl p-4" style={{ border: "1px solid var(--line)" }}>
          <p className="font-semibold">Open this drive again every month</p>
          <p className="mt-1" style={{ color: "var(--text-muted)" }}>
            Rent, a service charge, the electricity. Earmark opens a new drive on the day you pick, with the same coin, destination and amount
            {drive.bill ? ", the bill priced again each month" : drive.purchase ? ", priced again at Bitrefill each month" : ""}. It never pays one: the group pays, as always.
          </p>
          <fieldset className="mt-3">
            <legend className="text-xs" style={{ color: "var(--text-muted)" }}>
              Day of the month
            </legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {DAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={day === d}
                  onClick={() => setDay(d)}
                  className="pressable min-w-11 rounded-lg px-2.5 py-1.5 font-semibold tabular-nums"
                  style={day === d ? { background: "var(--accent)", color: "var(--accent-ink)" } : { border: "1px solid var(--line)" }}
                >
                  {ordinal(d)}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={start}
              disabled={busy}
              className="pressable inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-60"
              style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Sign and repeat
            </button>
            <button type="button" onClick={() => setOpen(false)} className="pressable rounded-lg px-3 py-1.5" style={{ color: "var(--text-muted)" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A member pays their share every month from a wallet of their own. The order's page is where it is set up. */
function AutoPay({ drive, count }: { drive: Drive; count: number }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function go() {
    setBusy(true);
    try {
      const { token } = await startOrder(drive.code, name);
      navigate(`/order/${token}`);
    } catch (e) {
      notify.error(e, "Could not start it.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
      {count > 0 && (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          {count === 1 ? "One member pays" : `${count} members pay`} automatically from their own wallet.
        </p>
      )}
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="pressable mt-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
          style={{ border: "1px solid var(--line)" }}
        >
          <Bot className="h-4 w-4" aria-hidden /> Pay my share automatically every month
        </button>
      ) : (
        <div className="mt-2">
          <p style={{ color: "var(--text-muted)" }}>
            From a wallet of your own, behind a passkey. You choose the amount, the wallet caps what can leave it each month, and you can stop it any
            time. In a Telegram group, tap 🤖 in /monthly instead, so it counts as your share.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name, as the group knows you"
              className="rounded-lg px-3 py-1.5"
              style={{ border: "1px solid var(--line)", background: "var(--bg)" }}
            />
            <button
              type="button"
              onClick={go}
              disabled={busy || name.trim().length < 2}
              className="pressable inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-60"
              style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Set it up
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
