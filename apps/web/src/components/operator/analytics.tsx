"use client";

// Workspace analytics: funnel, conversion, activity and CSV export.
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "@opencall/shared";
import { request } from "@/lib/api";
import { local } from "@/lib/format";
import { useUnit, useWallet } from "../providers";
import { Empty, ErrorState, Loading, PageHeader, Select, Stat } from "../ui";
import { useOperatorWorkspace } from "./shell";

interface Analytics {
  cohort: { basis: string; from: string | null; to: string | null };
  funnel: { requested: number; approved: number; published: number; launched: number; traded: number; resolved: number };
  conversion: { requestToLaunch: { numerator: number; denominator: number }; funding: { numerator: number; denominator: number; pending: number } };
  activity: { activeWallets: number; commitments: number; trades: number; directSwaps: number; volumeRaw: string; feeDaoRaw: string | null; feeCreatorRaw: string | null; unknownFeeTrades: number; feesComplete: boolean; refunds: number };
  operators: { withTwoOrMoreCampaigns: number; total: number; qa: boolean; classification: "qa" | "staff" | "unclassified" };
  coverage: { gaps: number; unfinalizedEvents: number; lastIndexedAt: string | null };
  campaigns: { id: string; question: string; state: string; committedRaw: string; trades: number; volumeRaw: string; wallets: number }[];
}

