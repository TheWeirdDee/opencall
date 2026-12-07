import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Settings", "Your wallet, test wallet and notification preferences.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
