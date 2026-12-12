import { useEffect, useId, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Bot,
  ChevronDown,
  Code2,
  FlaskConical,
  Gift,
  KeyRound,
  Globe2,
  GraduationCap,
  Home,
  ImageIcon,
  Lock,
  MessagesSquare,
  Repeat,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Trophy,
  Users,
  Webhook,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";
import { Shell } from "../components/Shell";
import { FlowDiagram } from "../components/FlowDiagram";
import { Counter } from "../components/Counter";
import { ChainMark, ChainStack } from "../components/ChainMark";
import { getConfig, getStats, publicOrigin, type ChainInfo, type Stats } from "../lib/api";
import { driveCode } from "../lib/driveCode";

gsap.registerPlugin(ScrollTrigger);

const AGENT_ID = 9806;
const CONTRACT = "0x93316de31b4f891c56cf3b65a3f96aa6b04192ae";
// Celo's own winners posts. Agents at Work, September 2026, and Open Rails, November 2026.
const AWARD_URL = "https://x.com/celo/status/2103473354309337550";
const OPEN_RAILS_URL = "https://x.com/celo/status/2121241718356140237";
const SOURCE_URL = "https://repo.sourcify.dev/42220/0x93316DE31b4f891C56cf3b65A3f96AA6b04192Ae";
const BOT_URL = "https://t.me/Earmarked_bot";
const ISSUES_URL = "https://github.com/AustinChris1/Earmark/issues";
const EASE = [0.22, 1, 0.36, 1] as const;

// What a drive can pay, each with the photograph that says it faster than a sentence.
const BILLS: { img: string; alt: string; icon: LucideIcon; title: string; line: string }[] = [
  { img: "/images/compound.webp", alt: "A house with washing drying out front", icon: Home, title: "Rent", line: "Locked to the landlord's wallet" },
  { img: "/images/meter.webp", alt: "A prepaid electricity meter on a wall", icon: Zap, title: "Light", line: "Earmark pays the meter itself" },
  { img: "/images/school.webp", alt: "Two smiling schoolboys in uniform", icon: GraduationCap, title: "School fees", line: "Straight to the school" },
  { img: "/images/buenos-aires.webp", alt: "A street in Buenos Aires with a fruit stand", icon: Globe2, title: "Airtime abroad", line: "A phone in 140+ countries" },
];

const STEPS: { icon: LucideIcon; title: string; line: string }[] = [
  { icon: MessagesSquare, title: "Name the bill", line: "In your group chat, or on the web" },
  { icon: Users, title: "Everyone pays", line: "From a link, in the wallet they already use" },
  { icon: Lock, title: "It lands there", line: "At the locked address, and only there" },
];

// Each coin a share can be paid in, shown as the money people actually hold.
const COINS: { img: string; coin: string; money: string; where: string }[] = [
  { img: "/flags/ng.svg", coin: "cNGN", money: "Naira", where: "Nigeria" },
  { img: "/flags/ar.svg", coin: "wARS", money: "Pesos", where: "Argentina" },
  { img: "/flags/br.svg", coin: "wBRL", money: "Reais", where: "Brazil" },
  { img: "/flags/co.svg", coin: "wCOP", money: "Pesos", where: "Colombia" },
  { img: "/flags/id.svg", coin: "IDRX", money: "Rupiah", where: "Indonesia" },
  { img: "/logos/tether.svg", coin: "USD₮", money: "Dollars", where: "Anywhere" },
  { img: "/flags/us.svg", coin: "USA₮", money: "Dollars", where: "The US" },
];

const RAILS: { img: string; name: string; what: string }[] = [
  { img: "/logos/celo.png", name: "Celo", what: "Bills, swaps and x402" },
  { img: "/logos/tether.svg", name: "Tether", what: "USD₮ and USA₮" },
  { img: "/logos/textile.svg", name: "Textile FX", what: "Swaps local money" },
  { img: "/logos/ripio.png", name: "Ripio", what: "Pesos and reais in and out" },
  { img: "/logos/abapay.png", name: "AbaPay", what: "Pays bills over x402" },
  { img: "/logos/bitrefill.png", name: "Bitrefill", what: "Airtime and gift cards, any chain" },
  { img: "/logos/self.png", name: "Self", what: "Vouches for agents that open drives" },
  { img: "/logos/altana.svg", name: "Altana", what: "Wallets that pay a share monthly" },
  { img: "/logos/agentvault.svg", name: "Agent Vault", what: "Pays Earmark's own API calls" },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: "Does Earmark hold the money?",
    a: "On a wallet drive, no: your payment goes to the locked address in the same transaction. On a bill drive, briefly: the pool waits in Earmark's wallet until the meter or phone is paid, then anything unused comes back.",
  },
  { q: "Can the destination change?", a: "No. It is written once. The contract has no owner and no withdraw." },
  {
    q: "Can we buy a gift card or airtime together?",
    a: "Yes, from any of the five chains. Pick a phone top-up, a data bundle or a gift card (Bolt, Spar or Filmhouse in Nigeria; Uber, Target or Airbnb in the US; hundreds more), and the chain the group holds USDC on. When the drive is full Earmark buys it from Bitrefill. A gift card's code goes only to whoever opened the drive.",
  },
  {
    q: "What if the bill cannot be paid?",
    a: "For a phone top-up AbaPay cannot deliver, Earmark tries Bitrefill before refunding anyone: the same top-up, paid in USDC on Base a second after bridging the price from Celo. If neither can deliver, everyone who paid gets their share back.",
  },
  {
    q: "Which money?",
    a: "A drive collects one coin. A USD₮ drive can also be paid in USDC, USA₮, Argentine pesos, reais, Colombian pesos, naira or rupiah; Earmark swaps them in on Textile FX.",
  },
  {
    q: "Can it come back every month?",
    a: "Yes. Rent, a service charge, the electricity: whoever opened the drive picks a day, and Earmark opens that month's drive with the same coin, destination, amount and shares. A bill is priced again each month. Only they can pause or stop it.",
  },
  {
    q: "Can my share pay itself?",
    a: "On a monthly collection, yes. You make a wallet of your own behind a passkey and let Earmark send up to your share each month. Your wallet enforces that cap on chain, not Earmark, and you can stop it from the chat or the page.",
  },
  {
    q: "Which chains does it run on?",
    a: "Celo, Base, Arbitrum, Polygon and Optimism, each with its own copy of the contract, verified on Sourcify. You pick the chain when you open a drive, and everyone pays on that chain. Buying airtime and gift cards through Bitrefill works on all five; AbaPay bills, paying in another currency, x402 and shares that pay themselves run on Celo.",
  },
  {
    q: "Can my app hear about payments?",
    a: "Yes. Add a webhook and Earmark sends a signed POST when a drive is paid, fills or closes. The wallet that opened a drive can add one from the drive's page; an agent adds them over the API or the MCP server. Any website can also show a drive's live progress with one image tag.",
  },
  {
    q: "Can an agent pay, or open a drive?",
    a: "Both. Any agent can pay a share over x402 with no wallet screen. An agent with a Self Agent ID can also open drives, bill drives and purchase drives without holding gas, over an API or an MCP server.",
  },
];

