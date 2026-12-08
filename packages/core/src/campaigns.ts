// Verified projection of a campaign's on-chain state. Only this module writes financial
// projections; a mismatch with the signed brief quarantines the listing.
import { and, desc, eq } from "drizzle-orm";
import { schema } from "@opencall/db";
import { AccountInvalidError, poolAt, type MarketState, type VaultState } from "@opencall/pm-amm";
import { decide, type Decision, type Freshness, type Network, type PublicationState } from "@opencall/shared";
import { programApprovalProblem } from "./program-approval";
import { emit, type Core } from "./context";

export type CampaignRow = typeof schema.campaigns.$inferSelect;

export const FRESH_SECS = 15;
export const STALE_SECS = 60;

export interface CampaignChain {
  slot: number;
  chainNow: number;
  vault: VaultState;
  market: MarketState | null;
}

export async function isWritePaused(core: Core, network: Network, freshProgramCheck = false): Promise<string | null> {
  if (network === "mainnet" && !core.env.MAINNET_WRITES_ENABLED) {
    return "Mainnet transactions are not enabled. Use the devnet application with test tokens.";
  }
  const [policy] = await core.db.select().from(schema.writePolicies).where(eq(schema.writePolicies.network, network));
  if (policy?.paused) return policy.reason ?? "New transactions are paused.";
  return programApprovalProblem(core, network, freshProgramCheck);
}

export function freshnessOf(lastVerifiedAt: Date | null): Freshness {
  if (!lastVerifiedAt) return "unavailable";
  const age = (Date.now() - lastVerifiedAt.getTime()) / 1000;
  if (age <= FRESH_SECS) return "fresh";
  return age <= STALE_SECS ? "degraded" : "stale";
}

/** Reasons the fetched accounts do not match what this campaign promised. */
export function bindingProblems(campaign: CampaignRow, vault: VaultState, market: MarketState | null): string[] {
  const problems: string[] = [];
  if (vault.authority !== campaign.authority) problems.push("vault authority differs from the signed brief");
  if (vault.mint !== campaign.collateralMint) problems.push("vault collateral mint differs");
  if (vault.minTotalRaw !== campaign.minTotalRaw) problems.push("funding target differs from the signed brief");
  if (campaign.commitEndTs && vault.commitEndTs !== campaign.commitEndTs) problems.push("commitment close changed");
  if (campaign.marketEndTs && vault.marketEndTs !== campaign.marketEndTs) problems.push("trading end changed");
  if (campaign.marketPda && vault.market !== campaign.marketPda) problems.push("linked market changed");
  if (vault.launched && market) {
    if (market.authority !== vault.authority) problems.push("market authority differs from the vault creator");
    if (market.mint !== vault.mint) problems.push("market collateral mint differs");
    if (market.endTs !== vault.marketEndTs) problems.push("market end differs from the vault");
  }
  return problems;
}

