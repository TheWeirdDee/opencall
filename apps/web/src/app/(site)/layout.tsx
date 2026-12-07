import { Footer, MarketingHeader } from "@/components/chrome";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MarketingHeader />
      <main id="main" className="mx-auto w-full max-w-6xl px-5 pb-24 pt-8 sm:px-8">
        {children}
      </main>
      <Footer />
    </>
  );
}