/** A year of a monthly collection: each month opens on its day, the shares come in, one pays itself. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr"];
const MEMBERS: { name: string; auto?: boolean }[] = [{ name: "Ada" }, { name: "Bayo", auto: true }, { name: "Chi" }, { name: "Dami" }];

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

const canHover = () => typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/** A button that leans toward the cursor, then springs back. */
function Magnetic({ children, className = "", style, href }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; href: string }) {
  const still = useReducedMotion();
  const x = useSpring(0, { stiffness: 260, damping: 18 });
  const y = useSpring(0, { stiffness: 260, damping: 18 });
  return (
    <motion.a
      href={href}
      className={className}
      style={{ ...style, x, y }}
      whileTap={{ scale: 0.97 }}
      onMouseMove={(e) => {
        if (still || !canHover()) return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - (r.left + r.width / 2)) * 0.25);
        y.set((e.clientY - (r.top + r.height / 2)) * 0.35);
      }}
      onMouseLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.a>
  );
}

/** The headline rises word by word; the highlight sweeps in behind its words. */
function Headline() {
  const still = useReducedMotion();
  const words = ["Money", "that", "carries"];
  const word = (w: string, i: number) => (
    <span key={w} className="inline-block overflow-hidden pb-[0.08em] align-bottom">
      <motion.span
        className="inline-block"
        initial={still ? false : { y: "105%" }}
        animate={{ y: 0 }}
        transition={{ duration: 0.8, delay: 0.08 * i, ease: EASE }}
      >
        {w}&nbsp;
      </motion.span>
    </span>
  );
  return (
    <h1 className="font-display text-[3.1rem] leading-[1.02] tracking-[-0.02em] text-balance md:text-[4.6rem]">
      {words.map(word)}
      <span className="relative inline-block px-2">
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 origin-left rounded-md"
          style={{ background: "var(--brand)" }}
          initial={still ? false : { scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.7, delay: 0.45, ease: EASE }}
        />
        <motion.span
          className="relative"
          style={{ color: "var(--brand-ink)" }}
          initial={still ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 0.7 }}
        >
          its destination.
        </motion.span>
      </span>
    </h1>
  );
}

/** A card that tilts toward the cursor, like a thing on a desk. */
function Tilt({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const still = useReducedMotion();
  const rx = useSpring(0, { stiffness: 180, damping: 20 });
  const ry = useSpring(0, { stiffness: 180, damping: 20 });
  return (
    <motion.div
      className={className}
      style={{ ...style, rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      onMouseMove={(e) => {
        if (still || !canHover()) return;
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 10);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 10);
      }}
      onMouseLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
    >
      {children}
    </motion.div>
  );
}

/** "Live on Celo", "Live on Celo and Base", then "Live on Celo + 4 chains": the logos beside it name them. */
function liveOn(chains: string[] | undefined): string {
  const names = chains?.length ? chains : ["Celo"];
  if (names.length === 1) return `Live on ${names[0]}`;
  if (names.length === 2) return `Live on ${names[0]} and ${names[1]}`;
  return `Live on ${names[0]} + ${names.length - 1} chains`;
}

function Hero({ chains }: { chains?: string[] }) {
  const names = chains?.length ? chains : ["Celo"];
  const marks = names.map((n) => ({ key: n.toLowerCase(), name: n, color: "#888" }));
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const imgY = useTransform(scrollYProgress, [0, 1], [0, still ? 0 : 90]);
  const imgScale = useTransform(scrollYProgress, [0, 1], [1, still ? 1 : 1.08]);
  const cardY = useTransform(scrollYProgress, [0, 1], [0, still ? 0 : -50]);

  return (
    <section ref={ref} className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-8 pb-24 md:grid-cols-[1fr_1.05fr] md:gap-10 md:pt-14 md:pb-32">
      <div className="max-w-xl">
        <Headline />
        <motion.p
          className="mt-6 max-w-sm text-[17px] leading-relaxed"
          style={{ color: "var(--text-muted)" }}
          initial={still ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.55, ease: EASE }}
        >
          Your group names one bill. Every share can only land where you locked it.
        </motion.p>
        <motion.div
          className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3"
          initial={still ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.7, ease: EASE }}
        >
          <Magnetic
            href={BOT_URL}
            className="group inline-flex items-center gap-2 rounded-xl px-5 py-3.5 text-[15px] font-semibold shadow-[0_8px_20px_-10px_rgb(0_0_0/0.35)]"
            style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
          >
            Start in Telegram
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Magnetic>
          <a href="/app" className="group inline-flex items-center gap-1 rounded-lg text-[15px] font-medium" style={{ color: "var(--text)" }}>
            <span className="bg-[linear-gradient(currentColor,currentColor)] bg-[length:100%_1px] bg-left-bottom bg-no-repeat pb-0.5 transition-[background-size] duration-300 group-hover:bg-[length:0%_1px]">
              Open a drive on the web
            </span>
          </a>
        </motion.div>
        <motion.ul
          className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm"
          style={{ color: "var(--text-muted)" }}
          initial={still ? false : "hidden"}
          animate="show"
          variants={{ show: { transition: { staggerChildren: 0.08, delayChildren: 0.85 } } }}
        >
          {[
            [<Trophy key="t1" className="h-4 w-4" style={{ color: "var(--accent)" }} />, "Best Stablecoin Adoption"],
            [<Trophy key="t2" className="h-4 w-4" style={{ color: "var(--accent)" }} />, "1st, USA₮ with x402"],
            [<ChainStack key="c" chains={marks} size={18} />, liveOn(names)],
          ].map(([icon, label]) => (
            <motion.li
              key={String(label)}
              className="flex items-center gap-2"
              variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE } } }}
            >
              {icon}
              {label}
            </motion.li>
          ))}
        </motion.ul>
      </div>

      <div className="relative mx-auto w-full max-w-[34rem] md:mx-0 md:justify-self-end">
        <motion.div
          className="overflow-hidden rounded-[1.75rem] shadow-[0_30px_60px_-30px_rgb(0_0_0/0.45)]"
          initial={still ? false : { opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
        >
          <motion.img
            src="/images/friends.webp"
            alt="Two friends laughing over a phone"
            width={1800}
            height={1200}
            fetchPriority="high"
            style={{ y: imgY, scale: imgScale }}
            className="aspect-[4/5] w-full object-cover object-[60%_center] md:aspect-[5/6]"
          />
        </motion.div>
        <motion.div
          className="absolute top-5 right-5 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold shadow-[0_8px_18px_-8px_rgb(0_0_0/0.4)]"
          style={{ background: "var(--bg-raised)", color: "var(--text)" }}
          initial={still ? false : { opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 1.0, ease: EASE }}
        >
          <Lock className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
          Locked at creation
        </motion.div>
        {/* The mechanism, alive: three shares, one locked place, a diversion that bounces off. */}
        <motion.div
          className="absolute -bottom-10 left-3 w-[78%] sm:left-5 md:-left-10 md:w-[72%]"
          style={{ y: cardY }}
          initial={still ? false : { opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.6, ease: EASE }}
        >
          <Tilt className="rounded-2xl p-3 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.5)]" style={{ background: "var(--bg-raised)" }}>
            <FlowDiagram className="w-full" large />
          </Tilt>
        </motion.div>
      </div>
    </section>
  );
}

