import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Your communities", "Communities you run or moderate on OpenCall.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