/** Read the chain, validate bindings, store snapshots and emit lifecycle events. */
export async function syncCampaign(core: Core, campaignId: string): Promise<{ campaign: CampaignRow; chain: CampaignChain | null }> {
  const [campaign] = await core.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
  if (!campaign) throw new Error("campaign not found");
  if (!campaign.vaultPda || !["published", "quarantined"].includes(campaign.publication)) {
    return { campaign, chain: null };
  }
  const protocol = core.protocol(campaign.network as Network);

  let read: Awaited<ReturnType<typeof protocol.readCampaign>>;
  try {
    read = await protocol.readCampaign(campaign.vaultPda, campaign.marketPda);
    if (!read.vault) throw new AccountInvalidError(campaign.vaultPda, "account is missing");
    if (read.vault.launched && !read.market) throw new AccountInvalidError(read.vault.market ?? "?", "linked market is missing");
  } catch (error) {
    if (error instanceof AccountInvalidError) {
      const [updated] = await core.db
        .update(schema.campaigns)
        .set({ publication: "quarantined", quarantineReason: error.message, chainFreshness: "stale", updatedAt: new Date() })
        .where(eq(schema.campaigns.id, campaign.id))
        .returning();
      core.log.error({ campaignId, reason: error.message }, "campaign quarantined");
      return { campaign: updated, chain: null };
    }
    core.log.warn({ campaignId, err: (error as Error).message }, "chain read failed");
    return { campaign, chain: null };
  }

  // Never let an older context slot overwrite a newer observation.
  if (campaign.lastSlot && read.slot < campaign.lastSlot) {
    return { campaign, chain: await latestChain(core, campaign) };
  }

  const vault = read.vault!;
  const market = read.market;
  const chain: CampaignChain = { slot: read.slot, chainNow: read.clock.unixTimestamp, vault, market };
  const problems = bindingProblems(campaign, vault, market);
  const publication = (problems.length ? "quarantined" : campaign.publication) as PublicationState;
  const decision = decide({
    publication,
    vault,
    market,
    chainNow: chain.chainNow,
    freshness: "fresh",
    launchBlockedReason: campaign.launchBlockedReason,
  });

  const updated = await core.db.transaction(async (tx) => {
    await tx
      .insert(schema.vaultSnapshots)
      .values({
        campaignId: campaign.id,
        slot: read.slot,
        blockTime: chain.chainNow,
        yesRaw: vault.yesRaw,
        noRaw: vault.noRaw,
        minTotalRaw: vault.minTotalRaw,
        commitCount: vault.commitCount,
        commitEndTs: vault.commitEndTs,
        marketEndTs: vault.marketEndTs,
        launched: vault.launched,
        openingPriceBps: vault.openingPriceBps,
        linkedMarket: vault.market,
        data: vault as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();
    if (market) {
      await tx
        .insert(schema.marketSnapshots)
        .values({
          campaignId: campaign.id,
          slot: read.slot,
          blockTime: chain.chainNow,
          reserveYesBits: market.reserveYesBits,
          reserveNoBits: market.reserveNoBits,
          totalSharesBits: market.totalSharesBits,
          resolved: market.resolved,
          winningSide: market.winningSide,
          authority: market.authority,
          data: market as unknown as Record<string, unknown>,
        })
        .onConflictDoNothing();
    }
    const [row] = await tx
      .update(schema.campaigns)
      .set({
        publication,
        quarantineReason: problems.length ? problems.join("; ") : campaign.quarantineReason,
        lifecycle: decision.state,
        marketPda: campaign.marketPda ?? (problems.length ? null : vault.market),
        yesMint: campaign.yesMint ?? (market && !problems.length ? market.yesMint : null),
        noMint: campaign.noMint ?? (market && !problems.length ? market.noMint : null),
        commitEndTs: campaign.commitEndTs ?? vault.commitEndTs,
        marketEndTs: campaign.marketEndTs ?? vault.marketEndTs,
        lastSlot: read.slot,
        lastVerifiedAt: new Date(),
        chainFreshness: "fresh",
        launchedAt: campaign.launchedAt ?? (vault.launched ? new Date() : null),
        resolvedAt: campaign.resolvedAt ?? (market?.resolved ? new Date() : null),
        updatedAt: new Date(),
      })
      .where(eq(schema.campaigns.id, campaign.id))
      .returning();

    const send = (type: string) =>
      emit(tx, { key: `${campaign.network}:${type}:${campaign.id}`, network: campaign.network, type, aggregateId: campaign.id });
    if (publication === "published") {
      if (BigInt(vault.yesRaw) + BigInt(vault.noRaw) >= BigInt(vault.minTotalRaw) && !vault.launched) await send("campaign.target_met");
      if (!vault.launched && chain.chainNow >= vault.commitEndTs) await send("campaign.closed");
      if (vault.launched) await send("campaign.launched");
      if (decision.state === "refund_available") await send("campaign.refund_available");
      if (decision.state === "trading_ended") await send("resolution.due");
      if (decision.state === "resolved") await send("resolution.confirmed");
    }
    return row;
  });

  return { campaign: updated, chain };
}

/** Indicative YES price in basis points, sampled at the chain clock. */
export async function samplePrice(core: Core, chain: CampaignChain, campaignId: string): Promise<void> {
  const { market } = chain;
  if (!market || market.resolved || chain.chainNow >= market.endTs) return;
  const { priceYes } = poolAt(market, chain.chainNow);
  const [last] = await core.db
    .select()
    .from(schema.priceSamples)
    .where(eq(schema.priceSamples.campaignId, campaignId))
    .orderBy(desc(schema.priceSamples.observedAt))
    .limit(1);
  const priceBps = Math.round(priceYes * 10_000);
  if (last && last.priceBps === priceBps && Date.now() - last.observedAt.getTime() < 60_000) return;
  await core.db
    .insert(schema.priceSamples)
    .values({
      campaignId,
      observedAt: new Date(chain.chainNow * 1000),
      slot: chain.slot,
      priceBps,
      method: "pm-AMM indicative price from accrued reserves",
    })
    .onConflictDoNothing();
}

export async function latestChain(core: Core, campaign: CampaignRow): Promise<CampaignChain | null> {
  const [vault] = await core.db
    .select()
    .from(schema.vaultSnapshots)
    .where(eq(schema.vaultSnapshots.campaignId, campaign.id))
    .orderBy(desc(schema.vaultSnapshots.slot))
    .limit(1);
  if (!vault) return null;
  const [market] = await core.db
    .select()
    .from(schema.marketSnapshots)
    .where(and(eq(schema.marketSnapshots.campaignId, campaign.id)))
    .orderBy(desc(schema.marketSnapshots.slot))
    .limit(1);
  // Extrapolate the chain clock from the observation for display only.
  const elapsed = campaign.lastVerifiedAt ? Math.floor((Date.now() - campaign.lastVerifiedAt.getTime()) / 1000) : 0;
  return {
    slot: vault.slot,
    chainNow: vault.blockTime + Math.max(elapsed, 0),
    vault: vault.data as unknown as VaultState,
    market: market ? (market.data as unknown as MarketState) : null,
  };
}

/** Return recent chain state, refreshing it when older than `maxAgeSecs`. */
export async function readCampaignState(
  core: Core,
  campaign: CampaignRow,
  maxAgeSecs = 8,
): Promise<{ campaign: CampaignRow; chain: CampaignChain | null; freshness: Freshness }> {
  let row = campaign;
  let chain: CampaignChain | null = null;
  const age = campaign.lastVerifiedAt ? (Date.now() - campaign.lastVerifiedAt.getTime()) / 1000 : Infinity;
  if (campaign.vaultPda && age > maxAgeSecs) ({ campaign: row, chain } = await syncCampaign(core, campaign.id));
  if (!chain) chain = await latestChain(core, row);
  return { campaign: row, chain, freshness: freshnessOf(row.lastVerifiedAt) };
}

export async function decisionFor(
  core: Core,
  campaign: CampaignRow,
  chain: CampaignChain | null,
  freshness: Freshness,
): Promise<Decision> {
  const pending = await core.db
    .select({ action: schema.txOperations.action })
    .from(schema.txOperations)
    .where(and(eq(schema.txOperations.campaignId, campaign.id), eq(schema.txOperations.status, "broadcast")));
  const [job] = await core.db
    .select()
    .from(schema.jobs)
    .where(eq(schema.jobs.logicalKey, `launch:${campaign.id}`));
  return decide({
    publication: campaign.publication as PublicationState,
    vault: chain?.vault ?? null,
    market: chain?.market ?? null,
    chainNow: chain?.chainNow ?? null,
    freshness,
    launchPending: pending.some((p) => p.action === "LAUNCH") || job?.state === "submitted",
    resolutionPending: pending.some((p) => p.action === "RESOLVE"),
    launchBlockedReason: campaign.launchBlockedReason,
    writesPaused: !!(await isWritePaused(core, campaign.network as Network)),
  });
}
