import { AppHeader } from "@/components/app-header";
import { Footer } from "@/components/chrome";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppHeader />
      <main id="main" className="mx-auto min-h-[70vh] w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
        {children}
      </main>
      <Footer />
    </>
  );
}
