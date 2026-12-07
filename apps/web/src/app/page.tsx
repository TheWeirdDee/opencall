import Link from "next/link";
import type { ReactNode } from "react";
import type { CampaignSummaryDto } from "@opencall/shared";
import { Footer, MarketingHeader } from "@/components/chrome";
import { BriefArt, ChainArt, MarketArt, PersonaArt, ProblemArt, RequestsArt, ResolveArt, VaultArt } from "@/components/landing/art";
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
  wallets: number;
}

export const revalidate = 60;

const EXPLORER = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
// Transactions from the recorded devnet lifecycle run (see README, Verification).
const PROOF = {
  create: "77zk1F3apD1r2QjGExmzs8SAkxhfuNnCcBuBRQZGp7drsdPNRY8qMAD5fjC5c8TBa3fHLrYvG4g7hebiNo1mn6x",
  launch: "5ZgkGoS3ZRvc5t3A3BZNpDxANSiP3ev9ZP9ScLAMdEz3wbS3K72dC832yDvK3PbzzKXxDRtrs2RXNV72ctRF56CW",
  resolve: "2gsY9QociHg11hoBbeNnhCYTMFdmoccJcqTex4Dcw1fqTpspCWdmdcFTbkVUmQUmto5NPcxrjJNKCWdbsaNvqbTo",
};

