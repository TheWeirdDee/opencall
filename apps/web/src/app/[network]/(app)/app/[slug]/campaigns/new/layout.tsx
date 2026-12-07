import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("New campaign", "Commission a campaign from an approved market request.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
