import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Requests", "Review market requests from your members.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
