// Turns campaign rows and verified chain observations into response objects.
import { and, desc, eq } from "drizzle-orm";
import { decisionFor, readCampaignState, type CampaignChain, type CampaignRow } from "@opencall/core";
import { schema } from "@opencall/db";
import { poolAt } from "@opencall/pm-amm";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import type {
  CampaignDto,
  CampaignSummaryDto,
  Classification,
  Freshness,
  MarketDto,
  Network,
  PublicationState,
  Role,
  VaultDto,
} from "@opencall/shared";
import type { AppContext } from "./http";

type WorkspaceRow = typeof schema.workspaces.$inferSelect;

const whole = (bits: string) => String(Math.max(0, Math.floor(i80f48ToNumber(BigInt(bits)))));

export function vaultDto(chain: CampaignChain | null): VaultDto | null {
  if (!chain) return null;
  const v = chain.vault;
  return {
    address: v.address,
    authority: v.authority,
    mint: v.mint,
    yesRaw: v.yesRaw,
    noRaw: v.noRaw,
    minTotalRaw: v.minTotalRaw,
    commitCount: v.commitCount,
    commitEndTs: v.commitEndTs,
    marketEndTs: v.marketEndTs,
    launched: v.launched,
    openingPriceBps: v.launched ? v.openingPriceBps : null,
  };
}

export function marketDto(chain: CampaignChain | null): MarketDto | null {
  const m = chain?.market;
  if (!chain || !m) return null;
  const pool = poolAt(m, Math.min(chain.chainNow, m.endTs));
  return {
    address: m.address,
    authority: m.authority,
    yesMint: m.yesMint,
    noMint: m.noMint,
    endTs: m.endTs,
    resolved: m.resolved,
    winningSide: m.winningSide,
    // No indicative price once trading is over; the outcome is what matters then.
    priceYes: !m.resolved && chain.chainNow < m.endTs ? pool.priceYes : null,
    reserveYesRaw: String(Math.max(0, Math.floor(pool.x))),
    reserveNoRaw: String(Math.max(0, Math.floor(pool.y))),
    totalSharesBits: m.totalSharesBits,
    liquidityRaw: whole(m.lZeroBits),
  };
}

export async function summaryDto(
  ctx: AppContext,
  campaign: CampaignRow,
  workspace: WorkspaceRow,
  state?: { chain: CampaignChain | null; freshness: Freshness },
): Promise<CampaignSummaryDto> {
  // Lists use the indexer's latest projection and never fan out RPC reads.
  const current = state ?? (await readCampaignState(ctx.core, campaign, Number.POSITIVE_INFINITY));
  const decision = await decisionFor(ctx.core, campaign, current.chain, current.freshness);
  return {
    id: campaign.id,
    workspaceSlug: workspace.slug,
    workspaceName: workspace.name,
    workspaceAccent: workspace.accent,
    workspaceLogoUrl: workspace.logoKey ? `/api/v1/${workspace.network}/media/${workspace.logoKey}` : null,
    question: campaign.question,
    publication: campaign.publication as PublicationState,
    state: decision.state,
    stateLabel: decision.label,
    freshness: current.freshness,
    yesRaw: current.chain?.vault.yesRaw ?? null,
    noRaw: current.chain?.vault.noRaw ?? null,
    minTotalRaw: campaign.minTotalRaw,
    commitEndTs: campaign.commitEndTs,
    marketEndTs: campaign.marketEndTs,
    priceYes: marketDto(current.chain)?.priceYes ?? null,
    createdAt: campaign.createdAt.toISOString(),
    qa: workspace.classification !== "unclassified",
    classification: workspace.classification as Classification,
  };
}

export async function campaignDto(
  ctx: AppContext,
  campaign: CampaignRow,
  workspace: WorkspaceRow,
  viewer: { wallet: string | null; role: Role | null },
): Promise<CampaignDto> {
  const state = await readCampaignState(ctx.core, campaign);
  const row = state.campaign;
  const summary = await summaryDto(ctx, row, workspace, state);
  const decision = await decisionFor(ctx.core, row, state.chain, state.freshness);
  const [brief] = await ctx.core.db
    .select()
    .from(schema.briefs)
    .where(eq(schema.briefs.campaignId, row.id))
    .orderBy(desc(schema.briefs.version))
    .limit(1);
  const [job] = await ctx.core.db
    .select()
    .from(schema.jobs)
    .where(and(eq(schema.jobs.logicalKey, `launch:${row.id}`)));
  const privileged = viewer.role !== null || viewer.wallet === row.authority;
  return {
    ...summary,
    network: row.network as Network,
    requestId: row.requestId,
    predecessorId: row.predecessorId,
    role: viewer.role,
    isAuthority: viewer.wallet === (state.chain?.market?.authority ?? state.chain?.vault.authority ?? row.authority),
    brief: brief ? (JSON.parse(brief.canonicalBytes) as Record<string, unknown>) : null,
    briefHash: brief?.hash ?? null,
    briefSignature: brief?.signature ?? null,
    briefVersion: brief?.version ?? 0,
    draft: privileged ? row.draft : null,
    authority: row.authority,
    vault: vaultDto(state.chain),
    market: marketDto(state.chain),
    vaultAddress: row.vaultPda,
    marketAddress: row.marketPda,
    creationSignature: row.creationSignature,
    launchSignature: row.launchSignature,
    decision,
    chainNow: state.chain?.chainNow ?? null,
    lastSlot: row.lastSlot,
    lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
    quarantineReason: row.quarantineReason,
    keeper: job
      ? { state: job.state, attempts: job.attemptCount, lastError: job.lastError, runAfter: job.runAfter.toISOString() }
      : null,
  };
}
