import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Community dashboard", "Requests, campaigns and resolution for your OpenCall community.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
