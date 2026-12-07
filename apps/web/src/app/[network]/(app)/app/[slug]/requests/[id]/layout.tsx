import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Review request", "Approve, decline or commission a market request.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
