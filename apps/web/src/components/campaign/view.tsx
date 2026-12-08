"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { COPY, STATE_LABELS, explorerTxUrl, formatUnits, type CampaignDto, type Network } from "@opencall/shared";
import { get, send } from "@/lib/api";
import { amount, duration, local, percent, relative, short, utc } from "@/lib/format";
import { useUnit, useWallet } from "../providers";
import { Address, Badge, Button, CopyButton, Empty, ErrorState, Field, Input, Loading, Notice, Outcome, Panel, Progress, Select, Stat, StateBadge, Tabs, Textarea } from "../ui";
import { ClaimLp, ClaimWinnings, CommitForm, LaunchRescue, LiquidityPanel, RefundCard, TradeAndLiquidity } from "./actions";
import { useCampaign, useHistory, usePosition, type HistoryDto } from "./hooks";

const EVENT_LABELS: Record<string, string> = {
  create_vault: "Vault created",
  commit: "Commitment",
  launch: "Market launched",
  claim_lp: "LP position claimed",
  refund: "Refund",
  swap: "Trade",
  deposit_lp: "Liquidity added",
  withdraw_lp: "Liquidity withdrawn",
  redeem_pair: "Pair redeemed",
  claim_residuals: "LP residuals claimed",
  resolve: "Resolved",
  claim_winnings: "Winnings claimed",
};

export function CampaignView({ network, slug, id, initial }: { network: Network; slug: string; id: string; initial: CampaignDto | null }) {
  const { wallet } = useWallet();
  const query = useCampaign(network, id, initial);
  const campaign = query.data;
  const position = usePosition(network, id, wallet?.address, !!campaign?.vaultAddress);
  const [tab, setTab] = useState<"rules" | "activity" | "evidence" | "share">("rules");
  const unit = useUnit();

  if (query.isLoading) return <Loading label="Loading campaign" />;
  if (query.error || !campaign) return <ErrorState error={query.error} retry={() => query.refetch()} />;

  const { decision } = campaign;
  const state = decision.state;
  const isFunding = ["funding", "target_met"].includes(state);
  const isTrading = ["live", "trading_ended", "resolution_pending", "resolved"].includes(state);
  const resolvedExternally = state === "resolved" && !campaign.brief;

  return (
    // One action card, placed by the grid: under the summary on small screens, in the sidebar on large
    // ones. A single instance keeps an operation's result visible when the window is resized.
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div className="grid min-w-0 content-start gap-6 lg:col-start-1 lg:row-start-1">
        <header className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Link href={`/${network}/c/${slug}`} className="inline-flex items-center gap-2 hover:underline" style={{ color: campaign.workspaceAccent }}>
              {campaign.workspaceLogoUrl && <img src={campaign.workspaceLogoUrl} alt="" width={28} height={28} className="h-7 w-7 rounded-md object-contain" />}
              {campaign.workspaceName}
            </Link>
            <span className="text-faint" aria-hidden>
              /
            </span>
            <StateBadge state={state} label={decision.label} />
            {campaign.classification === "qa" && <Badge tone="amber">QA test campaign</Badge>}
            {campaign.classification === "staff" && <Badge tone="amber">Run by the OpenCall team</Badge>}
            {decision.overlays.includes("stale") && <Badge tone="amber">Data may be stale</Badge>}
          </div>
          <h1 className="font-display text-4xl leading-[1.05] tracking-tight text-ink sm:text-5xl">{campaign.question}</h1>
          <p className="text-sm text-muted">
            Verified on Solana {relative(campaign.lastVerifiedAt)} {campaign.lastSlot ? `at slot ${campaign.lastSlot}` : ""}. {network === "devnet" ? "Devnet test tokens." : ""}
          </p>
        </header>

        {campaign.quarantineReason && (
          <Notice tone="danger" title="This campaign is under review">
            Its on-chain data does not match its signed brief: {campaign.quarantineReason}. Existing claims and refunds remain available.
          </Notice>
        )}
        <Notice tone={state === "launch_blocked" ? "danger" : ["refund_available", "trading_ended"].includes(state) ? "amber" : "neutral"}>
          {resolvedExternally ? "Resolved on-chain. No matching OpenCall evidence record is available." : decision.message}
        </Notice>

        <Panel className="grid gap-6">
          {isFunding || (!isTrading && campaign.vault) ? <FundingSummary campaign={campaign} unit={unit} /> : null}
          {isTrading && <TradingSummary campaign={campaign} unit={unit} />}
          {!campaign.vault && <p className="text-sm text-muted">{COPY.unavailable}</p>}
        </Panel>

      </div>

      <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <div className="lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8rem)] lg:overflow-y-auto lg:overscroll-contain lg:rounded-card">
          <ActionCard campaign={campaign} position={position.data} />
        </div>
      </aside>

      <div className="grid min-w-0 content-start gap-6 lg:col-start-1 lg:row-start-2">
        <Tabs
          label="Campaign details"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "rules", label: "Rules" },
            { id: "activity", label: "Activity" },
            { id: "evidence", label: "Evidence" },
            { id: "share", label: "Share" },
          ]}
        />
        <div role="tabpanel" aria-label={tab}>
          {tab === "rules" && <Rules campaign={campaign} />}
          {tab === "activity" && <Activity network={network} id={id} unit={unit} />}
          {tab === "evidence" && <Evidence campaign={campaign} />}
          {tab === "share" && <Share campaign={campaign} slug={slug} />}
        </div>
      </div>
    </div>
  );
}

