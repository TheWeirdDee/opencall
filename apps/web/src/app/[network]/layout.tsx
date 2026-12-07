import { notFound } from "next/navigation";
import { isNetwork } from "@opencall/shared";
import { Providers } from "@/components/providers";

export default async function NetworkLayout({ children, params }: { children: React.ReactNode; params: Promise<{ network: string }> }) {
  const { network } = await params;
  if (!isNetwork(network)) notFound();
  return <Providers network={network}>{children}</Providers>;
}
