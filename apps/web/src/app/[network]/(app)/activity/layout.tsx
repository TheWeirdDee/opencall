import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Activity", "Your OpenCall transactions on Solana, with their confirmation status.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
