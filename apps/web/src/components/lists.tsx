"use client";

import Link from "next/link";
import { formatUnits, type CampaignSummaryDto, type Network, type RequestDto } from "@opencall/shared";
import { duration, percent, utc } from "@/lib/format";
import { Badge, StateBadge } from "./ui";

export function CampaignCard({ network, campaign }: { network: Network; campaign: CampaignSummaryDto }) {
  const total = campaign.yesRaw !== null && campaign.noRaw !== null ? BigInt(campaign.yesRaw) + BigInt(campaign.noRaw) : null;
  const now = Math.floor(Date.now() / 1000);
  return (
    <Link
      href={`/${network}/c/${campaign.workspaceSlug}/campaigns/${campaign.id}`}
      className="group grid content-between gap-5 rounded-card border border-line bg-panel p-5 transition-colors hover:border-line-strong"
    >
      <div className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-2" style={{ color: campaign.workspaceAccent }}>
            {campaign.workspaceLogoUrl && <img src={campaign.workspaceLogoUrl} alt="" width={22} height={22} className="h-5 w-5 rounded-sm object-contain" />}
            {campaign.workspaceName}
          </span>
          <StateBadge state={campaign.state} label={campaign.stateLabel} />
          {campaign.classification === "qa" && <Badge tone="amber">QA</Badge>}
          {campaign.classification === "staff" && <Badge tone="amber">OpenCall team</Badge>}
        </div>
        <h3 className="text-lg leading-snug text-ink group-hover:underline">{campaign.question}</h3>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        {campaign.priceYes !== null ? (
          <div>
            <dt className="text-xs text-faint">YES price</dt>
            <dd className="num">{percent(campaign.priceYes)}</dd>
          </div>
        ) : (
          <div>
            <dt className="text-xs text-faint">Committed</dt>
            <dd className="num">{total !== null ? `${formatUnits(total)} / ${formatUnits(campaign.minTotalRaw)}` : "Unavailable"}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-faint">{campaign.state === "funding" || campaign.state === "target_met" ? "Commitments close" : "Trading ends"}</dt>
          <dd className="num">
            {(() => {
              const ts = campaign.state === "funding" || campaign.state === "target_met" ? campaign.commitEndTs : campaign.marketEndTs;
              if (!ts) return "Unavailable";
              return ts > now ? `in ${duration(ts - now)}` : utc(ts);
            })()}
          </dd>
        </div>
      </dl>
    </Link>
  );
}

const REQUEST_STATUS: Record<RequestDto["status"], { label: string; tone: "neutral" | "lime" | "amber" | "danger" }> = {
  submitted: { label: "Submitted", tone: "neutral" },
  in_review: { label: "In review", tone: "amber" },
  approved: { label: "Approved", tone: "lime" },
  declined: { label: "Declined", tone: "danger" },
};

export function RequestStatus({ status }: { status: RequestDto["status"] }) {
  const s = REQUEST_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function RequestRow({ href, request }: { href: string; request: RequestDto }) {
  return (
    <li>
      <Link href={href} className="grid gap-2 rounded-xl border border-line px-4 py-3 hover:border-line-strong sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="min-w-0">
          <p className="text-ink">{request.question}</p>
          <p className="mt-1 text-xs text-faint">
            Event cutoff {utc(request.eventCutoff)} · {request.supportCount} wallet{request.supportCount === 1 ? "" : "s"} supporting
          </p>
        </div>
        <RequestStatus status={request.status} />
      </Link>
    </li>
  );
}
