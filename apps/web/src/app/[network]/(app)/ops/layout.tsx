import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Operations", "Platform operator diagnostics.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