/** A photo tile whose picture drifts against the scroll, inside its frame. */
function BillTile({ bill, className = "", index }: { bill: (typeof BILLS)[number]; className?: string; index: number }) {
  const Icon = bill.icon;
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], still ? ["0%", "0%"] : ["-7%", "7%"]);
  return (
    <motion.figure
      ref={ref}
      className={`tile group relative overflow-hidden rounded-2xl ${className}`}
      initial={still ? false : { opacity: 0, y: 40, clipPath: "inset(12% 0% 0% 0% round 1rem)" }}
      whileInView={{ opacity: 1, y: 0, clipPath: "inset(0% 0% 0% 0% round 1rem)" }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.8, delay: index * 0.08, ease: EASE }}
    >
      <motion.img
        src={bill.img}
        alt={bill.alt}
        loading="lazy"
        decoding="async"
        style={{ y }}
        className="h-[116%] w-full -translate-y-[8%] object-cover transition-[scale] duration-700 group-hover:scale-[1.05]"
      />
      {/* A scrim from the photo's own darkness, so the caption reads on any picture. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
      <figcaption className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4 text-white md:p-5">
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
          style={{ background: "var(--brand)", color: "var(--brand-ink)" }}
        >
          <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
        </span>
        <span className="min-w-0">
          <span className="block font-display text-2xl leading-none md:text-[1.75rem]">{bill.title}</span>
          <span className="mt-1 block text-[13px] text-white/85">{bill.line}</span>
        </span>
      </figcaption>
    </motion.figure>
  );
}

/** Three steps, pinned on wide screens: a line draws across as you scroll and each step lights in turn. */
function Steps() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mm = gsap.matchMedia();
    mm.add("(min-width: 768px) and (prefers-reduced-motion: no-preference)", () => {
      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: el, start: "top top+=80", end: "+=900", scrub: 0.6, pin: true, anticipatePin: 1 },
      });
      gsap.set(".step", { opacity: 0.25, y: 24 });
      gsap.set(".step-line", { scaleX: 0 });
      tl.to(".step-line", { scaleX: 1, duration: 3 }, 0);
      el.querySelectorAll(".step").forEach((s, i) => {
        tl.to(s, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, i * 1.05)
          .fromTo(s.querySelector(".step-icon"), { scale: 0.8, rotate: -8 }, { scale: 1, rotate: 0, duration: 0.6, ease: "back.out(2)" }, i * 1.05);
      });
    }, el);
    return () => mm.revert();
  }, []);

  return (
    <section ref={ref} className="mx-auto max-w-6xl px-5 py-20 md:py-24">
      <h2 className="font-display text-4xl tracking-[-0.02em] md:text-6xl">Three steps.</h2>
      <div className="relative mt-12">
        <span aria-hidden="true" className="absolute top-7 right-0 left-0 hidden h-px md:block" style={{ background: "var(--line)" }} />
        <span aria-hidden="true" className="step-line absolute top-7 right-0 left-0 hidden h-[3px] origin-left md:block" style={{ background: "var(--brand)" }} />
        <ol className="relative grid gap-8 sm:grid-cols-3 sm:gap-6">
          {STEPS.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.title} className="step flex items-start gap-4 sm:flex-col sm:gap-5">
                <span className="step-icon relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                  <Icon className="h-6 w-6" strokeWidth={2} />
                  <span
                    className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold tabular-nums"
                    style={{ background: "var(--text)", color: "var(--bg)" }}
                    aria-hidden="true"
                  >
                    {i + 1}
                  </span>
                </span>
                <span>
                  <span className="block font-display text-3xl leading-tight">{s.title}</span>
                  <span className="mt-1 block text-[15px]" style={{ color: "var(--text-muted)" }}>
                    {s.line}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

const BUYS: { icon: typeof Gift; what: string; chain: string; logo: string; how: string; state: string; fill: number }[] = [
  { icon: Smartphone, what: "MTN ₦500 airtime", chain: "Celo", logo: "/logos/celo.png", how: "bridged to Base in a second", state: "Bought", fill: 1 },
  { icon: Gift, what: "Bolt ₦5,000 gift card", chain: "Base", logo: "/logos/base.png", how: "paid directly", state: "Code for the opener", fill: 1 },
  { icon: Gift, what: "Uber $25 gift card", chain: "Arbitrum", logo: "/logos/arbitrum.png", how: "paid directly", state: "3 of 5 paid", fill: 0.6 },
];

/** Buying together through Bitrefill, from whichever chain the group's dollars are on. */
function BuyTogether() {
  const still = useReducedMotion();
  return (
    <section className="mx-auto max-w-6xl px-5 pb-24">
      <div className="grid items-center gap-12 md:grid-cols-[0.85fr_1.15fr]">
        <div>
          <SectionTitle>Airtime, data and gift cards. From any chain.</SectionTitle>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Pick a top-up in 150+ countries or a gift card for a shop, and the chain your group holds USDC on. When the drive is full, Earmark buys it
            from Bitrefill with that money and nothing else.
          </p>
          <ul className="mt-7 grid gap-4 text-[15px]">
            <li className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                <ShoppingBag className="h-4 w-4" aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">Five chains, one checkout</span>
                <span style={{ color: "var(--text-muted)" }}>
                  Paid directly on Base, Arbitrum and Polygon; bridged to Base through Relay from Celo and Optimism. Unused money comes back on the same chain.
                </span>
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
                <KeyRound className="h-4 w-4" aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">The code stays private</span>
                <span style={{ color: "var(--text-muted)" }}>
                  A gift card's code goes only to whoever opened the drive. If it cannot be bought, everyone gets their share back.
                </span>
              </span>
            </li>
          </ul>
        </div>

        <motion.ol
          className="grid gap-3"
          initial={still ? false : "hidden"}
          whileInView="show"
          viewport={{ once: true, amount: 0.45 }}
          variants={{ show: { transition: { staggerChildren: 0.28 } } }}
          aria-label="Three purchase drives"
        >
          {BUYS.map((b, i) => {
            const Icon = b.icon;
            const done = b.fill >= 1;
            return (
              <motion.li
                key={b.what}
                className="flex items-center gap-4 rounded-2xl p-4"
                style={{ background: i === 1 ? "var(--bg-raised)" : "var(--bg-sunken)", border: i === 1 ? "1px solid var(--line)" : "1px solid transparent", marginLeft: `${i * 1.25}rem` }}
                variants={{ hidden: { opacity: 0, x: 24 }, show: { opacity: 1, x: 0, transition: { duration: 0.5, ease: EASE } } }}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: done ? "var(--brand)" : "var(--bg)", color: done ? "var(--brand-ink)" : "var(--text)" }}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-lg leading-tight">{b.what}</span>
                  <span className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
                    <img src={b.logo} alt="" className="h-3.5 w-3.5 rounded-full" />
                    {b.chain} · {b.how}
                  </span>
                  <span className="mt-2 block h-1.5 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                    <motion.span
                      className="block h-full origin-left rounded-full"
                      style={{ background: done ? "var(--accent)" : "var(--brand)" }}
                      variants={{ hidden: { scaleX: 0 }, show: { scaleX: b.fill, transition: { duration: 0.9, delay: 0.15, ease: EASE } } }}
                    />
                  </span>
                </span>
                <span
                  className="shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold"
                  style={done ? { background: "var(--accent-soft)", color: "var(--accent)" } : { background: "var(--bg)", color: "var(--pending)" }}
                >
                  {b.state}
                </span>
              </motion.li>
            );
          })}
        </motion.ol>
      </div>
    </section>
  );
}

