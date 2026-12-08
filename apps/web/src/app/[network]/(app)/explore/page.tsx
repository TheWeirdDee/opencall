"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { CampaignSummaryDto } from "@opencall/shared";
import { CampaignCard } from "@/components/lists";
import { useWallet } from "@/components/providers";
import { Button, Empty, ErrorState, Input, Loading, PageHeader, Select } from "@/components/ui";
import { request } from "@/lib/api";

const FILTERS = [
  { value: "", label: "All states" },
  { value: "funding,target_met", label: "Funding" },
  { value: "eligible,launch_pending,launch_blocked", label: "Launching" },
  { value: "live", label: "Trading" },
  { value: "trading_ended,resolution_pending", label: "Awaiting resolution" },
  { value: "resolved", label: "Resolved" },
  { value: "refund_available", label: "Refunds open" },
];

export default function ExplorePage() {
  const { network } = useWallet();
  const [q, setQ] = useState("");
  const [state, setState] = useState("");
  const [search, setSearch] = useState("");
  const query = useInfiniteQuery({
    queryKey: ["explore", network, search, state],
    initialPageParam: "",
    refetchInterval: 15_000,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "18" });
      if (search) params.set("q", search);
      if (state) params.set("state", state);
      if (pageParam) params.set("cursor", pageParam);
      return request<CampaignSummaryDto[]>(network, `/campaigns?${params}`);
    },
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.data) ?? [];
  return (
    <div className="grid gap-8">
      <PageHeader title="Explore community prediction markets">Campaigns are public from funding through settlement. Every number comes from verified chain state. A request appears here once its community approves it and publishes a campaign.</PageHeader>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_220px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
        role="search"
      >
        <label className="sr-only" htmlFor="explore-q">
          Search questions
        </label>
        <Input id="explore-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" />
        <label className="sr-only" htmlFor="explore-state">
          Filter by state
        </label>
        <Select id="explore-state" value={state} onChange={(e) => setState(e.target.value)}>
          {FILTERS.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {query.isLoading ? (
        <Loading label="Loading campaigns" />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : !items.length ? (
        <Empty
          title="No campaigns match these filters."
          action={
            (search || state) && (
              <Button
                variant="secondary"
                onClick={() => {
                  setQ("");
                  setSearch("");
                  setState("");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((c) => (
            <CampaignCard key={c.id} network={network} campaign={c} />
          ))}
        </div>
      )}
      {query.hasNextPage && (
        <Button variant="secondary" className="justify-self-center" busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
          Load more
        </Button>
      )}
    </div>
  );
}
