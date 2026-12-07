import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Community settings", "Branding, members, webhooks and ownership for your community.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
