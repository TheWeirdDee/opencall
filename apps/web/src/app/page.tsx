import Link from "next/link";
import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  BadgeCheck,
  BookOpen,
  Building2,
  ChartCandlestick,
  CircleDollarSign,
  Code,
  Coins,
  DoorOpen,
  Dumbbell,
  FileCheck,
  FlaskConical,
  Gamepad2,
  Globe,
  GraduationCap,
  Hash,
  Landmark,
  Megaphone,
  MessageCircleQuestion,
  MessagesSquare,
  Mic,
  Music,
  Newspaper,
  PiggyBank,
  Rocket,
  SearchCheck,
  Send,
  Timer,
  Trophy,
  Tv,
  Users,
  Vote,
  Wallet,
  Boxes,
  type LucideIcon,
} from "lucide-react";
import type { CampaignSummaryDto } from "@opencall/shared";
import { Footer, MarketingHeader } from "@/components/chrome";
import { StateBadge } from "@/components/ui";
import { AsciiField } from "@/components/landing/ascii-field";
import { LandingMotion } from "@/components/landing-motion";
import { serverGet } from "@/lib/api";
import { FAQ } from "@/lib/faq";

interface Stats {
  network: string;
  communities: number;
  publicCampaigns: number;
  launchedMarkets: number;
  confirmedTransactions: number;
  qaTransactions: number;
  staffTransactions: number;
  communityTransactions: number;
  wallets: number;
}

export const revalidate = 60;

const EXPLORER = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
// Example devnet transactions for independent inspection.
const PROOF = {
  create: "77zk1F3apD1r2QjGExmzs8SAkxhfuNnCcBuBRQZGp7drsdPNRY8qMAD5fjC5c8TBa3fHLrYvG4g7hebiNo1mn6x",
  launch: "5ZgkGoS3ZRvc5t3A3BZNpDxANSiP3ev9ZP9ScLAMdEz3wbS3K72dC832yDvK3PbzzKXxDRtrs2RXNV72ctRF56CW",
  resolve: "2gsY9QociHg11hoBbeNnhCYTMFdmoccJcqTex4Dcw1fqTpspCWdmdcFTbkVUmQUmto5NPcxrjJNKCWdbsaNvqbTo",
};

function Cta({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "light" }) {
  const styles = {
    primary: "bg-lime text-lime-ink hover:bg-ink",
    secondary: "border border-line-strong bg-canvas text-ink hover:border-ink hover:bg-raised",
    light: "bg-ink text-canvas hover:bg-lime hover:text-lime-ink",
  };
  return (
    <Link href={href} className={`inline-flex min-h-12 items-center justify-center rounded-md px-6 font-medium ${styles[variant]}`}>
      {children}
    </Link>
  );
}

