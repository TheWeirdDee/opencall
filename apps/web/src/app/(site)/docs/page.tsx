import type { Metadata } from "next";
import { pageMeta } from "@/lib/meta";
import Link from "next/link";
import { DOCS } from "@/lib/docs";

export const metadata: Metadata = pageMeta("Docs", "Guides for OpenCall community operators and members, on Solana devnet with test tokens.", "/docs");

const blurbs: Record<string, string> = {
  "/docs/getting-started": "Create a test wallet, get test tokens and take part in a devnet campaign in a few minutes.",
  "/docs/operators": "Set up a community, review requests, sign a brief, publish a vault and resolve the market.",
  "/docs/members": "Ask questions, commit opening liquidity, trade, refund and claim.",
  "/docs/how-it-works": "Requests, signed briefs, commitments, launch, trading and settlement in detail.",
  "/docs/verify": "Check a campaign's rules, signature and on-chain binding yourself.",
  "/docs/risks": "What can go wrong, and what OpenCall can and cannot do about it.",
  "/docs/faq": "Short answers to the questions people ask first.",
};

export default function Docs() {
  return (
    <div className="grid gap-10">
      <header className="grid gap-4 border-b border-line pb-8">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-faint">Documentation</p>
        <h1 className="font-display text-5xl leading-tight sm:text-6xl">
          Learn <em className="text-lime">OpenCall.</em>
        </h1>
        <p className="max-w-2xl text-lg text-muted">
          Guides for community operators and members. OpenCall runs on Solana devnet with test tokens through the PREDICT program. Mainnet transactions are not enabled.
        </p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {DOCS.flatMap((g) => g.items)
          .filter((i) => i.href !== "/docs")
          .map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="group grid h-full gap-2 rounded-xl border border-line bg-panel p-6 transition-colors hover:border-line-strong">
                <span className="flex items-center justify-between font-display text-2xl">
                  {i.label}
                  <span className="text-base text-muted transition-transform group-hover:translate-x-1" aria-hidden>
                    →
                  </span>
                </span>
                <span className="text-sm text-muted">{blurbs[i.href]}</span>
              </Link>
            </li>
          ))}
      </ul>
      <div className="grid gap-3 rounded-xl border border-lime/30 bg-lime/[0.06] p-6 sm:flex sm:items-center sm:justify-between">
        <p className="text-ink">The fastest way to understand OpenCall is to use it.</p>
        <Link href="/devnet/try" className="inline-flex min-h-11 items-center justify-center rounded-md bg-lime px-5 font-medium text-lime-ink hover:bg-ink">
          Try on devnet
        </Link>
      </div>
    </div>
  );
}
