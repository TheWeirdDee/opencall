import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Accept invitation", "Join an OpenCall community as a moderator.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
