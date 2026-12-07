import Link from "next/link";
import { Footer, MarketingHeader } from "@/components/chrome";

export default function NotFound() {
  return (
    <>
      <MarketingHeader />
      <main id="main" className="mx-auto grid min-h-[50vh] w-full max-w-3xl content-center gap-6 px-5 py-24 sm:px-8">
        <p className="num text-sm text-lime">404</p>
        <h1 className="font-display text-5xl tracking-tight">This page could not be found.</h1>
        <p className="text-muted">The link may be wrong, or the page may be private to a community&apos;s operators.</p>
        <div>
          <Link href="/devnet/explore" className="inline-flex min-h-12 items-center rounded-full bg-lime px-6 font-medium text-lime-ink hover:bg-ink">
            Go to Explore
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