function FundingSummary({ campaign, unit }: { campaign: CampaignDto; unit: string }) {
  const vault = campaign.vault!;
  const yes = BigInt(vault.yesRaw);
  const no = BigInt(vault.noRaw);
  const total = yes + no;
  const target = BigInt(vault.minTotalRaw);
  const remaining = campaign.chainNow ? vault.commitEndTs - campaign.chainNow : null;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Committed</p>
          <p className="num text-3xl text-ink">
            {formatUnits(total)} <span className="text-lg text-muted">/ {formatUnits(target)} {unit}</span>
          </p>
        </div>
        {remaining !== null && remaining > 0 && (
          <p className="text-sm text-muted">
            Closes in {duration(remaining)} · {utc(vault.commitEndTs)}
          </p>
        )}
      </div>
      <Progress value={total} max={target} label="Funding progress" />
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="YES side" value={amount(yes, unit)} />
        <Stat label="NO side" value={amount(no, unit)} />
        <Stat label="Commitments" value={vault.commitCount} />
        <Stat label="Opening YES price" value={total > 0n ? percent(Math.min(0.99, Math.max(0.01, Number(yes) / Number(total)))) : "Unavailable"} hint="Estimate from side ratio; the program sets it at launch." />
      </dl>
      {total > 0n && (yes === 0n || no === 0n) && (
        <Notice tone="amber">All commitments are on one side. Launch is not guaranteed and the opening price would sit at the program's limit.</Notice>
      )}
    </div>
  );
}