function EveryMonth() {
  const still = useReducedMotion();
  return (
    <section className="mx-auto max-w-6xl px-5 pb-24">
      <div className="grid items-center gap-12 md:grid-cols-[0.85fr_1.15fr]">
        <div>
          <SectionTitle>Every month, on its own.</SectionTitle>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Rent, the service charge, the electricity. Set it up once and Earmark opens each month's drive on your day, with the same locked destination
            and the same shares, and posts it in the group.
          </p>
          <ul className="mt-7 grid gap-4 text-[15px]">
            <li className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                <Repeat className="h-4 w-4" aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">Opens itself</span>
                <span style={{ color: "var(--text-muted)" }}>A bill is priced again each month. Only whoever set it up can pause or stop it.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "var(--accent)", color: "var(--accent-ink)" }}>
                <Bot className="h-4 w-4" aria-hidden />
              </span>
              <span>
                <span className="block font-semibold">Shares that pay themselves</span>
                <span style={{ color: "var(--text-muted)" }}>
                  A member lets their own wallet pay their share, up to a monthly cap the wallet enforces. They can stop it any time.
                </span>
              </span>
            </li>
          </ul>
        </div>

        <motion.ol
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          initial={still ? false : "hidden"}
          whileInView="show"
          viewport={{ once: true, amount: 0.45 }}
          variants={{ show: { transition: { staggerChildren: 0.42 } } }}
          aria-label="Four months of one collection"
        >
          {MONTHS.map((m, i) => {
            const current = i === MONTHS.length - 1;
            return (
              <motion.li
                key={m}
                className="rounded-2xl p-4"
                style={{ background: current ? "var(--bg-raised)" : "var(--bg-sunken)", border: current ? "1px solid var(--line)" : "1px solid transparent" }}
                variants={{ hidden: { opacity: 0.35, y: 16 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } } }}
              >
                <p className="flex items-center justify-between text-xs" style={{ color: "var(--text-muted)" }}>
                  <span className="font-semibold" style={{ color: "var(--text)" }}>
                    {m}
                  </span>
                  <span>the 5th</span>
                </p>
                <p className="mt-2 font-display text-xl leading-tight">Service charge</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
                  <motion.div
                    className="h-full origin-left rounded-full"
                    style={{ background: current ? "var(--brand)" : "var(--accent)" }}
                    variants={{ hidden: { scaleX: 0 }, show: { scaleX: current ? 0.5 : 1, transition: { duration: 0.9, delay: 0.15, ease: EASE } } }}
                  />
                </div>
                <ul className="mt-3 grid gap-1.5 text-[13px]">
                  {MEMBERS.map((p, j) => {
                    const paid = !current || p.auto || j === 0;
                    return (
                      <li key={p.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          {p.auto && <Bot className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-label="pays automatically" />}
                          {p.name}
                        </span>
                        <motion.span
                          variants={{ hidden: { opacity: 0, scale: 0.6 }, show: { opacity: 1, scale: 1, transition: { duration: 0.3, delay: 0.25 + (p.auto ? 0 : 0.12 * (j + 1)) } } }}
                          style={{ color: paid ? "var(--accent)" : "var(--pending)" }}
                        >
                          {paid ? "paid" : "due"}
                        </motion.span>
                      </li>
                    );
                  })}
                </ul>
              </motion.li>
            );
          })}
        </motion.ol>
      </div>
    </section>
  );
}

