import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Public evidence", "Every confirmed transaction on public OpenCall campaigns, decoded from Solana.");

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
