"use client";

import Link from "next/link";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="mx-auto grid min-h-[60vh] w-full max-w-3xl content-center gap-6 px-5 py-24 sm:px-8">
      <h1 className="font-display text-5xl tracking-tight">We could not load this page.</h1>
      <p className="text-muted">Your funds are not affected. Try again, or check the status page.{error.digest ? ` Reference: ${error.digest}.` : ""}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="inline-flex min-h-12 items-center rounded-full bg-lime px-6 font-medium text-lime-ink hover:bg-ink">
          Try again
        </button>
        <Link href="/status" className="inline-flex min-h-12 items-center rounded-full border border-line-strong px-6 hover:bg-raised">
          Status
        </Link>
      </div>
    </main>
  );
}
