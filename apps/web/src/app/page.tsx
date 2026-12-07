import Link from "next/link";
import type { CampaignSummaryDto } from "@opencall/shared";
import { Footer, MarketingHeader } from "@/components/chrome";
import { serverGet } from "@/lib/api";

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

const steps = [
  {
    title: "Request a market",
    body: "Members ask a YES or NO question with a cutoff and sources. Others support it and comment.",
  },
  {
    title: "Publish the rules",
    body: "A moderator approves the request. The named authority signs the brief: outcome conditions, sources, schedule and funding target.",
  },
  {
    title: "Commit opening liquidity",
    body: "Members commit test or real collateral to a PREDICT vault. Commitments are liquidity, not bets, and are refundable if the target is missed.",
  },
  {
    title: "Launch and trade",
    body: "If the vault meets PREDICT's eligibility rules when commitments close, anyone can launch it into a pm-AMM market. Otherwise refunds open.",
  },
];

function ButtonLink({ href, children, variant = "primary" }: { href: string; children: React.ReactNode; variant?: "primary" | "secondary" }) {
  return (
    <Link
      href={href}
      className={
        variant === "primary"
          ? "inline-flex min-h-12 items-center justify-center rounded-full bg-lime px-6 font-medium text-lime-ink transition-colors hover:bg-ink"
          : "inline-flex min-h-12 items-center justify-center rounded-full border border-line-strong px-6 text-ink transition-colors hover:bg-raised"
      }
    >
      {children}
    </Link>
  );
}