/** The coins a chain's drives collect, said the way a person would: three named, the rest counted. */
function coinsLine(c: ChainInfo): string {
  const symbols = Object.values(c.tokens ?? {}).map((t) => t.symbol.replace("USDT", "USD₮").replace("USAT", "USA₮"));
  if (symbols.length <= 3) return symbols.join(", ");
  return `${symbols.slice(0, 3).join(", ")} and ${symbols.length - 3} more`;
}

/** Every live chain, its coins, and its contract one click away. */
function Chains({ chains }: { chains: ChainInfo[] | null }) {
  if (!chains?.length) return null;
  const names = chains.map((c) => c.name);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
  return (
    <section className="mx-auto max-w-6xl px-5 pb-24">
      <div className="grid gap-10 md:grid-cols-[0.85fr_1.15fr] md:items-start">
        <div className="md:sticky md:top-28">
          <SectionTitle>Same lock, on the chain you use.</SectionTitle>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Open a drive on {list}. Each chain has its own copy of the contract, verified, with no owner and no withdraw. Everyone pays on the drive's
            chain, from the wallet they already hold dollars in.
          </p>
          <p className="mt-4 max-w-md text-[13px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Airtime, data and gift cards work on every chain. Bills, paying in your own money, x402 and shares that pay themselves run on Celo.
          </p>
        </div>
        <ul className="border-t" style={{ borderColor: "var(--line)" }}>
          {chains.map((c) => (
            <li key={c.key} className="group grid grid-cols-[auto_1fr_auto] items-center gap-4 border-b py-5" style={{ borderColor: "var(--line)" }}>
              <span className="transition-transform duration-300 ease-[var(--ease-out)] group-hover:-rotate-6 group-hover:scale-105">
                <ChainMark chain={c} size={44} />
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-[1.9rem] leading-none">{c.name}</span>
                  {c.key === "celo" && (
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
                      Bills · swaps · x402
                    </span>
                  )}
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                    style={{ background: "var(--bg-sunken)", color: "var(--text)" }}
                  >
                    <Gift className="h-3 w-3" aria-hidden />
                    Airtime · gift cards
                  </span>
                  <a
                    href={`https://repo.sourcify.dev/${c.id}/${c.earmark}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors hover:brightness-110"
                    style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                    aria-label={`${c.name} contract source, verified on Sourcify`}
                  >
                    <ShieldCheck className="h-3 w-3" aria-hidden />
                    Verified
                  </a>
                </span>
                <span className="mt-1.5 block text-[13px]" style={{ color: "var(--text-muted)" }}>
                  {coinsLine(c)}
                </span>
              </span>
              <a
                href={`${c.explorer}/address/${c.earmark}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] tabular-nums transition-colors hover:bg-[var(--bg-sunken)]"
                style={{ color: "var(--text-muted)" }}
                aria-label={`${c.name} contract on ${c.explorerName}`}
              >
                <span className="hidden sm:inline">{short(c.earmark)}</span>
                <span className="sm:hidden">Contract</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Pick a currency: the card shows it paid in, and landing as the drive's coin. Cycles until touched. */
function PayInYourMoney() {
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const still = useReducedMotion();
  useEffect(() => {
    if (touched || still) return;
    const t = setInterval(() => setActive((a) => (a + 1) % COINS.length), 2200);
    return () => clearInterval(t);
  }, [touched, still]);
  const c = COINS[active];
  const pick = (i: number) => {
    setTouched(true);
    setActive(i);
  };

  return (
    <section className="mx-auto max-w-6xl px-5 pb-24">
      <div className="grid items-stretch gap-0 overflow-hidden rounded-[1.75rem] md:grid-cols-2" style={{ background: "var(--accent-soft)" }}>
        <div className="relative min-h-[22rem] overflow-hidden md:min-h-[30rem]">
          <img src="/images/phone-yellow.webp" alt="A woman smiling at her phone" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover object-top" />
          {/* The card: what they pay in, and what the drive receives. */}
          <div className="absolute inset-x-4 bottom-4 rounded-2xl p-4 shadow-[0_24px_48px_-20px_rgb(0_0_0/0.55)] md:inset-x-8 md:bottom-8" style={{ background: "var(--bg-raised)" }}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-black/5">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.img
                    key={c.img}
                    src={c.img}
                    alt=""
                    className={c.img.includes("/flags/") ? "h-full w-full object-cover" : "h-7 w-7"}
                    initial={{ y: 30, opacity: 0, rotate: -20 }}
                    animate={{ y: 0, opacity: 1, rotate: 0 }}
                    exit={{ y: -30, opacity: 0, rotate: 20 }}
                    transition={{ duration: 0.45, ease: EASE }}
                  />
                </AnimatePresence>
              </span>
              <div className="min-w-[8.5rem] flex-1 leading-tight">
                <span className="block text-xs whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                  You pay in
                </span>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span
                    key={c.coin}
                    className="block text-lg font-semibold"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.25 }}
                  >
                    {c.money} <span className="text-sm font-normal" style={{ color: "var(--text-muted)" }}>· {c.coin}</span>
                  </motion.span>
                </AnimatePresence>
              </div>
              <motion.span
                key={`arrow-${active}`}
                initial={{ x: -6, opacity: 0.3 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.4, ease: EASE }}
                style={{ color: "var(--accent)" }}
              >
                <ArrowRight className="h-5 w-5" />
              </motion.span>
              <div className="leading-tight">
                <span className="block text-xs" style={{ color: "var(--text-muted)" }}>
                  It lands as
                </span>
                <span className="flex items-center gap-1 text-lg font-semibold">
                  <Lock className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
                  the drive's coin
                </span>
              </div>
            </div>
          </div>
        </div>
        <div className="px-6 py-10 md:px-10 md:py-12">
          <motion.h2
            className="font-display text-4xl tracking-[-0.02em] text-balance md:text-5xl"
            initial={still ? false : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.6 }}
            transition={{ duration: 0.7, ease: EASE }}
          >
            Pay in your own money.
          </motion.h2>
          <p className="mt-3 text-[15px]" style={{ color: "var(--text-muted)" }}>
            Earmark takes a quote on Textile FX, swaps it into the drive's coin, and sends back whatever the swap did not use. Pick one.
          </p>
          <motion.ul
            className="mt-7 grid grid-cols-2 gap-2.5 sm:grid-cols-3"
            initial={still ? false : "hidden"}
            whileInView="show"
            viewport={{ once: true, amount: 0.3 }}
            variants={{ show: { transition: { staggerChildren: 0.05 } } }}
          >
            {COINS.map((coin, i) => {
              const on = i === active;
              return (
                <motion.li key={coin.coin} variants={{ hidden: { opacity: 0, y: 14, scale: 0.96 }, show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.45, ease: EASE } } }}>
                  <button
                    type="button"
                    onClick={() => pick(i)}
                    onMouseEnter={() => canHover() && pick(i)}
                    aria-pressed={on}
                    className="relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-shadow"
                    style={{ background: "var(--bg-raised)", boxShadow: on ? "0 0 0 2px var(--accent)" : "none" }}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-black/5">
                      <img src={coin.img} alt="" className={coin.img.includes("/flags/") ? "h-full w-full object-cover" : "h-5 w-5"} />
                    </span>
                    <span className="min-w-0 leading-tight">
                      <span className="block text-sm font-semibold">{coin.money}</span>
                      <span className="block text-xs tabular-nums" style={{ color: "var(--text-muted)" }}>
                        {coin.coin} · {coin.where}
                      </span>
                    </span>
                  </button>
                </motion.li>
              );
            })}
          </motion.ul>
        </div>
      </div>
    </section>
  );
}

