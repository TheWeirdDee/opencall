import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Analytics", "Funnel, funding and trading figures from indexed Solana transactions.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
