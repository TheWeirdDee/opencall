import Link from "next/link";

export default function AppNotFound() {
  return (
    <div className="grid content-center gap-6 py-16">
      <h1 className="font-display text-4xl tracking-tight">This page could not be found.</h1>
      <p className="text-muted">It may not exist, or it may be private to a community&apos;s operators.</p>
      <div>
        <Link href="/devnet/explore" className="inline-flex min-h-11 items-center rounded-full bg-lime px-5 font-medium text-lime-ink hover:bg-ink">
          Go to Explore
        </Link>
      </div>
    </div>
  );
}
