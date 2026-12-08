// Metrics computed from verified records. Unknown stays unknown, never zero.
import { and, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import { schema } from "@opencall/db";
import type { Core } from "./context";

export interface AnalyticsFilter {
  from?: Date;
  to?: Date;
  attribution?: "all" | "app" | "external";
}

export interface Analytics {
  cohort: { basis: string; from: string | null; to: string | null };
  funnel: { requested: number; approved: number; published: number; launched: number; traded: number; resolved: number };
  conversion: {
    requestToLaunch: { numerator: number; denominator: number };
    funding: { numerator: number; denominator: number; pending: number };
  };
  activity: {
    activeWallets: number;
    commitments: number;
    trades: number;
    directSwaps: number;
    volumeRaw: string;
    /** Sum of the fees that are known; null when no trade's fee is known. */
    feeDaoRaw: string | null;
    feeCreatorRaw: string | null;
    /** Trades whose fee could not be decoded. When above zero, the fee sums are lower bounds. */
    unknownFeeTrades: number;
    feesComplete: boolean;
    refunds: number;
  };
  /**
   * Distinct wallets that created a published campaign here, and how many created two or more.
   * QA (test) workspaces count no genuine operators.
   */
  operators: { withTwoOrMoreCampaigns: number; total: number; qa: boolean; classification: "qa" | "staff" | "unclassified" };
  coverage: { gaps: number; unfinalizedEvents: number; lastIndexedAt: string | null };
  campaigns: {
    id: string;
    question: string;
    state: string;
    committedRaw: string;
    trades: number;
    volumeRaw: string;
    wallets: number;
  }[];
}

export async function workspaceAnalytics(core: Core, workspaceId: string, filter: AnalyticsFilter): Promise<Analytics> {
  const { db } = core;
  const range = [] as ReturnType<typeof gte>[];
  if (filter.from) range.push(gte(schema.requests.createdAt, filter.from));
  if (filter.to) range.push(lte(schema.requests.createdAt, filter.to));
  const requests = await db
    .select()
    .from(schema.requests)
    .where(and(eq(schema.requests.workspaceId, workspaceId), ...range));
  const requestIds = new Set(requests.map((r) => r.id));
  const allCampaigns = await db.select().from(schema.campaigns).where(eq(schema.campaigns.workspaceId, workspaceId));
  // Cohort: campaigns that descend from requests created in the range.
  const campaigns = allCampaigns.filter((c) => requestIds.has(c.requestId));
  const published = campaigns.filter((c) => c.publication === "published");

  const ids = allCampaigns.map((c) => c.id);
  const eventFilters = [inArray(schema.chainEvents.campaignId, ids), ne(schema.chainEvents.finality, "dropped")];
  if (filter.from) eventFilters.push(gte(schema.chainEvents.blockTime, filter.from));
  if (filter.to) eventFilters.push(lte(schema.chainEvents.blockTime, filter.to));
  if (filter.attribution === "app") eventFilters.push(eq(schema.chainEvents.attributed, true));
  if (filter.attribution === "external") eventFilters.push(eq(schema.chainEvents.attributed, false));
  const events = ids.length ? await db.select().from(schema.chainEvents).where(and(...eventFilters)) : [];

  const swaps = events.filter((e) => e.eventType === "swap");
  const collateralSwaps = swaps.filter((e) => e.collateralRaw !== null);
  const sum = (values: (string | null)[]) => values.reduce((a, v) => a + BigInt(v ?? 0), 0n);
  // Known fees are summed; whether the sum is complete is reported separately, never hidden.
  const fees = (key: "feeDaoRaw" | "feeCreatorRaw") =>
    collateralSwaps.length && collateralSwaps.every((e) => e[key] === null) ? null : sum(collateralSwaps.map((e) => e[key])).toString();
  const unknownFeeTrades = collateralSwaps.filter((e) => e.feeDaoRaw === null || e.feeCreatorRaw === null).length;

  const traded = new Set(swaps.map((e) => e.campaignId));
  const launched = campaigns.filter((c) => c.launchedAt);
  const launchedRequests = new Set(launched.map((c) => c.requestId));
  const pending = published.filter((c) => !c.launchedAt && !["refund_available"].includes(c.lifecycle));

  const gaps = ids.length
    ? await db
        .select()
        .from(schema.indexCursors)
        .where(and(inArray(schema.indexCursors.campaignId, ids), ne(schema.indexCursors.gapStatus, "none")))
    : [];
  const lastIndexed = ids.length
    ? await db
        .select({ at: sql<string | null>`max(${schema.indexCursors.lastSuccess})` })
        .from(schema.indexCursors)
        .where(inArray(schema.indexCursors.campaignId, ids))
    : [{ at: null }];

  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  // QA runs and team-run campaigns are tests of the product, not operators returning.
  const classification = (workspace?.classification ?? "unclassified") as "qa" | "staff" | "unclassified";
  const qa = classification !== "unclassified";
  const perOperator = new Map<string, number>();
  for (const c of allCampaigns) if (c.publication === "published") perOperator.set(c.createdBy, (perOperator.get(c.createdBy) ?? 0) + 1);

  return {
    cohort: {
      basis: "Funnel and conversion use requests created in the range. Activity uses on-chain block time.",
      from: filter.from?.toISOString() ?? null,
      to: filter.to?.toISOString() ?? null,
    },
    funnel: {
      requested: requests.length,
      approved: requests.filter((r) => r.status === "approved").length,
      published: new Set(published.map((c) => c.requestId)).size,
      launched: launchedRequests.size,
      traded: new Set(campaigns.filter((c) => traded.has(c.id)).map((c) => c.requestId)).size,
      resolved: new Set(campaigns.filter((c) => c.resolvedAt).map((c) => c.requestId)).size,
    },
    conversion: {
      requestToLaunch: { numerator: launchedRequests.size, denominator: requests.length },
      funding: { numerator: launched.length, denominator: published.length, pending: pending.length },
    },
    activity: {
      activeWallets: new Set(events.filter((e) => e.eventType === "commit" || e.eventType === "swap").map((e) => e.actor)).size,
      commitments: events.filter((e) => e.eventType === "commit").length,
      trades: swaps.length,
      directSwaps: swaps.length - collateralSwaps.length,
      volumeRaw: sum(collateralSwaps.map((e) => e.collateralRaw)).toString(),
      feeDaoRaw: fees("feeDaoRaw"),
      feeCreatorRaw: fees("feeCreatorRaw"),
      unknownFeeTrades,
      feesComplete: unknownFeeTrades === 0,
      refunds: events.filter((e) => e.eventType === "refund").length,
    },
    operators: qa
      ? { withTwoOrMoreCampaigns: 0, total: 0, qa, classification }
      : { withTwoOrMoreCampaigns: [...perOperator.values()].filter((n) => n >= 2).length, total: perOperator.size, qa, classification },
    coverage: {
      gaps: gaps.length,
      unfinalizedEvents: events.filter((e) => e.finality !== "finalized").length,
      lastIndexedAt: lastIndexed[0]?.at ? new Date(lastIndexed[0].at).toISOString() : null,
    },
    campaigns: allCampaigns
      .filter((c) => c.publication === "published" || c.publication === "quarantined")
      .map((c) => {
        const own = events.filter((e) => e.campaignId === c.id);
        return {
          id: c.id,
          question: c.question,
          state: c.lifecycle,
          committedRaw: sum(own.filter((e) => e.eventType === "commit").map((e) => e.collateralRaw)).toString(),
          trades: own.filter((e) => e.eventType === "swap").length,
          volumeRaw: sum(own.filter((e) => e.eventType === "swap").map((e) => e.collateralRaw)).toString(),
          wallets: new Set(own.filter((e) => e.eventType === "commit" || e.eventType === "swap").map((e) => e.actor)).size,
        };
      }),
  };
}

/** CSV with spreadsheet formula injection neutralised. */
export function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const cell = (value: unknown) => {
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