function Eyebrow({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return <p className={`text-xs font-medium uppercase tracking-[0.2em] ${dark ? "text-[#6b675c]" : "text-faint"}`}>{children}</p>;
}

function SectionTitle({ eyebrow, title, children, dark }: { eyebrow: string; title: ReactNode; children?: ReactNode; dark?: boolean }) {
  return (
    <div className="mx-auto grid max-w-3xl justify-items-center gap-4 text-center">
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2 className="font-display text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.02]">{title}</h2>
      {children && <p className={`max-w-2xl text-lg ${dark ? "text-[#4a473f]" : "text-muted"}`}>{children}</p>}
    </div>
  );
}

function IconTile({ icon: Icon, tone = "lime" }: { icon: LucideIcon; tone?: "lime" | "paper" }) {
  return (
    <span
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-md border ${tone === "paper" ? "border-[#d9d2c0] bg-[#171612] text-lime" : "border-line-strong bg-canvas text-lime"}`}
      aria-hidden
    >
      <Icon size={20} strokeWidth={1.75} />
    </span>
  );
}

const personas: { icon: LucideIcon; title: string; lead: string; body: string }[] = [
  {
    icon: Megaphone,
    title: "Community leads",
    lead: "You run a Discord, a newsletter, a fan club or a DAO.",
    body: "Your members already argue about what happens next. OpenCall turns those threads into a request queue you moderate, then into branded markets with your name and rules on them.",
  },
  {
    icon: Users,
    title: "Members",
    lead: "You want a market on the question nobody listed.",
    body: "Ask it, support other requests, and commit opening liquidity when a campaign opens. If it never launches, you refund. If it does, you trade and claim from the same page.",
  },
  {
    icon: SearchCheck,
    title: "Builders and analysts",
    lead: "You need proof, not a pitch deck.",
    body: "Funding balances and trading state come from Solana. Signed briefs, decoded transactions and CSV exports let you inspect the rules and verify on-chain activity.",
  },
];

const solanaFigures = [
  { value: "Signed", unit: "", label: "your wallet approves financial actions" },
  { value: "Public", unit: "", label: "on-chain commitments and settlement" },
  { value: "SPL", unit: "", label: "outcome tokens held in your wallet" },
];

const solana: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Coins, title: "Small commitments make sense", body: "A member can commit a few dollars without network fees eating the stake." },
  { icon: Timer, title: "Confirms while people are watching", body: "Funding progress updates during the conversation, not after it." },
  {
    icon: Boxes,
    title: "The market engine already lives there",
    body: "PREDICT's commitment vaults and pm-AMM markets are Solana programs. Launch is a public instruction anyone can call.",
  },
  { icon: Wallet, title: "Your wallet holds the position", body: "YES and NO are ordinary SPL tokens. Your wallet signs every financial action. OpenCall never takes custody." },
];

const steps: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: MessageCircleQuestion,
    title: "Request a market",
    body: "Members post a YES or NO question with a cutoff and sources. Moderators approve the clear ones and decline the rest with a reason.",
  },
  {
    icon: FileCheck,
    title: "Publish the rules",
    body: "The named authority signs a brief. Its hash rides in the vault creation transaction, so the rules cannot quietly change.",
  },
  {
    icon: PiggyBank,
    title: "Commit opening liquidity",
    body: "Members commit collateral to a PREDICT vault. A commitment is liquidity, not a bet. Miss the target and everyone refunds.",
  },
  {
    icon: ChartCandlestick,
    title: "Launch and trade",
    body: "Once commitments close, PREDICT launches the vault into a pm-AMM market. Trade YES and NO, then claim after resolution.",
  },
];

const phases: { icon: LucideIcon; name: string; body: string }[] = [
  { icon: CircleDollarSign, name: "Funding", body: "Progress toward the target, the close time from the chain clock, and your refundable commitment." },
  { icon: DoorOpen, name: "Opening", body: "The opening price comes from the YES and NO commitment split, as PREDICT computes it." },
  { icon: ArrowLeftRight, name: "Trading", body: "Quotes for all six swap directions, with fees, minimum received and price impact before you sign." },
  { icon: BadgeCheck, name: "Settlement", body: "The authority's signed outcome, cited evidence, and claims for winners and liquidity providers." },
];

const places: { icon: LucideIcon; label: string }[][] = [
  [
    { icon: MessagesSquare, label: "Discord servers" },
    { icon: Newspaper, label: "Newsletters" },
    { icon: Landmark, label: "DAOs" },
    { icon: Trophy, label: "Sports leagues" },
    { icon: Mic, label: "Podcasts" },
    { icon: Gamepad2, label: "Esports teams" },
    { icon: Send, label: "Telegram groups" },
    { icon: Music, label: "Fan clubs" },
  ],
  [
    { icon: GraduationCap, label: "Classrooms" },
    { icon: FlaskConical, label: "Research groups" },
    { icon: Code, label: "Developer communities" },
    { icon: Tv, label: "Live streams" },
    { icon: Hash, label: "Group chats" },
    { icon: ChartCandlestick, label: "Trading desks" },
    { icon: Vote, label: "Governance forums" },
    { icon: Rocket, label: "Hackathons" },
  ],
  [
    { icon: BookOpen, label: "Book clubs" },
    { icon: Building2, label: "Company teams" },
    { icon: Globe, label: "Local meetups" },
    { icon: Dumbbell, label: "Fitness clubs" },
    { icon: Users, label: "Alumni networks" },
    { icon: Newspaper, label: "Analyst notes" },
    { icon: Mic, label: "Spaces hosts" },
    { icon: Landmark, label: "Grant committees" },
  ],
];

function MarqueeRow({ items, reverse, duration }: { items: { icon: LucideIcon; label: string }[]; reverse?: boolean; duration: string }) {
  const doubled = [...items, ...items];
  return (
    <div className="oc-marquee-row overflow-hidden">
      <ul className="oc-marquee flex w-max gap-3" data-reverse={reverse ? "" : undefined} style={{ ["--duration" as string]: duration }}>
        {doubled.map(({ icon: Icon, label }, i) => (
          <li
            key={`${label}-${i}`}
            aria-hidden={i >= items.length}
            className="flex items-center gap-2.5 whitespace-nowrap bg-raised px-4 py-2.5 text-sm text-ink"
          >
            <Icon size={16} strokeWidth={1.75} className="text-lime" aria-hidden />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

const proofLink = "underline decoration-[#171612]/40 underline-offset-4 hover:decoration-[#171612]";
const section = "mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24";

export default async function Landing() {
  const [stats, campaigns] = await Promise.all([serverGet<Stats>("devnet", "/stats", 60), serverGet<CampaignSummaryDto[]>("devnet", "/campaigns?limit=6", 60)]);
  const live = campaigns?.find((c) => c.state === "live") ?? campaigns?.find((c) => c.publication === "published");
  const example = campaigns?.[0];

  return (
    <LandingMotion>
      <MarketingHeader />
      <main id="main">
        {/* Hero */}
        <section className="relative isolate flex min-h-[calc(100svh-7rem)] items-center overflow-hidden border-b border-line">
          <AsciiField className="-z-10" />
          <div data-hero data-ascii-window className="mx-auto my-20 grid w-[calc(100%-2.5rem)] max-w-5xl justify-items-center gap-6 text-center">
            <p className="font-display text-xl text-ink sm:text-2xl">Community markets on Solana</p>
            <h1 className="font-display text-lime">Prediction markets your community asks for.</h1>
            <p className="max-w-xl text-lg text-muted">
              Collect requests, fund opening liquidity together, and launch tradeable markets through PREDICT.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Cta href="/devnet/app/new">Create a community</Cta>
              <Cta href="/devnet/explore" variant="secondary">
                Explore campaigns
              </Cta>
            </div>
            <Link href="/devnet/try" className="text-sm text-muted underline decoration-line-strong underline-offset-4 hover:text-ink">
              Or try it on devnet in two minutes
            </Link>
          </div>
        </section>

        {/* Problem */}
        <section id="problem" className="scroll-mt-20">
          <div className={`${section} grid gap-10`}>
            <SectionTitle eyebrow="The problem" title="A question is not a funded market.">
              Collecting suggestions is easy. Finding opening liquidity and keeping everyone informed is harder. OpenCall connects requests, funding and trading on one public page.
            </SectionTitle>
            <div className="grid gap-4 md:grid-cols-2">
              {[
                ["Before", "A great question sits in a chat thread. Nobody knows who would fund it, when it closes, or who decides the answer."],
                ["With OpenCall", "It has a page with signed rules, a funding target, a deadline, and a public record of every commitment and trade."],
              ].map(([title, body], i) => (
                <div key={title} className={`grid content-start gap-3 rounded-xl border p-6 sm:p-8 ${i ? "border-lime/40 bg-panel" : "border-line bg-panel"}`}>
                  <p className={`text-xs font-medium uppercase tracking-[0.2em] ${i ? "text-lime" : "text-faint"}`}>{title}</p>
                  <p className="font-display text-2xl leading-snug text-ink">{body}</p>
                </div>
              ))}
            </div>
            {example && (
              <Link
                href={`/devnet/c/${example.workspaceSlug}/campaigns/${example.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel p-5 hover:border-line-strong"
              >
                <span className="grid gap-1">
                  <Eyebrow>A real devnet campaign · {example.workspaceName}</Eyebrow>
                  <span className="font-display text-xl">{example.question}</span>
                </span>
                <StateBadge state={example.state} label={example.stateLabel} />
              </Link>
            )}
          </div>
        </section>

        {/* Who it is for */}
        <section id="who" className="scroll-mt-20 border-t border-line">
          <div className={`${section} grid gap-10`}>
            <SectionTitle
              eyebrow="Who it is for"
              title={
                <>
                  Built for the people who already <em className="text-lime">have the questions.</em>
                </>
              }
            />
            <ul className="grid gap-4 md:grid-cols-3">
              {personas.map((p) => (
                <li key={p.title} className="grid content-start gap-4 rounded-xl border border-line bg-panel p-6 sm:p-7">
                  <IconTile icon={p.icon} />
                  <h3 className="font-display text-2xl">{p.title}</h3>
                  <p className="font-medium text-lime">{p.lead}</p>
                  <p className="text-muted">{p.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Why Solana */}
        <section id="why-solana" className="paper scroll-mt-20">
          <div className={`${section} grid gap-10`}>
            <SectionTitle
              dark
              eyebrow="Why Solana"
              title={
                <>
                  Markets need to be cheap, fast <em className="text-[#5b7a00]">and public.</em>
                </>
              }
            >
              Community markets live or die on small stakes and quick feedback. Solana is where both are true, and where PREDICT already runs.
            </SectionTitle>
            <dl className="grid gap-px overflow-hidden rounded-xl border border-[#d9d2c0] bg-[#d9d2c0] sm:grid-cols-3">
              {solanaFigures.map((f) => (
                <div key={f.label} className="grid gap-1 bg-[#f8f4ea] p-6 text-center sm:p-8">
                  <dt className="order-2 text-sm text-[#4a473f]">{f.label}</dt>
                  <dd className="num order-1 font-display text-5xl text-[#171612] sm:text-6xl">
                    {f.value}
                    {f.unit && <span className="ml-1 text-2xl text-[#6b675c]">{f.unit}</span>}
                  </dd>
                </div>
              ))}
            </dl>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {solana.map((s) => (
                <li key={s.title} className="grid content-start gap-3">
                  <IconTile icon={s.icon} tone="paper" />
                  <h3 className="font-display text-xl text-[#171612]">{s.title}</h3>
                  <p className="text-[15px] leading-relaxed text-[#4a473f]">{s.body}</p>
                </li>
              ))}
            </ul>
            <p className="text-center text-sm text-[#4a473f]">
              Inspect example devnet transactions:{" "}
              <a className={proofLink} href={EXPLORER(PROOF.create)} target="_blank" rel="noopener noreferrer">
                vault created
              </a>
              ,{" "}
              <a className={proofLink} href={EXPLORER(PROOF.launch)} target="_blank" rel="noopener noreferrer">
                market launched by a keeper
              </a>
              ,{" "}
              <a className={proofLink} href={EXPLORER(PROOF.resolve)} target="_blank" rel="noopener noreferrer">
                outcome resolved
              </a>
              .
            </p>
          </div>
        </section>

        {/* How to use */}
        <section id="how" className="scroll-mt-20">
          <div className={`${section} grid gap-10`}>
            <SectionTitle eyebrow="How it works" title="From request to trade in four steps.">
              Each step is visible on the campaign page. PREDICT checks the commitment total and the timing on-chain before a market can launch.
            </SectionTitle>
            <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {steps.map((s, i) => (
                <li key={s.title} className="grid content-start gap-4 rounded-xl border border-line bg-panel p-6">
                  <div className="flex items-center justify-between">
                    <IconTile icon={s.icon} />
                    <span className="num font-mono text-sm text-faint">0{i + 1}</span>
                  </div>
                  <h3 className="font-display text-xl">{s.title}</h3>
                  <p className="text-sm leading-relaxed text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
            <div className="grid gap-6 rounded-xl border border-line bg-panel p-6 sm:p-8 md:grid-cols-[1fr_auto] md:items-center">
              <div className="grid gap-4">
                <h3 className="font-display text-2xl">Try the whole thing on devnet.</h3>
                <ol className="grid gap-2 text-muted sm:grid-cols-3 sm:gap-6">
                  {["Create a test wallet in your browser.", "Receive a starter kit of test SOL and test tokens.", "Commit, trade or claim in a real devnet campaign."].map((t, i) => (
                    <li key={t} className="flex gap-3">
                      <span className="num font-mono text-lime">{i + 1}</span>
                      {t}
                    </li>
                  ))}
                </ol>
              </div>
              <Cta href="/devnet/try">Try on devnet</Cta>
            </div>
          </div>
        </section>

        {/* Anywhere your community talks */}
        <section id="anywhere" className="scroll-mt-20">
          <div className="mx-auto max-w-6xl px-3 pb-16 sm:px-8 lg:pb-24">
            <div className="grid gap-8 overflow-hidden rounded-2xl border border-line bg-panel py-12 sm:py-16">
              <div className="mx-auto grid max-w-2xl justify-items-center gap-3 px-5 text-center">
                <h2 className="font-display text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.02]">
                  One link. Any community. <em className="text-lime">Real markets.</em>
                </h2>
                <p className="text-muted">
                  Share a campaign link wherever your members already talk. They fund, trade and claim from one page, with their own wallet.
                </p>
              </div>
              <div className="grid gap-3">
                <MarqueeRow items={places[0]} duration="52s" />
                <MarqueeRow items={places[1]} duration="60s" reverse />
                <MarqueeRow items={places[2]} duration="56s" />
              </div>
              <div className="flex flex-wrap justify-center gap-3 px-5">
                <Cta href="/devnet/app/new" variant="light">
                  Create a community
                </Cta>
                <Cta href="/devnet/explore" variant="secondary">
                  Explore campaigns
                </Cta>
              </div>
            </div>
          </div>
        </section>

        {/* Product */}
        <section id="product" className="scroll-mt-20 border-t border-line">
          <div className={`${section} grid gap-10`}>
            <SectionTitle eyebrow="The campaign page" title="One page through the entire market lifecycle.">
              Follow funding, see the opening conditions, trade outcome tokens after launch, and return for settlement or an eligible refund.
            </SectionTitle>
            <ol className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
              {phases.map((p, i) => (
                <li key={p.name} className="grid content-start gap-4 bg-panel p-6">
                  <div className="flex items-center justify-between">
                    <IconTile icon={p.icon} />
                    <span className="num font-mono text-sm text-faint">0{i + 1}</span>
                  </div>
                  <h3 className="font-display text-xl">{p.name}</h3>
                  <p className="text-sm leading-relaxed text-muted">{p.body}</p>
                </li>
              ))}
            </ol>
            <div className="flex justify-center">
              {live ? <Cta href={`/devnet/c/${live.workspaceSlug}/campaigns/${live.id}`}>View a live campaign</Cta> : <Cta href="/devnet/explore">Explore campaigns</Cta>}
            </div>
          </div>
        </section>

        {/* For communities */}
        <section id="communities" className="scroll-mt-20 border-t border-line">
          <div className={`${section} grid gap-10 lg:grid-cols-2 lg:items-center`}>
            <div className="grid content-start gap-5">
              <Eyebrow>For communities</Eyebrow>
              <h2 className="font-display text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.02]">Run markets for the audience you already have.</h2>
              <p className="max-w-lg text-lg text-muted">Review member questions, publish branded campaign links, and measure which requests become funded markets.</p>
              <ul className="grid gap-2 text-muted">
                {["A request queue with approve, decline and reasons", "Your name, logo and colour on every campaign", "Discord and signed webhook notifications", "A funnel from request to launch, with CSV export"].map((t) => (
                  <li key={t} className="flex gap-3">
                    <BadgeCheck size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-lime" aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
              <div>
                <Cta href="/devnet/app/new">Create your workspace</Cta>
              </div>
            </div>
            <div className="grid gap-3">
              {stats ? (
                <>
                  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
                    {[
                      ["Communities", stats.communities],
                      ["Public campaigns", stats.publicCampaigns],
                      ["Launched markets", stats.launchedMarkets],
                      ["Confirmed transactions", stats.confirmedTransactions],
                    ].map(([label, value]) => (
                      <div key={label} className="bg-panel p-6">
                        <dt className="text-sm text-muted">{label}</dt>
                        <dd className="num mt-2 font-display text-5xl text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-faint">
                    Devnet totals counted from indexed transactions on public OpenCall campaigns. Of the transactions, {stats.communityTransactions} are on community
                    campaigns, {stats.staffTransactions} on campaigns the OpenCall team runs so visitors can try the product, and {stats.qaTransactions} come from
                    automated QA runs. None of this is mainnet activity or real money.
                  </p>
                </>
              ) : (
                <p className="rounded-xl border border-line bg-panel p-6 text-sm text-faint">
                  Live totals are unavailable right now. See the{" "}
                  <Link href="/status" className="underline">
                    status page
                  </Link>
                  .
                </p>
              )}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-3xl gap-10 px-5 py-16 sm:px-8 lg:py-24">
            <SectionTitle eyebrow="FAQ" title="Questions, answered plainly." />
            <div className="grid gap-2">
              {FAQ.map((item) => (
                <details key={item.q} className="group rounded-xl border border-line bg-panel px-5 open:border-line-strong">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left font-medium text-ink [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-line text-muted transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="pb-5 text-muted">{item.a}</p>
                </details>
              ))}
            </div>
            <p className="text-center text-sm text-muted">
              More in the{" "}
              <Link href="/docs" className="underline">
                docs
              </Link>
              .
            </p>
          </div>
        </section>

        {/* Trust and CTA */}
        <section className="relative isolate overflow-hidden border-t border-line">
          <AsciiField variant="band" className="-z-10 opacity-70" />
          <div data-ascii-window className="mx-auto my-24 grid w-[calc(100%-2.5rem)] max-w-3xl justify-items-center gap-6 text-center lg:my-32">
            <h2 className="font-display text-[clamp(2.25rem,5.4vw,4.25rem)] leading-[1]">
              See where every <em className="text-lime">commitment goes.</em>
            </h2>
            <p className="max-w-xl text-lg text-muted">
              Funding and trading use PREDICT on Solana. Your wallet signs financial actions. The named market authority resolves outcomes. Liquidity and trading involve risk.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <Cta href="/devnet/try">Try on devnet</Cta>
              <Cta href="/docs/how-it-works" variant="secondary">
                Read how it works
              </Cta>
            </div>
            <p className="text-sm text-muted">
              <Link href="/devnet/evidence" className="underline">
                View public evidence
              </Link>{" "}
              ·{" "}
              <Link href="/docs/risks" className="underline">
                Read market risks
              </Link>
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </LandingMotion>
  );
}