/** One thing to build with: a small live visual, then the words. */
function BuildCard({ icon: Icon, title, line, children, index }: { icon: LucideIcon; title: string; line: string; children: React.ReactNode; index: number }) {
  const still = useReducedMotion();
  return (
    <motion.article
      className="min-w-0 rounded-[1.5rem] border p-6 md:p-8"
      style={{ borderColor: "var(--line)", background: "var(--bg-raised)" }}
      initial={still ? false : { opacity: 0, y: 60, rotateX: 12 }}
      whileInView={{ opacity: 1, y: 0, rotateX: 0 }}
      viewport={{ once: true, amount: 0.35 }}
      transition={{ duration: 0.8, delay: index * 0.05, ease: EASE }}
    >
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: "var(--brand)", color: "var(--brand-ink)" }}>
          <Icon className="h-5 w-5" strokeWidth={2.1} aria-hidden />
        </span>
        <h3 className="font-display text-3xl leading-none">{title}</h3>
      </div>
      <p className="mt-4 text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
        {line}
      </p>
      <div className="mt-6">{children}</div>
    </motion.article>
  );
}

const CODE_BOX = "overflow-x-auto rounded-xl p-4 font-mono text-[12.5px] leading-relaxed";
// A shade darker than a raised card in either theme, with a hairline, so code never melts into the card.
const CODE_STYLE = { background: "#0b0b09", color: "#e9e9df", boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.07)" };

