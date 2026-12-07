import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Campaigns", "Draft, publish and manage your community's market campaigns.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
