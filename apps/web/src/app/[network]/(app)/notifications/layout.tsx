import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Notifications", "Updates on requests and campaigns you follow.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