function Cta({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  const styles = {
    primary: "bg-lime text-lime-ink hover:bg-ink",
    secondary: "border border-line-strong text-ink hover:border-ink hover:bg-raised",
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
    <div className="mx-auto grid max-w-3xl justify-items-center gap-5 text-center">
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2 className="font-display text-[clamp(2.25rem,5vw,3.75rem)] leading-[1.02]">{title}</h2>
      {children && <p className={`max-w-2xl text-lg ${dark ? "text-[#4a473f]" : "text-muted"}`}>{children}</p>}
    </div>
  );
}

const stage = [
  { art: <RequestsArt />, label: "Request" },
  { art: <BriefArt />, label: "Signed brief" },
  { art: <VaultArt />, label: "Commitment vault" },
  { art: <MarketArt />, label: "Market" },
];

const personas = [
  {
    kind: "operator" as const,
    title: "Community leads",
    lead: "You run a Discord, a newsletter, a fan club or a DAO.",
    body: "Your members already argue about what happens next. OpenCall turns those threads into a request queue you moderate, then into branded markets with your name and rules on them.",
  },
  {
    kind: "member" as const,
    title: "Members",
    lead: "You want a market on the question nobody listed.",
    body: "Ask it, support other requests, and commit opening liquidity when a campaign opens. If it never launches, you refund. If it does, you trade and claim from the same page.",
  },
  {
    kind: "builder" as const,
    title: "Builders and analysts",
    lead: "You need proof, not a pitch deck.",
    body: "Every number on a campaign comes from Solana. Signed briefs, decoded transactions and CSV exports let you audit what happened without trusting OpenCall.",
  },
];

const solana = [
  {
    title: "Small commitments make sense",
    body: "Each transaction in our recorded devnet run paid a network fee of 0.000005 SOL. A member can commit a few dollars without fees eating the stake.",
  },
  {
    title: "Confirms while people are watching",
    body: "Thirty-two PREDICT transactions in that run confirmed in a median of 1.5 seconds. Funding progress updates during the conversation, not after it.",
  },
  {
    title: "The market engine already lives there",
    body: "PREDICT's commitment vaults and pm-AMM markets are Solana programs. Launch is a public instruction anyone can call, so no single server decides whether a funded market opens.",
  },
  {
    title: "Your wallet holds the position",
    body: "YES and NO are ordinary SPL tokens in your wallet. Your wallet signs every financial action. OpenCall never takes custody.",
  },
];

const steps = [
  {
    title: "Request a market",
    art: <RequestsArt />,
    italic: "Ask it in plain words.",
    body: "Members post a YES or NO question with a cutoff and sources. Others support it and comment. Moderators approve the clear ones and decline the rest with a reason.",
  },
  {
    title: "Publish the rules",
    art: <BriefArt />,
    italic: "Rules first, money second.",
    body: "The named authority signs a brief: outcome conditions, sources, schedule and funding target. Its hash rides in the vault creation transaction, so the rules cannot quietly change.",
  },
  {
    title: "Commit opening liquidity",
    art: <VaultArt />,
    italic: "Fund it together.",
    body: "Members commit collateral to a PREDICT vault. A commitment is liquidity, not a bet. If the target is missed, everyone refunds in full.",
  },
  {
    title: "Launch and trade",
    art: <MarketArt />,
    italic: "Then let the market speak.",
    body: "If PREDICT accepts the vault when commitments close, it launches into a pm-AMM market. Trade YES and NO, then claim after the authority resolves.",
  },
];

const phases = [
  { name: "Funding", art: <VaultArt />, body: "Progress toward the target, the close time from the chain clock, and your refundable commitment." },
  { name: "Opening", art: <BriefArt />, body: "The opening price comes from the YES and NO commitment split, as PREDICT computes it." },
  { name: "Trading", art: <MarketArt />, body: "Quotes for all six swap directions, with fees, minimum received and price impact before you sign." },
  { name: "Settlement", art: <ResolveArt />, body: "The authority's signed outcome, cited evidence, and claims for winners and liquidity providers." },
];

const proofLink = "underline decoration-[#171612]/40 underline-offset-4 hover:decoration-[#171612]";

export default async function Landing() {
  const [stats, campaigns] = await Promise.all([serverGet<Stats>("devnet", "/stats", 60), serverGet<CampaignSummaryDto[]>("devnet", "/campaigns?limit=6", 60)]);
  const live = campaigns?.find((c) => c.state === "live") ?? campaigns?.find((c) => c.publication === "published");
  const example = campaigns?.[0];

  return (
    <LandingMotion>
      <div className="border-b border-amber/30 bg-amber/10 px-5 py-2 text-center text-sm text-amber" role="note">
        Devnet uses test tokens with no real value.
      </div>
      <MarketingHeader />
      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="glow-lime pointer-events-none absolute inset-x-0 top-0 h-[640px]" aria-hidden />
          <div className="grain pointer-events-none absolute inset-0 opacity-60" aria-hidden />
          <div className="relative mx-auto grid max-w-6xl justify-items-center gap-8 px-5 pb-16 pt-14 text-center sm:px-8 sm:pt-20 lg:pb-24">
            <p className="inline-flex items-center gap-2 rounded-md border border-line bg-panel/70 px-3 py-1.5 text-xs text-muted backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-lime" aria-hidden />
              Community markets on Solana, powered by PREDICT
            </p>
            <h1 className="max-w-4xl font-display text-ink">
              Launch prediction markets your community <em className="italic text-lime">asks for.</em>
            </h1>
            <p className="max-w-2xl text-lg text-muted sm:text-xl">
              Collect market requests, let members commit opening liquidity, and turn eligible campaigns into tradeable markets on Solana.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Cta href="/devnet/app/new">Create a community</Cta>
              <Cta href="/devnet/explore" variant="secondary">
                Explore campaigns
              </Cta>
              <Link href="/devnet/try" className="inline-flex min-h-12 items-center rounded-md px-3 text-ink underline decoration-lime underline-offset-4 hover:text-lime">
                Try on devnet
              </Link>
            </div>
            <figure className="relative mt-6 w-full">
              <div className="pointer-events-none absolute inset-x-[12%] top-[42%] hidden border-t-2 border-dashed border-line-strong lg:block" aria-hidden />
              <ol className="relative grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                {stage.map((s, i) => (
                  <li key={s.label} className="grid gap-2 rounded-xl border border-line bg-panel/90 p-3 pb-4 backdrop-blur sm:p-4">
                    <div className="mx-auto w-full max-w-[220px]">{s.art}</div>
                    <p className="flex items-center justify-center gap-2 text-sm text-muted">
                      <span className="num text-xs text-lime">0{i + 1}</span>
                      {s.label}
                    </p>
                  </li>
                ))}
              </ol>
              <figcaption className="mt-4 text-xs text-faint">Illustration of a campaign&apos;s path. Live campaigns show real chain data.</figcaption>
            </figure>
          </div>
        </section>

        {/* Problem */}
        <section id="problem" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle eyebrow="The problem" title="A question is not a funded market.">
              Collecting suggestions is easy. Finding opening liquidity and keeping everyone informed is harder. OpenCall connects requests, funding and trading on one public page.
            </SectionTitle>
            <div className="grid items-center gap-10 lg:grid-cols-[1.3fr_1fr]">
              <div className="rounded-2xl border border-line bg-panel/60 p-4 sm:p-8">
                <ProblemArt />
              </div>
              <div className="grid gap-6">
                {[
                  ["Before", "A great question sits in a chat thread. Nobody knows who would fund it, when it closes, or who decides the answer."],
                  ["After", "It has a page with signed rules, a funding target, a deadline, and a public record of every commitment and trade."],
                ].map(([title, body]) => (
                  <div key={title} className="grid gap-2 border-l-2 border-line-strong pl-5">
                    <p className="font-display text-2xl italic text-ink">{title}</p>
                    <p className="text-muted">{body}</p>
                  </div>
                ))}
                {example && (
                  <Link href={`/devnet/c/${example.workspaceSlug}/campaigns/${example.id}`} className="rounded-xl border border-line bg-panel p-5 hover:border-line-strong">
                    <Eyebrow>A real devnet campaign · {example.workspaceName}</Eyebrow>
                    <p className="mt-2 font-display text-2xl leading-snug">{example.question}</p>
                    <p className="mt-1 text-sm text-muted">{example.stateLabel}</p>
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Who it is for */}
        <section id="who" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-14 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle
              eyebrow="Who it is for"
              title={
                <>
                  Built for the people who already <em className="italic text-lime">have the questions.</em>
                </>
              }
            />
            <ul className="grid gap-5 md:grid-cols-3">
              {personas.map((p) => (
                <li key={p.title} className="grid content-start gap-4 rounded-2xl border border-line bg-panel p-7">
                  <PersonaArt kind={p.kind} />
                  <h3 className="font-display text-3xl">{p.title}</h3>
                  <p className="font-display text-xl italic text-lime">{p.lead}</p>
                  <p className="text-muted">{p.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Why Solana */}
        <section id="why-solana" className="paper scroll-mt-20">
          <div className="mx-auto grid max-w-6xl gap-14 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle
              dark
              eyebrow="Why Solana"
              title={
                <>
                  Markets need to be <em className="italic">cheap, fast and public.</em>
                </>
              }
            >
              Community markets live or die on small stakes and quick feedback. Solana is where both are true, and where PREDICT already runs.
            </SectionTitle>
            <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.2fr]">
              <div className="mx-auto w-full max-w-sm rounded-full bg-[#171612] p-6">
                <ChainArt />
              </div>
              <ul className="grid gap-4 sm:grid-cols-2">
                {solana.map((s) => (
                  <li key={s.title} className="grid content-start gap-2 rounded-xl border border-[#d9d2c0] bg-[#f8f4ea] p-6">
                    <h3 className="font-display text-2xl text-[#171612]">{s.title}</h3>
                    <p className="text-[15px] leading-relaxed text-[#4a473f]">{s.body}</p>
                  </li>
                ))}
              </ul>
            </div>
            <p className="text-center text-sm text-[#4a473f]">
              Recorded on devnet on 7 December 2026:{" "}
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
          <div className="mx-auto grid max-w-6xl gap-16 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle eyebrow="How it works" title="From request to trade.">
              Four steps, each one visible on the campaign page. Launch depends on program eligibility: PREDICT checks the commitment total and the timing on-chain.
            </SectionTitle>
            <ol className="grid gap-16 lg:gap-24">
              {steps.map((s, i) => (
                <li key={s.title} className="grid items-center gap-8 md:grid-cols-2 md:gap-16">
                  <div className={`grid gap-4 ${i % 2 ? "md:order-2" : ""}`}>
                    <p className="num text-sm text-lime">Step 0{i + 1}</p>
                    <h3 className="font-display text-4xl sm:text-5xl">{s.title}</h3>
                    <p className="font-display text-2xl italic text-muted">{s.italic}</p>
                    <p className="max-w-md text-lg text-muted">{s.body}</p>
                  </div>
                  <div className="rounded-2xl border border-line bg-panel p-8 sm:p-12">
                    <div className="mx-auto max-w-[300px]">{s.art}</div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="grid gap-6 rounded-2xl border border-lime/30 bg-lime/[0.06] p-7 sm:p-10 md:grid-cols-[1fr_auto] md:items-center">
              <div className="grid gap-4">
                <h3 className="font-display text-3xl">Try the whole thing on devnet.</h3>
                <ol className="grid gap-2 text-muted sm:grid-cols-3 sm:gap-6">
                  {["Create a test wallet in your browser.", "Get test tokens from the PREDICT faucet.", "Commit, trade or claim in a real devnet campaign."].map((t, i) => (
                    <li key={t} className="flex gap-3">
                      <span className="num text-lime">{i + 1}</span>
                      {t}
                    </li>
                  ))}
                </ol>
              </div>
              <Cta href="/devnet/try">Try on devnet</Cta>
            </div>
          </div>
        </section>

        {/* Product */}
        <section id="product" className="scroll-mt-20 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-14 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle eyebrow="The campaign page" title="One page through the entire market lifecycle.">
              Follow funding, see the opening conditions, trade outcome tokens after launch, and return for settlement or an eligible refund.
            </SectionTitle>
            <ol className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              {phases.map((p, i) => (
                <li key={p.name} className="grid content-start gap-3 rounded-2xl border border-line bg-panel p-3 sm:p-5">
                  <div className="rounded-xl bg-canvas/70 p-2 sm:p-3">{p.art}</div>
                  <p className="flex items-baseline gap-2">
                    <span className="num text-xs text-lime">0{i + 1}</span>
                    <span className="font-display text-xl sm:text-2xl">{p.name}</span>
                  </p>
                  <p className="text-sm text-muted">{p.body}</p>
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
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-24 sm:px-8 lg:grid-cols-2 lg:items-center lg:py-32">
            <div className="grid content-start gap-6">
              <Eyebrow>For communities</Eyebrow>
              <h2 className="font-display text-[clamp(2.25rem,5vw,3.75rem)] leading-[1.02]">Run markets for the audience you already have.</h2>
              <p className="max-w-lg text-lg text-muted">Review member questions, publish branded campaign links, and measure which requests become funded markets.</p>
              <ul className="grid gap-2 text-muted">
                {["A request queue with approve, decline and reasons", "Your name, logo and colour on every campaign", "Discord and signed webhook notifications", "A funnel from request to launch, with CSV export"].map((t) => (
                  <li key={t} className="flex gap-3">
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-lime" aria-hidden />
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
                  <dl className="grid grid-cols-2 gap-3">
                    {[
                      ["Communities", stats.communities],
                      ["Public campaigns", stats.publicCampaigns],
                      ["Launched markets", stats.launchedMarkets],
                      ["Confirmed transactions", stats.confirmedTransactions],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-2xl border border-line bg-panel p-6">
                        <dt className="text-sm text-muted">{label}</dt>
                        <dd className="num mt-2 font-display text-5xl text-ink">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-xs text-faint">
                    Devnet totals counted from indexed transactions on public OpenCall campaigns.
                    {stats.qaTransactions > 0 ? ` ${stats.qaTransactions} come from OpenCall test wallets and are labelled QA.` : ""}
                  </p>
                </>
              ) : (
                <p className="rounded-2xl border border-line bg-panel p-6 text-sm text-faint">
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
          <div className="mx-auto grid max-w-4xl gap-12 px-5 py-24 sm:px-8 lg:py-32">
            <SectionTitle eyebrow="FAQ" title="Questions, answered plainly." />
            <div className="grid gap-3">
              {FAQ.map((item) => (
                <details key={item.q} className="group rounded-xl border border-line bg-panel px-5 open:border-line-strong">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-left text-lg text-ink [&::-webkit-details-marker]:hidden">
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
        <section className="relative overflow-hidden border-t border-line">
          <div className="glow-lime pointer-events-none absolute inset-0" aria-hidden />
          <div className="relative mx-auto grid max-w-4xl justify-items-center gap-8 px-5 py-28 text-center sm:px-8 lg:py-36">
            <h2 className="font-display text-[clamp(2.5rem,6vw,4.75rem)] leading-[1]">
              See where every <em className="italic text-lime">commitment goes.</em>
            </h2>
            <p className="max-w-2xl text-lg text-muted">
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
