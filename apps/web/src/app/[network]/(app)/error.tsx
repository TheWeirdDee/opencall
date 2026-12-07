"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { network } = useParams<{ network: string }>();
  return (
    <div className="grid content-center gap-6 py-16">
      <h1 className="font-display text-4xl tracking-tight">We could not load this page.</h1>
      <p className="text-muted">Your funds are not affected. Nothing was signed.{error.digest ? ` Reference: ${error.digest}.` : ""}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="inline-flex min-h-11 items-center rounded-full bg-lime px-5 font-medium text-lime-ink hover:bg-ink">
          Try again
        </button>
        <Link href={`/${network}/explore`} className="inline-flex min-h-11 items-center rounded-full border border-line-strong px-5 hover:bg-raised">
          Go to Explore
        </Link>
      </div>
    </div>
  );
}
