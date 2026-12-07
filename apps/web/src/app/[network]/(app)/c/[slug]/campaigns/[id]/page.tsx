import type { Metadata } from "next";
import type { CampaignDto, Network } from "@opencall/shared";
import { CampaignView } from "@/components/campaign/view";
import { serverGet } from "@/lib/api";

type Params = Promise<{ network: Network; slug: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { network, slug, id } = await params;
  const campaign = await serverGet<CampaignDto>(network, `/campaigns/${id}`);
  if (!campaign) return { title: "Campaign", robots: { index: false } };
  const title = campaign.question;
  const description = `${campaign.stateLabel} · ${campaign.workspaceName} on OpenCall${network === "devnet" ? " (devnet test market, no real value)" : ""}.`;
  return {
    title,
    description,
    alternates: { canonical: `/${network}/c/${slug}/campaigns/${id}` },
    robots: { index: network === "mainnet" && !campaign.qa },
    openGraph: { title, description, url: `/${network}/c/${slug}/campaigns/${id}` },
  };
}

export default async function CampaignPage({ params }: { params: Params }) {
  const { network, slug, id } = await params;
  const initial = await serverGet<CampaignDto>(network, `/campaigns/${id}`, 5);
  return <CampaignView network={network} slug={slug} id={id} initial={initial} />;
}
