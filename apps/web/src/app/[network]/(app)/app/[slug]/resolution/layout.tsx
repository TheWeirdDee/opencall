import { pageMeta } from "@/lib/meta";

export const metadata = pageMeta("Resolution", "Markets waiting for their authority to resolve them.", undefined, { index: false });

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