function TradingSummary({ campaign, unit }: { campaign: CampaignDto; unit: string }) {
  const market = campaign.market;
  const history = useHistory(campaign.network, campaign.id);
  if (!market) return <p className="text-sm text-muted">Verifying the linked market account.</p>;
  const volume = (history.data?.events ?? []).filter((e) => e.type === "swap").reduce((sum, e) => sum + BigInt(e.collateralRaw ?? 0), 0n);
  const lastSample = history.data?.samples?.at(-1);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {market.resolved ? (
          <div>
            <p className="text-sm text-muted">Outcome</p>
            <div className="mt-1 flex items-center gap-2 text-3xl">
              {campaign.decision.winner ? <Outcome side={campaign.decision.winner} /> : "Unavailable"}
            </div>
          </div>
        ) : (
          <div>
            {market.priceYes !== null ? (
              <>
                <p className="text-sm text-muted">Indicative YES price</p>
                <p className="num text-3xl text-ink">{percent(market.priceYes)}</p>
              </>
            ) : lastSample ? (
              <>
                <p className="text-sm text-muted">Last YES price before trading closed</p>
                <p className="num text-3xl text-ink">{(lastSample.priceBps / 100).toFixed(1)}%</p>
              </>
            ) : (
              <>
                <p className="text-sm text-muted">YES price</p>
                <p className="text-3xl text-muted">Trading closed</p>
              </>
            )}
          </div>
        )}
        <p className="text-sm text-muted">Trading ends {utc(market.endTs)}</p>
      </div>
      <PriceChart history={history.data} />
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Opening price" value={campaign.vault?.openingPriceBps ? `${(campaign.vault.openingPriceBps / 100).toFixed(1)}%` : "Unavailable"} />
        <Stat label="Indexed volume" value={amount(volume, unit)} hint="Collateral leg of indexed trades." />
        <Stat label="YES reserve" value={formatUnits(market.reserveYesRaw)} />
        <Stat label="NO reserve" value={formatUnits(market.reserveNoRaw)} />
      </dl>
      <p className="text-xs text-faint">Prices are market estimates, not forecasts. Liquidity in pm-AMM shrinks as the end approaches.</p>
    </div>
  );
}

function PriceChart({ history }: { history: HistoryDto | undefined }) {
  const points = (history?.samples ?? []).map((s) => ({ t: new Date(s.at).getTime(), p: s.priceBps / 100 }));
  if (points.length < 2) return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">Not enough price history yet</p>;
  return (
    <figure className="grid gap-2">
      <div className="h-56 w-full">
        <ResponsiveContainer>
          <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid stroke="#33332d" vertical={false} />
            <XAxis dataKey="t" type="number" domain={["dataMin", "dataMax"]} scale="time" tickFormatter={(t) => new Date(t).toISOString().slice(11, 16)} stroke="#8f8c80" fontSize={11} />
            <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} stroke="#8f8c80" fontSize={11} />
            <Tooltip contentStyle={{ background: "#1a1a18", border: "1px solid #33332d", borderRadius: 12 }} labelFormatter={(t) => local(new Date(Number(t)))} formatter={(v) => [`${Number(v).toFixed(1)}%`, "YES"]} />
            <Line type="stepAfter" dataKey="p" stroke="#d3f36c" dot={false} strokeWidth={2} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <figcaption className="text-xs text-faint">
        {points.length} samples of the indicative YES price from verified on-chain reserves. Times in UTC. Gaps are periods without samples, not interpolated trades.
      </figcaption>
    </figure>
  );
}

/** What this wallet has committed, and what happens to it next, in plain steps. */
function YourCommitment({ campaign, position }: { campaign: CampaignDto; position: import("@opencall/shared").PositionDto | undefined }) {
  const unit = useUnit();
  const commit = position?.commit;
  if (!commit) return null;
  const yes = BigInt(commit.yesRaw);
  const no = BigInt(commit.noRaw);
  if (yes + no === 0n) return null;
  const sides = [yes > 0n ? `${amount(yes, unit)} on YES` : null, no > 0n ? `${amount(no, unit)} on NO` : null].filter(Boolean).join(" and ");
  const closes = campaign.commitEndTs ? utc(campaign.commitEndTs) : "the end of the commitment window";
  return (
    <Notice tone="lime" title={`You committed ${amount(yes + no, unit)}`}>
      <p>{sides}. Nothing else is needed from you until commitments close.</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>Commitments close at {closes}. You can add more until then.</li>
        <li>
          If the campaign reaches its {amount(campaign.minTotalRaw, unit)} target, the market launches on its own and trading opens on this page. Come back to claim your liquidity position.
        </li>
        <li>If it does not reach the target, come back after the window closes to claim a full refund.</li>
      </ol>
    </Notice>
  );
}

