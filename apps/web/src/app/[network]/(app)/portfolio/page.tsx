"use client";

import Link from "next/link";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { COPY, explorerTxUrl, formatUnits, sharesToDecimalString, type CampaignSummaryDto, type Decision, type PositionDto } from "@opencall/shared";
import { useUnit, useWallet } from "@/components/providers";
import { Button, Empty, ErrorState, LinkButton, Loading, PageHeader, StateBadge, Tabs, Notice } from "@/components/ui";
import { request } from "@/lib/api";
import { local } from "@/lib/format";

interface Portfolio {
  wallet: string;
  positions: { campaign: CampaignSummaryDto; actions: Decision["actions"]; position: PositionDto | null; winningSide: number }[];
  history: { signature: string; type: string; campaignId: string; question: string; detail: string | null; inputRaw: string | null; outputRaw: string | null; blockTime: string | null; finality: string }[];
  costBasis: string;
  holdingsComplete: boolean;
}

type Tab = "commitments" | "lp" | "outcomes" | "claims" | "history";

export default function PortfolioPage() {
  const { network, me, setChooserOpen } = useWallet();
  const [chosen, setChosen] = useState<Tab | null>(null);
  const unit = useUnit();
  const query = useInfiniteQuery({
    queryKey: ["private", "portfolio", network, me?.wallet],
    initialPageParam: "",
    queryFn: ({ pageParam }) => request<Portfolio>(network, `/portfolio${pageParam ? `?cursor=${pageParam}` : ""}`),
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
    enabled: !!me,
    refetchInterval: 30_000,
  });
  if (!me) {
    return (
      <div className="grid gap-6">
        <PageHeader title="Portfolio" />
        <Empty title="Connect a wallet to view your positions." action={<Button onClick={() => setChooserOpen(true)}>Connect wallet</Button>} />
      </div>
    );
  }
  const rows = query.data?.pages.flatMap((page) => page.data.positions) ?? [];
  const history = query.data?.pages[0]?.data.history ?? [];
  const inTab = (tab: Tab, { position, actions, winningSide }: (typeof rows)[number]) => {
    if (!position) return tab === "commitments";
    if (tab === "commitments") return !!position.commit;
    if (tab === "lp") return !!position.lp;
    if (tab === "outcomes") return BigInt(position.yesRaw) + BigInt(position.noRaw) > 0n;
    if (tab === "claims") {
      const unclaimed = position.commit && !position.commit.claimed;
      const winning = winningSide === 1 ? position.yesRaw : winningSide === 2 ? position.noRaw : "0";
      return (unclaimed && (actions.refund.allowed || actions.claimCommitter.allowed)) ||
        (actions.claimWinnings.allowed && BigInt(winning) > 0n) ||
        (actions.claimResiduals.allowed && position.lp && (BigInt(position.lp.pendingYesRaw) > 0n || BigInt(position.lp.pendingNoRaw) > 0n));
    }
    return false;
  };
  const count = (t: Tab) => (t === "history" ? history.length : rows.filter((r) => inTab(t, r)).length);
  // Open the first tab that has something in it, until the visitor picks one, so a trade is never
  // hidden behind an empty Commitments tab.
  const order: Tab[] = ["commitments", "lp", "outcomes", "claims", "history"];
  const tab = chosen ?? (query.data ? (order.find((t) => count(t) > 0) ?? "commitments") : "commitments");
  const filtered = rows.filter((r) => inTab(tab, r));
  const label = (t: Tab, text: string) => (query.data && t !== "history" ? `${text} (${count(t)})` : text);
  const empty: Record<Tab, string> = {
    commitments: "No liquidity commitments yet.",
    lp: "No liquidity positions yet. Commitments become liquidity when a market launches.",
    outcomes: "No YES or NO tokens yet. Buy them on a live market.",
    claims: "Nothing to claim right now.",
    history: COPY.noHistory,
  };
  return (
    <div className="grid gap-8">
      <PageHeader
        title="Portfolio"
        actions={
          <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`/api/v1/${network}/portfolio.csv`} download>
            {COPY.export}
          </a>
        }
      >
        Positions read from Solana for {network}. Cost basis is unknown: tokens can move outside OpenCall, so no profit is reported.
      </PageHeader>
      {query.data?.pages.some((page) => !page.data.holdingsComplete) && (
        <Notice tone="amber">Token holdings could not be fully checked. Some transferred positions may be missing. Refresh to try again.</Notice>
      )}
      <Tabs
        label="Positions"
        value={tab}
        onChange={setChosen}
        tabs={[
          { id: "commitments", label: label("commitments", "Commitments") },
          { id: "lp", label: label("lp", "Liquidity") },
          { id: "outcomes", label: label("outcomes", "Outcome tokens") },
          { id: "claims", label: label("claims", "Claimable") },
          { id: "history", label: "History" },
        ]}
      />
      {query.isLoading ? (
        <Loading label="Loading positions" />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : tab === "history" ? (
        history.length ? (
          <ul className="grid gap-2">
            {history.map((h) => (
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
        <Empty title={empty[tab]} action={tab === "outcomes" || tab === "commitments" ? <LinkButton variant="secondary" href={`/${network}/explore`}>Explore campaigns</LinkButton> : undefined} />
      )}
      {query.hasNextPage && tab !== "history" && (
        <Button variant="secondary" className="justify-self-start" busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>Load more positions</Button>
      )}
    </div>
  );
}
