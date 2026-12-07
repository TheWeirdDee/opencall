import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Resolve market", "Review evidence, sign the outcome and resolve the market.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