function Lifecycle() {
  // Schematic only: shows the order of states, not any real balance or price.
  const nodes = ["Request", "Signed brief", "Commitment vault", "pm-AMM market", "Resolution"];
  return (
    <figure className="relative grid gap-4 rounded-card border border-line bg-panel/70 p-6 sm:p-8">
      <figcaption className="text-xs uppercase tracking-[0.18em] text-faint">Campaign lifecycle · schematic</figcaption>
      <ol className="grid gap-3">
        {nodes.map((node, i) => (
          <li key={node} className="flex items-center gap-4">
            <span className="num grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line-strong text-sm text-muted">{i + 1}</span>
            <span className="flex-1 rounded-xl border border-line bg-canvas/60 px-4 py-3 text-ink">{node}</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-faint">If the target is not met, the vault stays in step 3 and every committer can refund.</p>
    </figure>
  );
}

export default async function Landing() {
  const [stats, campaigns] = await Promise.all([serverGet<Stats>("devnet", "/stats", 60), serverGet<CampaignSummaryDto[]>("devnet", "/campaigns?limit=6", 60)]);
  const live = campaigns?.find((c) => c.state === "live") ?? campaigns?.find((c) => c.publication === "published");
  const example = campaigns?.[0];

  return (
    <>
      <div className="border-b border-amber/30 bg-amber/10 px-5 py-2 text-center text-sm text-amber" role="note">
        Devnet uses test tokens with no real value.
      </div>
      <MarketingHeader />
      <main id="main">
        {/* 1. Hero */}
        <section className="grain relative overflow-hidden">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-12 sm:px-8 lg:grid-cols-[1.25fr_1fr] lg:items-center lg:pb-28 lg:pt-20">
            <div className="grid gap-7">
              <h1 className="font-display text-[clamp(2.75rem,7vw,5.5rem)] leading-[0.95] tracking-tight text-ink">
                Launch prediction markets your community <em className="text-lime">asks for.</em>
              </h1>
              <p className="max-w-xl text-lg text-muted">
                Collect market requests, let members commit opening liquidity, and turn eligible campaigns into tradeable markets on Solana.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <ButtonLink href="/devnet/app/new">Create a community</ButtonLink>
                <ButtonLink href="/devnet/explore" variant="secondary">
                  Explore campaigns
                </ButtonLink>
                <Link href="/devnet/try" className="inline-flex min-h-12 items-center px-2 text-ink underline decoration-lime underline-offset-4 hover:text-lime">
                  Try on devnet
                </Link>
              </div>
            </div>
            <Lifecycle />
          </div>
        </section>

        {/* 2. Problem */}
        <section className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-2">
            <div className="grid content-start gap-5">
              <h2 className="font-display text-4xl leading-tight tracking-tight sm:text-5xl">A question is not a funded market.</h2>
              <p className="max-w-lg text-lg text-muted">
                Collecting suggestions is easy. Finding opening liquidity and keeping everyone informed is harder. OpenCall connects requests, funding and trading on one public page.
              </p>
            </div>
            {example ? (
              <Link href={`/devnet/c/${example.workspaceSlug}/campaigns/${example.id}`} className="grid content-start gap-3 rounded-card border border-line bg-panel p-6 hover:border-line-strong">
                <p className="text-xs uppercase tracking-[0.18em] text-faint">A real devnet campaign · {example.workspaceName}</p>
                <p className="font-display text-2xl leading-snug">{example.question}</p>
                <p className="text-sm text-muted">Status: {example.stateLabel}. Open it to see funding, rules and every transaction.</p>
              </Link>
            ) : (
              <ol className="grid content-start gap-3 text-sm">
                {[
                  ["Without OpenCall", "A question sits in a chat thread. Nobody knows who would fund it or when it closes."],
                  ["With OpenCall", "The question has a page, signed rules, a funding target, a deadline and a public record of every commitment."],
                ].map(([title, body]) => (
                  <li key={title} className="rounded-card border border-line bg-panel p-5">
                    <p className="font-medium text-ink">{title}</p>
                    <p className="mt-1 text-muted">{body}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>

        {/* 3. How it works */}
        <section className="border-t border-line" aria-labelledby="how">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8">
            <h2 id="how" className="font-display text-4xl tracking-tight sm:text-5xl">
              From request to trade.
            </h2>
            <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {steps.map((step, i) => (
                <li key={step.title} className="grid content-start gap-3 rounded-card border border-line bg-panel p-6">
                  <span className="num text-sm text-lime">0{i + 1}</span>
                  <h3 className="text-lg font-medium text-ink">{step.title}</h3>
                  <p className="text-sm text-muted">{step.body}</p>
                </li>
              ))}
            </ol>
            <p className="max-w-3xl text-sm text-muted">
              Launch depends on program eligibility. PREDICT checks the commitment total and the timing on-chain. OpenCall cannot launch a vault the program rejects, and cannot block one it accepts.
            </p>
          </div>
        </section>

        {/* 4. Product */}
        <section className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.1fr] lg:items-center">
            <div className="grid content-start gap-5">
              <h2 className="font-display text-4xl leading-tight tracking-tight sm:text-5xl">One page through the entire market lifecycle.</h2>
              <p className="max-w-lg text-lg text-muted">Follow funding, see the opening conditions, trade outcome tokens after launch, and return for settlement or an eligible refund.</p>
              <div>
                {live ? (
                  <ButtonLink href={`/devnet/c/${live.workspaceSlug}/campaigns/${live.id}`}>View a live campaign</ButtonLink>
                ) : (
                  <ButtonLink href="/devnet/explore">Explore campaigns</ButtonLink>
                )}
              </div>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2">
              {[
                ["Funding", "Progress toward the target, the close time from the chain clock, and your refundable commitment."],
                ["Opening", "The opening price comes from the YES and NO commitment split, as PREDICT computes it."],
                ["Trading", "Quotes for all six swap directions, with fees, minimum received and price impact before you sign."],
                ["Settlement", "The authority's signed outcome, cited evidence, and claims for winners and liquidity providers."],
              ].map(([title, body]) => (
                <div key={title} className="rounded-card border border-line bg-panel p-5">
                  <dt className="font-medium text-ink">{title}</dt>
                  <dd className="mt-1 text-sm text-muted">{body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 5. For communities */}
        <section className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-8">
            <div className="grid max-w-3xl gap-5">
              <h2 className="font-display text-4xl leading-tight tracking-tight sm:text-5xl">Run markets for the audience you already have.</h2>
              <p className="text-lg text-muted">Review member questions, publish branded campaign links, and measure which requests become funded markets.</p>
              <div>
                <ButtonLink href="/devnet/app/new">Create your workspace</ButtonLink>
              </div>
            </div>
            {stats ? (
              <div className="grid gap-3">
                <p className="text-xs uppercase tracking-[0.18em] text-faint">Devnet totals, counted from indexed transactions</p>
                <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {[
                    ["Communities", stats.communities],
                    ["Public campaigns", stats.publicCampaigns],
                    ["Launched markets", stats.launchedMarkets],
                    ["Confirmed transactions", stats.confirmedTransactions],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-card border border-line bg-panel p-5">
                      <dt className="text-sm text-muted">{label}</dt>
                      <dd className="num mt-1 font-display text-4xl text-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
                {stats.qaTransactions > 0 && (
                  <p className="text-xs text-faint">{stats.qaTransactions} of the confirmed transactions come from OpenCall test wallets and are labelled QA on the evidence page.</p>
                )}
              </div>
            ) : (
              <p className="text-sm text-faint">Live totals are unavailable right now. See the status page.</p>
            )}
          </div>
        </section>

        {/* 6. Trust and CTA */}
        <section className="border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-24 sm:px-8">
            <h2 className="max-w-3xl font-display text-4xl leading-tight tracking-tight sm:text-6xl">See where every commitment goes.</h2>
            <p className="max-w-2xl text-lg text-muted">
              Funding and trading use PREDICT on Solana. Your wallet signs financial actions. The named market authority resolves outcomes. Liquidity and trading involve risk.
            </p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/devnet/try">Try on devnet</ButtonLink>
              <ButtonLink href="/docs/how-it-works" variant="secondary">
                Read how it works
              </ButtonLink>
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
    </>
  );
}