function ActionCard({ campaign, position }: { campaign: CampaignDto; position: import("@opencall/shared").PositionDto | undefined }) {
  const { network } = useWallet();
  const unit = useUnit();
  const state = campaign.decision.state;
  let body: React.ReactNode;
  let title = "Take part";
  if (state === "funding" || state === "target_met") {
    title = "Commit opening liquidity";
    body = <CommitForm campaign={campaign} position={position} />;
  } else if (state === "live") {
    title = "Trade outcome tokens";
    body = (
      <div className="grid gap-4">
        <ClaimLp campaign={campaign} position={position} />
        <TradeAndLiquidity campaign={campaign} position={position} />
      </div>
    );
  } else if (state === "refund_available") {
    title = "Refund";
    body = <RefundCard campaign={campaign} position={position} />;
  } else if (["eligible", "launch_pending", "launch_blocked"].includes(state)) {
    title = "Launch";
    body = (
      <div className="grid gap-3 text-sm text-muted">
        <p>{state === "eligible" ? "Commitments closed. Checking launch eligibility." : campaign.decision.message}</p>
        {campaign.keeper && (
          <p>
            Keeper: {campaign.keeper.state}, {campaign.keeper.attempts} attempt{campaign.keeper.attempts === 1 ? "" : "s"}
            {campaign.keeper.lastError ? `. Last error: ${campaign.keeper.lastError}` : ""}.
          </p>
        )}
        <LaunchCheck campaign={campaign} />
        <LaunchRescue campaign={campaign} />
      </div>
    );
  } else if (state === "trading_ended" || state === "resolution_pending") {
    title = "Settlement";
    body = (
      <div className="grid gap-3">
        {campaign.isAuthority && state === "trading_ended" && (
          <Link href={`/${network}/app/${campaign.workspaceSlug}/resolution/${campaign.id}`} className="inline-flex min-h-11 items-center justify-center rounded-md bg-lime px-5 text-sm font-medium text-lime-ink">
            Review resolution
          </Link>
        )}
        {!campaign.isAuthority && <p className="text-sm text-muted">Only the on-chain market authority can resolve this market.</p>}
        <LiquidityPanel campaign={campaign} position={position} />
      </div>
    );
  } else if (state === "resolved") {
    title = "Claims";
    body = (
      <div className="grid gap-3">
        <ClaimWinnings campaign={campaign} position={position} />
        <LiquidityPanel campaign={campaign} position={position} />
      </div>
    );
  } else {
    body = <p className="text-sm text-muted">{campaign.decision.message}</p>;
  }
  return (
    <Panel className="grid gap-4" as="aside">
      <h2 className="text-lg font-medium">{title}</h2>
      {position && (
        <div className="grid gap-1">
          <p className="text-xs text-faint">In your wallet</p>
          <dl className="grid grid-cols-3 gap-2 rounded-xl bg-canvas p-3 text-xs">
            <Stat label={unit} value={formatUnits(position.collateralRaw)} />
            <Stat label="YES tokens" value={formatUnits(position.yesRaw)} />
            <Stat label="NO tokens" value={formatUnits(position.noRaw)} />
          </dl>
        </div>
      )}
      {(state === "funding" || state === "target_met") && <YourCommitment campaign={campaign} position={position} />}
      {body}
      <p className="border-t border-line pt-3 text-xs text-faint">
        Your wallet signs every financial action. <Link href="/docs/risks" className="underline">Read market risks</Link>.
      </p>
    </Panel>
  );
}

function LaunchCheck({ campaign }: { campaign: CampaignDto }) {
  const { network } = useWallet();
  const queryClient = useQueryClient();
  const check = useMutation({
    mutationFn: () => send<{ eligible: boolean; reason: string | null; nextCheckAt: string | null }>(network, "POST", `/campaigns/${campaign.id}/launch-check`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["campaign", network, campaign.id] }),
  });
  return (
    <div className="grid gap-2">
      <Button variant="secondary" busy={check.isPending} onClick={() => check.mutate()}>
        Check launch status
      </Button>
      {check.data && <p className="text-xs">{check.data.eligible ? "Eligible. The keeper has the launch queued." : (check.data.reason ?? "Not eligible yet.")}</p>}
      {check.error && <p className="text-xs text-danger">{(check.error as Error).message}</p>}
    </div>
  );
}