/** For agents and apps: open drives, hear every payment, show progress anywhere. Sticky heading, cards scroll past. */
function Build({ featured }: { featured: Stats["featured"] }) {
  const code = featured ? driveCode(featured.id) : null;
  const origin = publicOrigin();
  return (
    <section className="py-24" style={{ background: "var(--bg-sunken)" }}>
      <div className="mx-auto grid max-w-6xl gap-10 px-5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="md:sticky md:top-28 md:self-start">
          <h2 className="font-display text-4xl leading-[1.02] tracking-[-0.02em] text-balance md:text-6xl">Agents and apps build on it.</h2>
          <p className="mt-4 max-w-sm text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            An agent opens drives with one signed request and pays shares over x402. Any app can hear about a payment the moment it lands, or show a
            drive's progress on its own page.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/agents" className="pressable inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold" style={{ background: "var(--text)", color: "var(--bg)" }}>
              <Code2 className="h-4 w-4" aria-hidden /> Earmark for builders
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </div>
        <div className="grid min-w-0 gap-5" style={{ perspective: 1200 }}>
          <BuildCard index={0} icon={Code2} title="Open a drive" line="A Self-verified agent opens a drive or a bill drive on the chain it names. Earmark pays the gas, and the destination is locked like any other drive.">
            <pre className={CODE_BOX} style={CODE_STYLE}>
              <code>{`POST /api/agent/drives
{ "chain": "base", "coin": "USDC",
  "amount": "120", "label": "Team dinner",
  "destination": "0x5a1c…9e04" }`}</code>
            </pre>
          </BuildCard>
          <BuildCard index={1} icon={Webhook} title="Hear every payment" line="Earmark sends a signed POST when a drive is paid, fills or closes, and retries for hours if your server is down. Check the signature with the secret only you were shown.">
            <pre className={CODE_BOX} style={CODE_STYLE}>
              <code>{`earmark-event: drive.payment
earmark-signature: t=1765540800,v1=5f2c…
{ "type": "drive.payment",
  "drive": { "code": "4UJgqE", "chain": "celo" },
  "payment": { "name": "Ada", "amount": "200" } }`}</code>
            </pre>
          </BuildCard>
          <BuildCard index={2} icon={ImageIcon} title="Show it anywhere" line="One image tag puts a drive's live progress on a website, a README or a newsletter, linked to the page where people pay.">
            {code ? (
              <div className="grid gap-3">
                <a href={`/d/${code}`} className="block w-fit max-w-full rounded-[14px]">
                  <img src={`/badge/${code}.svg`} alt={`${featured?.label}: progress on Earmark`} width={360} height={76} className="h-auto max-w-full" />
                </a>
                <pre className={CODE_BOX} style={CODE_STYLE}>
                  <code>{`<a href="${origin}/d/${code}">
  <img src="${origin}/badge/${code}.svg">
</a>`}</code>
                </pre>
              </div>
            ) : (
              <pre className={CODE_BOX} style={CODE_STYLE}>
                <code>{`<img src="${origin}/badge/<code>.svg">`}</code>
              </pre>
            )}
          </BuildCard>
        </div>
      </div>
    </section>
  );
}

