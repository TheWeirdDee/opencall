import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Portfolio", "Your commitments, outcome tokens and liquidity positions.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