function Rules({ campaign }: { campaign: CampaignDto }) {
  const brief = campaign.brief as Record<string, string | number | string[]> | null;
  const network = campaign.network;
  const unit = useUnit();
  return (
    <div className="grid gap-4">
      {brief ? (
        <Panel className="grid gap-5">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves YES if</dt>
              <dd className="mt-1 text-sm text-ink">{String(brief.yesCondition)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Resolves NO if</dt>
              <dd className="mt-1 text-sm text-ink">{String(brief.noCondition)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Event cutoff</dt>
              <dd className="mt-1 text-sm">{utc(String(brief.eventCutoff))}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-faint">Postponed or cancelled</dt>
              <dd className="mt-1 text-sm">{String(brief.postponementRule)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wide text-faint">Sources</dt>
              <dd className="mt-1 grid gap-1 text-sm">
                {(brief.sources as string[]).map((s) => (
                  <a key={s} href={s} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline">
                    {s}
                  </a>
                ))}
                <p className="text-muted">{String(brief.sourcePolicy)}</p>
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4 text-sm">
            <a
              href={`/api/v1/${network}/campaigns/${campaign.id}/brief`}
              download={`opencall-${network}-${campaign.id}-brief.json`}
              className="inline-flex min-h-11 items-center rounded-md border border-line px-4 hover:bg-raised"
            >
              Download signed brief
            </a>
            {campaign.briefHash && <span className="break-all font-mono text-xs text-faint">SHA-256 {campaign.briefHash}</span>}
            <a href="/docs/verify" className="text-muted underline hover:text-ink">
              How to verify
            </a>
          </div>
        </Panel>
      ) : (
        <Notice>No signed brief is published for this campaign.</Notice>
      )}
      <Panel className="grid gap-3 text-sm">
        <h3 className="font-medium">On-chain facts</h3>
        <dl className="grid gap-2 sm:grid-cols-[180px_1fr]">
          <dt className="text-muted">Resolver (market authority)</dt>
          <dd>
            <Address network={network} address={campaign.market?.authority ?? campaign.authority} />
          </dd>
          <dt className="text-muted">Commitment vault</dt>
          <dd>
            <Address network={network} address={campaign.vaultAddress} />
          </dd>
          <dt className="text-muted">Market</dt>
          <dd>{campaign.marketAddress ? <Address network={network} address={campaign.marketAddress} /> : "Not launched"}</dd>
          <dt className="text-muted">Commitments close</dt>
          <dd>{campaign.vault ? utc(campaign.vault.commitEndTs) : "Unavailable"}</dd>
          <dt className="text-muted">Trading ends</dt>
          <dd>{campaign.vault ? utc(campaign.vault.marketEndTs) : "Unavailable"}</dd>
          <dt className="text-muted">Funding target</dt>
          <dd className="num">{amount(campaign.minTotalRaw, unit)}</dd>
          {campaign.briefHash && (
            <>
              <dt className="text-muted">Brief SHA-256</dt>
              <dd className="break-all font-mono text-xs">
                {campaign.briefHash}{" "}
                <a href={`/api/v1/${network}/campaigns/${campaign.id}/brief`} className="underline" download>
                  Download signed brief
                </a>
              </dd>
            </>
          )}
          {campaign.creationSignature && (
            <>
              <dt className="text-muted">Creation transaction</dt>
              <dd>
                <Address network={network} address={campaign.creationSignature} tx />
              </dd>
            </>
          )}
        </dl>
        <p className="text-xs text-faint">
          The authority signed these rules and the brief hash is recorded in the vault creation transaction. The PREDICT program does not enforce them: the named authority resolves the
          market and could resolve against them.
        </p>
      </Panel>
    </div>
  );
}

function Activity({ network, id, unit }: { network: Network; id: string; unit: string }) {
  const history = useHistory(network, id);
  if (history.isLoading) return <Loading label="Loading activity" />;
  if (history.error) return <ErrorState error={history.error} retry={() => history.refetch()} />;
  const events = history.data!.events;
  if (!events.length) return <Empty title={COPY.noHistory} />;
  return (
    <div className="overflow-x-auto rounded-card border border-line">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">Confirmed on-chain activity</caption>
        <thead className="text-left text-xs uppercase tracking-wide text-faint">
          <tr>
            <th className="px-4 py-3 font-normal">Action</th>
            <th className="px-4 py-3 font-normal">Wallet</th>
            <th className="px-4 py-3 text-right font-normal">Amount</th>
            <th className="px-4 py-3 font-normal">Time</th>
            <th className="px-4 py-3 font-normal">Status</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={`${e.signature}-${e.type}`} className="border-t border-line">
              <td className="px-4 py-3">
                <a href={explorerTxUrl(network, e.signature)} target="_blank" rel="noopener noreferrer" className="underline decoration-line-strong">
                  {EVENT_LABELS[e.type] ?? e.type}
                  {e.detail ? ` · ${e.detail}` : ""}
                </a>
                {!e.attributed && <span className="ml-2 text-xs text-faint">{e.type === "launch" ? "permissionless launch" : "submitted outside OpenCall"}</span>}
              </td>
              <td className="px-4 py-3 font-mono">{short(e.actor)}</td>
              <td className="num px-4 py-3 text-right">{e.collateralRaw ? amount(e.collateralRaw, unit) : e.inputRaw ? formatUnits(e.inputRaw) : "—"}</td>
              <td className="px-4 py-3 text-muted">{e.blockTime ? local(e.blockTime) : "Pending"}</td>
              <td className="px-4 py-3 text-muted">{e.finality}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {history.data!.coverage.gaps > 0 && <p className="border-t border-line px-4 py-2 text-xs text-amber">Some transactions could not be read yet. This list may be incomplete.</p>}
    </div>
  );
}

interface EvidenceList {
  evidence: { id: string; author: string; sourceUrl: string; observedAt: string; summary: string; proposedSide: "yes" | "no"; status: string; createdAt: string }[];
  resolutions: { id: string; side: string; rationale: string; signature: string; resultingSignature: string | null; authority: string }[];
}

function Evidence({ campaign }: { campaign: CampaignDto }) {
  const { network, me } = useWallet();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ["evidence", network, campaign.id, me?.wallet], queryFn: () => get<EvidenceList>(network, `/campaigns/${campaign.id}/evidence`) });
  const [form, setForm] = useState({ sourceUrl: "", observedAt: "", summary: "", proposedSide: "yes" as "yes" | "no" });
  const submit = useMutation({
    mutationFn: () => send(network, "POST", `/campaigns/${campaign.id}/evidence`, { ...form, observedAt: new Date(form.observedAt).toISOString() }),
    onSuccess: () => {
      setForm({ sourceUrl: "", observedAt: "", summary: "", proposedSide: "yes" });
      void queryClient.invalidateQueries({ queryKey: ["evidence", network, campaign.id] });
    },
  });
  return (
    <div className="grid gap-4">
      {list.data?.resolutions.map((r) => (
        <Panel key={r.id} className="grid gap-2 text-sm">
          <p className="font-medium">
            Authority resolution: <Outcome side={r.side as "yes" | "no"} />
          </p>
          <p className="text-muted">{r.rationale}</p>
          {r.resultingSignature && <Address network={network} address={r.resultingSignature} tx />}
        </Panel>
      ))}
      {list.data && !list.data.evidence.length && <Empty title="No reviewed evidence yet." />}
      {list.data?.evidence.map((e) => (
        <Panel key={e.id} className="grid gap-1 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Outcome side={e.proposedSide} />
            {e.status !== "approved" && <Badge tone="amber">{e.status === "pending" ? "Awaiting review" : "Rejected"}</Badge>}
            <span className="text-faint">Observed {utc(e.observedAt)}</span>
          </div>
          <p className="whitespace-pre-wrap text-ink">{e.summary}</p>
          <a href={e.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-muted underline">
            {e.sourceUrl}
          </a>
          <p className="text-xs text-faint">Submitted by {short(e.author)}</p>
        </Panel>
      ))}
      {["live", "trading_ended", "resolution_pending"].includes(campaign.decision.state) && (
        <Panel className="grid gap-3">
          <h3 className="font-medium">Submit evidence</h3>
          <p className="text-sm text-muted">Evidence is public after a moderator reviews it. It never resolves the market by itself.</p>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit.mutate();
            }}
          >
            <Field label="Source URL">{(id) => <Input id={id} type="url" required value={form.sourceUrl} onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} placeholder="https://" />}</Field>
            <Field label="Observed at">{(id) => <Input id={id} type="datetime-local" required value={form.observedAt} onChange={(e) => setForm({ ...form, observedAt: e.target.value })} />}</Field>
            <Field label="Points to">
              {(id) => (
                <Select id={id} value={form.proposedSide} onChange={(e) => setForm({ ...form, proposedSide: e.target.value as "yes" | "no" })}>
                  <option value="yes">YES</option>
                  <option value="no">NO</option>
                </Select>
              )}
            </Field>
            <Field label="Summary">{(id) => <Textarea id={id} required minLength={10} maxLength={3000} value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} />}</Field>
            {submit.error && <Notice tone="danger">{(submit.error as Error).message}</Notice>}
            {submit.isSuccess && <Notice tone="lime">Evidence submitted for review.</Notice>}
            <Button type="submit" variant="secondary" busy={submit.isPending} disabled={!me}>
              {me ? "Submit evidence" : COPY.connect}
            </Button>
          </form>
        </Panel>
      )}
    </div>
  );
}