/** A fee total is a lower bound when some trades' fees could not be decoded. */
const feeValue = (raw: string | null, complete: boolean) => (raw === null ? "Unknown" : complete ? formatUnits(raw) : `At least ${formatUnits(raw)}`);
const feeHint = (unknown: number) => (unknown ? `${unknown} trade${unknown === 1 ? "" : "s"} with an unknown fee are not included.` : undefined);
const ratio = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}% (${n} of ${d})` : "No data yet");

export function AnalyticsView({ slug }: { slug: string }) {
  const { network } = useWallet();
  const ws = useOperatorWorkspace(slug);
  const [range, setRange] = useState<"all" | "30" | "7">("all");
  const [attribution, setAttribution] = useState<"all" | "app" | "external">("all");
  const params = new URLSearchParams({ attribution });
  if (range !== "all") params.set("from", new Date(Date.now() - Number(range) * 86_400_000).toISOString());
  const query = useQuery({ queryKey: ["analytics", network, ws?.id, range, attribution], queryFn: () => request<Analytics>(network, `/workspaces/${ws!.id}/analytics?${params}`), enabled: !!ws });
  const unit = useUnit();
  if (!ws) return null;
  const a = query.data?.data;
  return (
    <div className="grid gap-6">
      <PageHeader
        title="Analytics"
        actions={
          <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`/api/v1/${network}/workspaces/${ws.id}/analytics.csv?${params}`} download>
            Download CSV
          </a>
        }
      >
        Computed from indexed, confirmed {network} transactions. Unknown values are shown as unknown, never as zero.
      </PageHeader>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Requests created</span>
          <Select value={range} onChange={(e) => setRange(e.target.value as typeof range)}>
            <option value="all">All time</option>
            <option value="30">Last 30 days</option>
            <option value="7">Last 7 days</option>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Transactions</span>
          <Select value={attribution} onChange={(e) => setAttribution(e.target.value as typeof attribution)}>
            <option value="all">All</option>
            <option value="app">Through OpenCall</option>
            <option value="external">Outside OpenCall</option>
          </Select>
        </label>
      </div>
      {query.isLoading ? (
        <Loading />
      ) : query.error || !a ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : (
        <>
          <p className="text-xs text-faint">
            {a.cohort.basis} As of {local(query.data!.meta.asOf)}. Last indexed {a.coverage.lastIndexedAt ? local(a.coverage.lastIndexedAt) : "never"}.
            {a.coverage.gaps > 0 ? ` ${a.coverage.gaps} index gap(s) open: totals may be incomplete.` : ""}
          </p>
          <section aria-labelledby="funnel" className="grid gap-3">
            <h2 id="funnel" className="font-medium">
              Request funnel
            </h2>
            <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {(
                [
                  ["Requested", a.funnel.requested],
                  ["Approved", a.funnel.approved],
                  ["Published", a.funnel.published],
                  ["Launched", a.funnel.launched],
                  ["Traded", a.funnel.traded],
                  ["Resolved", a.funnel.resolved],
                ] as const
              ).map(([label, n]) => (
                <li key={label} className="rounded-xl border border-line p-4">
                  <p className="text-xs text-faint">{label}</p>
                  <p className="num text-2xl">{n}</p>
                </li>
              ))}
            </ol>
          </section>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Request to launch" value={ratio(a.conversion.requestToLaunch.numerator, a.conversion.requestToLaunch.denominator)} />
            <Stat label="Funding success" value={ratio(a.conversion.funding.numerator, a.conversion.funding.denominator)} hint={a.conversion.funding.pending ? `${a.conversion.funding.pending} still funding` : undefined} />
            <Stat label="Active wallets" value={a.activity.activeWallets} />
            <Stat label={`Trading volume (${unit})`} value={formatUnits(a.activity.volumeRaw)} hint={`${a.activity.trades} trades, ${a.activity.directSwaps} outcome-to-outcome`} />
            <Stat label="Commitments" value={a.activity.commitments} />
            <Stat label="Refunds" value={a.activity.refunds} />
            <Stat label={`Fees to DAO (${unit})`} value={feeValue(a.activity.feeDaoRaw, a.activity.feesComplete)} hint={feeHint(a.activity.unknownFeeTrades)} />
            <Stat label={`Fees to creator (${unit})`} value={feeValue(a.activity.feeCreatorRaw, a.activity.feesComplete)} hint={feeHint(a.activity.unknownFeeTrades)} />
            <Stat
              label="Repeat operators"
              value={a.operators.qa ? "Not counted" : ratio(a.operators.withTwoOrMoreCampaigns, a.operators.total)}
              hint={
                a.operators.classification === "qa"
                  ? "This is a QA workspace: its campaigns are tests."
                  : a.operators.classification === "staff"
                    ? "The OpenCall team runs this workspace, so it is not counted as a returning operator."
                    : "Wallets that published two or more campaigns here."
              }
            />
          </dl>
          {a.activity.commitments + a.activity.trades + a.activity.refunds === 0 && <Empty title="No confirmed activity in this date range." />}
          {a.campaigns.length > 0 && (
            <div className="overflow-x-auto rounded-card border border-line">
              <table className="w-full min-w-[640px] text-sm">
                <caption className="sr-only">Campaign metrics</caption>
                <thead className="text-left text-xs uppercase tracking-wide text-faint">
                  <tr>
                    <th className="px-4 py-3 font-normal">Campaign</th>
                    <th className="px-4 py-3 font-normal">State</th>
                    <th className="px-4 py-3 text-right font-normal">Committed</th>
                    <th className="px-4 py-3 text-right font-normal">Trades</th>
                    <th className="px-4 py-3 text-right font-normal">Volume</th>
                    <th className="px-4 py-3 text-right font-normal">Wallets</th>
                  </tr>
                </thead>
                <tbody>
                  {a.campaigns.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="max-w-72 truncate px-4 py-3">
                        <Link href={`/${network}/app/${slug}/campaigns/${c.id}`} className="underline decoration-line-strong">
                          {c.question}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted">{c.state.replaceAll("_", " ")}</td>
                      <td className="num px-4 py-3 text-right">{formatUnits(c.committedRaw)}</td>
                      <td className="num px-4 py-3 text-right">{c.trades}</td>
                      <td className="num px-4 py-3 text-right">{formatUnits(c.volumeRaw)}</td>
                      <td className="num px-4 py-3 text-right">{c.wallets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- settings */
