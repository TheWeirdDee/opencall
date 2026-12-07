import type { Metadata } from "next";
import Link from "next/link";
import { formatUnits, type CampaignDto, type Network } from "@opencall/shared";
import { serverGet } from "@/lib/api";
import { percent, relative } from "@/lib/format";

export const metadata: Metadata = { robots: { index: false } };

// Read-only card for other sites. No wallet, no cookies, no signing.
export default async function Embed({ params }: { params: Promise<{ network: Network; id: string }> }) {
  const { network, id } = await params;
  const campaign = await serverGet<CampaignDto>(network, `/campaigns/${id}`, 15);
  if (!campaign) {
    return (
      <main className="grid min-h-screen place-items-center p-6 text-sm text-muted">
        <a href={`/${network}/explore`} target="_blank" rel="noopener noreferrer" className="underline">
          This campaign is not available. Open OpenCall
        </a>
      </main>
    );
  }
  const href = `/${network}/c/${campaign.workspaceSlug}/campaigns/${campaign.id}`;
  const total = campaign.yesRaw && campaign.noRaw ? BigInt(campaign.yesRaw) + BigInt(campaign.noRaw) : null;
  return (
    <main className="grid min-h-screen content-between gap-4 rounded-card border border-line bg-panel p-5">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="inline-flex items-center gap-2" style={{ color: campaign.workspaceAccent }}>
          {campaign.workspaceLogoUrl && <img src={campaign.workspaceLogoUrl} alt="" width={24} height={24} className="h-6 w-6 rounded-sm object-contain" />}
          {campaign.workspaceName}
        </span>
        <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-amber">
          <span aria-hidden className="h-[7px] w-[7px] bg-amber" />
          {network === "devnet" ? "Devnet test market" : "Mainnet"}
        </span>
      </div>
      <h1 className="font-display text-2xl leading-tight text-ink">{campaign.question}</h1>
      <div className="flex flex-wrap items-end justify-between gap-3 text-sm">
        <div>
          <p className="text-lime">{campaign.stateLabel}</p>
          <p className="num text-muted">
            {campaign.priceYes !== null
              ? `YES ${percent(campaign.priceYes)}`
              : total !== null
                ? `${formatUnits(total)} of ${formatUnits(campaign.minTotalRaw)} committed`
                : "Chain data unavailable"}
          </p>
          <p className="text-xs text-faint">Verified on Solana {relative(campaign.lastVerifiedAt)}</p>
        </div>
        <Link href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center rounded-md bg-lime px-4 font-medium text-lime-ink">
          Open campaign
        </Link>
      </div>
    </main>
  );
}
