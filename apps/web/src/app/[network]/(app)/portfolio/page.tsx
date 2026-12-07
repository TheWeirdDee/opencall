"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { COPY, explorerTxUrl, formatUnits, sharesToDecimalString, type CampaignSummaryDto, type Decision, type PositionDto } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Button, Empty, ErrorState, Loading, PageHeader, StateBadge, Tabs } from "@/components/ui";
import { get } from "@/lib/api";
import { local } from "@/lib/format";

interface Portfolio {
  wallet: string;
  positions: { campaign: CampaignSummaryDto; actions: Decision["actions"]; position: PositionDto | null; winningSide: number }[];
  history: { signature: string; type: string; campaignId: string; question: string; detail: string | null; inputRaw: string | null; outputRaw: string | null; blockTime: string | null; finality: string }[];
  costBasis: string;
}

type Tab = "commitments" | "lp" | "outcomes" | "claims" | "history";

export default function PortfolioPage() {
  const { network, me, setChooserOpen } = useWallet();
  const [tab, setTab] = useState<Tab>("commitments");
  const query = useQuery({ queryKey: ["private", "portfolio", network, me?.wallet], queryFn: () => get<Portfolio>(network, "/portfolio"), enabled: !!me });
  if (!me) {
    return (
      <div className="grid gap-6">
        <PageHeader title="Portfolio" />
        <Empty title="Connect a wallet to view your positions." action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />
      </div>
    );
  }
  const unit = network === "devnet" ? "mUSDC" : "USDC";
  const rows = query.data?.positions ?? [];
  const filtered = rows.filter(({ position, actions }) => {
    if (!position) return tab === "commitments";
    if (tab === "commitments") return !!position.commit;
    if (tab === "lp") return !!position.lp;
    if (tab === "outcomes") return BigInt(position.yesRaw) + BigInt(position.noRaw) > 0n;
    if (tab === "claims") return actions.refund.allowed || actions.claimWinnings.allowed || actions.claimCommitter.allowed || actions.claimResiduals.allowed;
    return false;
  });
  return (
    <div className="grid gap-8">
      <PageHeader
        title="Portfolio"
        actions={
          <a className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm hover:bg-raised" href={`/api/v1/${network}/portfolio.csv`} download>
            {COPY.export}
          </a>
        }
      >
        Positions read from Solana for {network}. Cost basis is unknown: tokens can move outside OpenCall, so no profit is reported.
      </PageHeader>
      <Tabs
        label="Positions"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "commitments", label: "Commitments" },
          { id: "lp", label: "Liquidity" },
          { id: "outcomes", label: "Outcome tokens" },
          { id: "claims", label: "Claimable" },
          { id: "history", label: "History" },
        ]}
      />
      {query.isLoading ? (
        <Loading label="Loading positions" />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : tab === "history" ? (
        query.data!.history.length ? (
          <ul className="grid gap-2">
            {query.data!.history.map((h) => (
              <li key={`${h.signature}-${h.type}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-4 py-3 text-sm">
                <span>
                  {h.type.replace("_", " ")} · {h.question}
                </span>
                <span className="text-muted">
                  {h.blockTime ? local(h.blockTime) : "Pending"} ·{" "}
                  <a href={explorerTxUrl(network, h.signature)} target="_blank" rel="noopener noreferrer" className="underline">
                    {h.finality}
                  </a>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title={COPY.noHistory} />
        )
      ) : filtered.length ? (
        <ul className="grid gap-3">
          {filtered.map(({ campaign, position }) => (
            <li key={campaign.id}>
              <Link href={`/${network}/c/${campaign.workspaceSlug}/campaigns/${campaign.id}`} className="grid gap-3 rounded-card border border-line bg-panel p-5 hover:border-line-strong sm:grid-cols-[1fr_auto]">
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted">{campaign.workspaceName}</span>
                    <StateBadge state={campaign.state} label={campaign.stateLabel} />
                  </div>
                  <p className="text-ink">{campaign.question}</p>
                </div>
                {position ? (
                  <dl className="num grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:text-right">
                    {position.commit && (
                      <>
                        <dt className="text-faint">Committed</dt>
                        <dd>
                          {formatUnits(BigInt(position.commit.yesRaw) + BigInt(position.commit.noRaw))} {unit}
                          {position.commit.claimed ? " (claimed)" : ""}
                        </dd>
                      </>
                    )}
                    {position.lp && (
                      <>
                        <dt className="text-faint">LP shares</dt>
                        <dd>{sharesToDecimalString(position.lp.sharesBits)}</dd>
                      </>
                    )}
                    <dt className="text-faint">YES / NO</dt>
                    <dd>
                      {formatUnits(position.yesRaw)} / {formatUnits(position.noRaw)}
                    </dd>
                  </dl>
                ) : (
                  <p className="text-sm text-faint">Position unavailable</p>
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No positions on this network yet." />
      )}
    </div>
  );
}