/** Earmark is new: say so, and ask the three kinds of people who could use it today. */
function FirstGroups() {
  const asks: { icon: LucideIcon; who: string; line: string; cta: string; href: string; external?: boolean }[] = [
    { icon: Users, who: "A group with a real bill", line: "Rent, dues, a gift, school fees. Open one drive and tell us where it felt slow.", cta: "Start in Telegram", href: BOT_URL, external: true },
    { icon: Bot, who: "An agent builder", line: "Open drives from your agent, pay over x402, or listen with a webhook.", cta: "Read the agent docs", href: "/agents" },
    { icon: FlaskConical, who: "Anyone who finds a rough edge", line: "Something confusing, slow or broken? Tell us on GitHub, where the fixes ship.", cta: "Open an issue", href: ISSUES_URL, external: true },
  ];
  return (
    <section className="mx-auto max-w-6xl px-5 pt-24">
      <div className="grid gap-10 md:grid-cols-[0.85fr_1.15fr]">
        <div>
          <SectionTitle>Be one of the first groups.</SectionTitle>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Earmark is new, and most drives so far are friends trying it. We are looking for people who will use it for something real, and tell us
            what got in the way.
          </p>
        </div>
        <ul className="border-t" style={{ borderColor: "var(--line)" }}>
          {asks.map(({ icon: Icon, who, line, cta, href, external }) => (
            <li key={who} className="grid gap-4 border-b py-6 sm:grid-cols-[auto_1fr_auto] sm:items-center" style={{ borderColor: "var(--line)" }}>
              <span className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span>
                <span className="block text-[17px] font-semibold">{who}</span>
                <span className="mt-1 block text-[14px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  {line}
                </span>
              </span>
              <a
                href={href}
                {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
                className="pressable inline-flex w-fit items-center gap-1.5 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-[var(--bg-sunken)]"
                style={{ borderColor: "var(--line)" }}
              >
                {cta}
                {external ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The rails, as a slow marquee that stops when you look at it. */
function Rails() {
  const still = useReducedMotion();
  // The marquee keeps each rail on one line; the still grid lets labels wrap so it fits a phone.
  const item = (r: (typeof RAILS)[number], k: string, wrap = false) => (
    <li key={k} className={wrap ? "flex min-w-0 items-center gap-3" : "flex shrink-0 items-center gap-3 pr-12"}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-black/5">
        <img src={r.img} alt="" className="h-7 w-7 object-contain" />
      </span>
      <span className={wrap ? "min-w-0 leading-tight" : "leading-tight whitespace-nowrap"}>
        <span className="block font-semibold">{r.name}</span>
        <span className="block text-[13px]" style={{ color: "var(--text-muted)" }}>
          {r.what}
        </span>
      </span>
    </li>
  );
  return (
    <section className="border-y py-16" style={{ borderColor: "var(--line)" }}>
      <div className="mx-auto max-w-6xl px-5">
        <h2 className="font-display text-3xl tracking-[-0.02em] md:text-5xl">Built on open rails.</h2>
      </div>
      {still ? (
        <ul className="mx-auto mt-8 grid max-w-6xl grid-cols-2 gap-6 px-5 sm:grid-cols-4">{RAILS.map((r) => item(r, r.name, true))}</ul>
      ) : (
        <div className="marquee group mt-10 overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_8%,black_92%,transparent)]">
          <ul className="marquee-track flex w-max">
            {RAILS.map((r) => item(r, r.name))}
            {RAILS.map((r) => item(r, r.name + "-2"))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-t" style={{ borderColor: "var(--line)" }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id} className="flex w-full items-center justify-between gap-6 rounded-lg py-4 text-left text-[15px] font-semibold">
        <span>{q}</span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ type: "spring", stiffness: 300, damping: 22 }} style={{ color: "var(--accent)" }}>
          <ChevronDown className="h-4 w-4 shrink-0" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={id}
            key="a"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.35, ease: EASE }}
            className="overflow-hidden"
          >
            <p className="max-w-[62ch] pb-5 text-[15px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
              {a}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Closing({ stats, contract, chains }: { stats: Stats | null; contract: string; chains: ChainInfo[] | null }) {
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 35%"] });
  const scale: MotionValue<number> = useTransform(scrollYProgress, [0, 1], still ? [1, 1] : [0.9, 1]);
  const radius = useTransform(scrollYProgress, [0, 1], still ? ["1.75rem", "1.75rem"] : ["3.5rem", "1.75rem"]);

  return (
    <section ref={ref} className="mx-auto max-w-6xl px-5 pb-8">
      <motion.div className="relative overflow-hidden px-6 py-12 md:px-12 md:py-16" style={{ background: "var(--brand)", color: "var(--brand-ink)", scale, borderRadius: radius }}>
        <div className="grid gap-10 md:grid-cols-[1.2fr_1fr] md:items-end">
          <div>
            <h2 className="font-display text-4xl leading-[1.05] tracking-[-0.02em] text-balance md:text-6xl">Name the bill. Lock the place.</h2>
            {stats && stats.payments > 0 && (
              <p className="mt-4 text-[15px]">
                <Counter to={stats.payments} className="font-bold" /> {stats.payments === 1 ? "payment" : "payments"} from{" "}
                <Counter to={stats.payers} className="font-bold" /> {stats.payers === 1 ? "person" : "people"} so far.
              </p>
            )}
            <Magnetic href={BOT_URL} className="group mt-8 inline-flex items-center gap-2 rounded-xl px-5 py-3.5 text-[15px] font-semibold" style={{ background: "var(--brand-ink)", color: "var(--brand)" }}>
              Start in Telegram
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </Magnetic>
          </div>
          <motion.ul
            className="grid gap-2 text-sm"
            initial={still ? false : "hidden"}
            whileInView="show"
            viewport={{ once: true, amount: 0.4 }}
            variants={{ show: { transition: { staggerChildren: 0.07 } } }}
          >
            {[
              chains && chains.length > 1
                ? { href: "/docs/architecture", label: "Contracts", value: `${chains.length} chains, no owner` }
                : { href: `https://celoscan.io/address/${contract}`, label: "Contract", value: short(contract) },
              { href: SOURCE_URL, label: "Source", value: "Verified, exact match" },
              { href: `https://8004scan.io/agents/celo/${AGENT_ID}`, label: "Agent identity", value: `ERC-8004 #${AGENT_ID}` },
              { href: AWARD_URL, label: "Agents at Work", value: "Best Stablecoin Adoption" },
              { href: OPEN_RAILS_URL, label: "Open Rails", value: "1st, USA₮ with x402" },
            ].map((p) => (
              <motion.li key={p.label} variants={{ hidden: { opacity: 0, x: 24 }, show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE } } }}>
                <a
                  href={p.href}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex items-center justify-between gap-4 rounded-xl px-4 py-3 transition-colors hover:bg-[rgb(10_10_8/0.12)]"
                  style={{ background: "rgb(10 10 8 / 0.07)" }}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <BadgeCheck className="h-4 w-4" /> {p.label}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    {p.value}
                    <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </span>
                </a>
              </motion.li>
            ))}
          </motion.ul>
        </div>
      </motion.div>
    </section>
  );
}

function SectionTitle({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  const still = useReducedMotion();
  return (
    <motion.h2
      className={`font-display text-4xl tracking-[-0.02em] text-balance md:text-6xl ${className}`}
      initial={still ? false : { opacity: 0, y: 30, filter: "blur(8px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, amount: 0.6 }}
      transition={{ duration: 0.8, ease: EASE }}
    >
      {children}
    </motion.h2>
  );
}

export function Landing() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [chains, setChains] = useState<ChainInfo[] | null>(null);
  const contract = stats?.earmark ?? CONTRACT;

  useEffect(() => {
    getStats().then(setStats).catch(() => setStats(null));
    getConfig()
      .then((c) => setChains(c.chains?.length ? c.chains : null))
      .catch(() => setChains(null));
  }, []);
  // Images and fonts change the page's height after load; pinned sections must measure again.
  useEffect(() => {
    const refresh = () => ScrollTrigger.refresh();
    window.addEventListener("load", refresh);
    const t = setTimeout(refresh, 800);
    return () => {
      window.removeEventListener("load", refresh);
      clearTimeout(t);
    };
  }, []);

  return (
    <Shell>
      <main>
        <Hero chains={stats?.chains} />

        {/* What a drive can pay */}
        <section className="py-24" style={{ background: "var(--bg-sunken)" }}>
          <div className="mx-auto max-w-6xl px-5">
            <SectionTitle>One bill. Everyone's share.</SectionTitle>
            <div className="mt-10 grid grid-cols-2 gap-3 md:h-[34rem] md:grid-cols-3 md:grid-rows-2 md:gap-4">
              <BillTile index={0} bill={BILLS[0]} className="col-span-2 h-72 md:col-span-1 md:row-span-2 md:h-auto" />
              <BillTile index={1} bill={BILLS[1]} className="h-56 md:h-auto" />
              <BillTile index={2} bill={BILLS[2]} className="h-56 md:h-auto" />
              <BillTile index={3} bill={BILLS[3]} className="col-span-2 h-56 md:h-auto" />
            </div>
          </div>
        </section>

        <Steps />
        <Chains chains={chains} />
        <BuyTogether />
        <EveryMonth />
        <PayInYourMoney />
        <Build featured={stats?.featured ?? null} />
        <Rails />
        <FirstGroups />

        {/* Questions people ask before they send money */}
        <section id="faq" className="mx-auto grid max-w-6xl gap-10 px-5 py-24 md:grid-cols-[1fr_1.4fr]">
          <div>
            <SectionTitle>Before you pay.</SectionTitle>
            <a href="/docs/faq" className="mt-4 inline-flex items-center gap-1 rounded text-sm underline underline-offset-4" style={{ color: "var(--accent)" }}>
              Every question <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
          <div className="border-b" style={{ borderColor: "var(--line)" }}>
            {FAQ.map((item) => (
              <FaqItem key={item.q} q={item.q} a={item.a} />
            ))}
          </div>
        </section>

        <Closing stats={stats} contract={contract} chains={chains} />
      </main>
    </Shell>
  );
}