function Share({ campaign, slug }: { campaign: CampaignDto; slug: string }) {
  const [qr, setQr] = useState<string | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}/${campaign.network}/c/${slug}/campaigns/${campaign.id}`;
  const embed = `<iframe src="${origin}/${campaign.network}/embed/${campaign.id}" title="${campaign.question.replaceAll('"', "&quot;")}" width="100%" height="260" style="border:0;border-radius:16px" loading="lazy" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`;
  const text = `${campaign.question} (${STATE_LABELS[campaign.decision.state]}${campaign.network === "devnet" ? ", devnet test market" : ""})`;
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 360, color: { dark: "#111110", light: "#f4f0e6" } }).then(setQr).catch(() => setQr(null));
  }, [url]);
  return (
    <Panel className="grid gap-5">
      <div className="grid gap-2">
        <p className="text-sm font-medium">Campaign link</p>
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2">
          <code className="min-w-0 flex-1 truncate text-sm">{url}</code>
          <CopyButton value={url} label="Copy campaign link" />
        </div>
        <p className="text-xs text-faint">This link stays the same from funding through settlement.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer">
          Share on X
        </a>
        <a className="inline-flex min-h-11 items-center rounded-md border border-line px-4 text-sm hover:bg-raised" href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">
          Share on Telegram
        </a>
      </div>
      <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
        {qr ? (
          <div className="grid gap-2">
            
            <img src={qr} alt={`QR code for ${url}`} width={180} height={180} className="rounded-xl" />
            <a href={qr} download={`opencall-${campaign.id}.png`} className="text-center text-xs underline">
              Download QR code
            </a>
          </div>
        ) : (
          <div />
        )}
        <div className="grid content-start gap-2">
          <p className="text-sm font-medium">Embed code</p>
          <textarea readOnly value={embed} className="min-h-28 w-full rounded-xl border border-line bg-canvas p-3 font-mono text-xs" aria-label="Embed code" />
          <CopyButton value={embed} label="Copy embed code" />
          <p className="text-xs text-faint">The embed is read-only and never asks for a signature.</p>
        </div>
      </div>
    </Panel>
  );
}
