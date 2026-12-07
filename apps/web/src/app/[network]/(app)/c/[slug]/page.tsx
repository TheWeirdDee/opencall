import type { Metadata } from "next";
import type { Network, WorkspaceDto } from "@opencall/shared";
import { CommunityView } from "@/components/community";
import { serverGet } from "@/lib/api";

type Params = Promise<{ network: Network; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { network, slug } = await params;
  const workspace = await serverGet<WorkspaceDto>(network, `/workspaces/${slug}`);
  if (!workspace) return { title: "Community", robots: { index: false } };
  return {
    title: workspace.name,
    description: workspace.description || `${workspace.name} prediction market requests and campaigns on OpenCall.`,
    alternates: { canonical: `/${network}/c/${workspace.slug}` },
    robots: { index: network === "mainnet" },
  };
}

export default async function CommunityPage({ params }: { params: Params }) {
  const { slug } = await params;
  return <CommunityView slug={slug} />;
}
