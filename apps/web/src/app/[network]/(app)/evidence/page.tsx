"use client";

import Link from "next/link";
import { FeaturedWalkthrough } from "@/components/featured-walkthrough";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { formatUnits, type ChainEventDto } from "@opencall/shared";
import { useWallet } from "@/components/providers";
import { Badge, Button, Empty, ErrorState, Input, Loading, PageHeader, Panel, Select } from "@/components/ui";
import { request } from "@/lib/api";
import { local, short } from "@/lib/format";

const TYPES = ["", "create_vault", "commit", "launch", "claim_lp", "refund", "swap", "deposit_lp", "withdraw_lp", "redeem_pair", "claim_residuals", "resolve", "claim_winnings"];

export default function EvidencePage() {
  const { network } = useWallet();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const query = useInfiniteQuery({
    queryKey: ["evidence-ledger", network, search, type],
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "50" });
      if (search) params.set("q", search);
      if (type) params.set("type", type);
      if (pageParam) params.set("cursor", pageParam);
      return request<ChainEventDto[]>(network, `/evidence?${params}`);
    },
    getNextPageParam: (last) => last.meta.nextCursor ?? undefined,
  });
  const rows = query.data?.pages.flatMap((p) => p.data) ?? [];
  const csvParams = new URLSearchParams({ ...(search ? { q: search } : {}), ...(type ? { type } : {}) });
  return (
    <div className="grid gap-8">
      <PageHeader
        title="Public evidence"
        actions={
          <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`/api/v1/${network}/evidence.csv?${csvParams}`} download>
            Download evidence CSV
          </a>
        }
      >
        Every row is a confirmed {network} transaction on a public OpenCall campaign, decoded from the PREDICT program&apos;s instructions and token movements. Rows marked QA come from
        QA workspaces; showcase rows are classified separately as OpenCall team activity. Rows marked &ldquo;Submitted outside OpenCall&rdquo; were signed without an OpenCall operation record; they are not evidence of outside users. Launches are permissionless and usually sent by OpenCall&apos;s keeper.
      </PageHeader>
      {network === "devnet" && <FeaturedWalkthrough />}
      <Panel className="grid gap-2 text-sm text-muted">
        <p>
          <strong className="text-ink">Method.</strong> The indexer reads each linked vault and market address, decodes PREDICT instructions, and records token deltas. Confirmed rows are
          upgraded to finalized; transactions that never finalize are marked dropped and excluded from totals.
        </p>
        <p>
          <strong className="text-ink">Limits.</strong> Only campaigns published through OpenCall are covered. Gaps in the index are shown on each campaign. Fees are reported only when the
          token movements make them unambiguous.
        </p>
      </Panel>
      <form
        role="search"
        className="grid gap-3 sm:grid-cols-[1fr_220px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <label htmlFor="ev-q" className="sr-only">
          Search by campaign ID, vault, market or transaction signature
        </label>
        <Input id="ev-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Campaign ID, vault, market or signature" />
        <label htmlFor="ev-type" className="sr-only">
          Action type
        </label>
        <Select id="ev-type" value={type} onChange={(e) => setType(e.target.value)}>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t ? t.replace("_", " ") : "All actions"}
            </option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>
      {query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : !rows.length ? (
        <Empty title="No confirmed transactions match." />
      ) : (
        <div className="overflow-x-auto rounded-card border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <caption className="sr-only">Confirmed transactions</caption>
            <thead className="text-left text-xs uppercase tracking-wide text-faint">
              <tr>
                <th className="px-4 py-3 font-normal">Action</th>
                <th className="px-4 py-3 font-normal">Campaign</th>
                <th className="px-4 py-3 font-normal">Wallet</th>
                <th className="px-4 py-3 text-right font-normal">In / out (raw ÷ 10⁶)</th>
                <th className="px-4 py-3 font-normal">Time</th>
                <th className="px-4 py-3 font-normal">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.signature}-${r.type}`} className="border-t border-line">
                  <td className="px-4 py-3">
                    <Link href={`/${network}/evidence/${r.signature}`} className="underline decoration-line-strong">
                      {r.type.replace("_", " ")}
                    </Link>
                    <span className="ml-2 inline-flex gap-1">
                      {r.classification === "qa" && <Badge tone="amber">QA</Badge>}
                      {r.classification === "staff" && <Badge tone="amber">OpenCall team</Badge>}
                      {!r.attributed && <Badge>{r.type === "launch" ? "Permissionless launch" : "Submitted outside OpenCall"}</Badge>}
                    </span>
                  </td>
                  <td className="max-w-64 truncate px-4 py-3 text-muted" title={r.question ?? ""}>
                    {r.question}
                  </td>
                  <td className="px-4 py-3 font-mono">{short(r.actor)}</td>
                  <td className="num px-4 py-3 text-right">
                    {r.inputRaw ? formatUnits(r.inputRaw) : "—"} / {r.outputRaw ? formatUnits(r.outputRaw) : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted">{r.blockTime ? local(r.blockTime) : "Pending"}</td>
                  <td className="px-4 py-3">{r.status === "failed" ? <Badge tone="danger">failed</Badge> : <span className="text-muted">{r.finality}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
