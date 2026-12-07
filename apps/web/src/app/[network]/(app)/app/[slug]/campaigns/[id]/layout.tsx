import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Manage campaign", "Edit the brief, sign it and create the commitment vault.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
