// A campaign is published only after the created vault is shown to match the signed brief.
import { and, desc, eq } from "drizzle-orm";
import bs58 from "bs58";
import { schema } from "@opencall/db";
import {
  MEMO_PROGRAM_ID,
  briefMemo,
  receiptCanonical,
  type Brief,
  type Network,
  type PublicationReceipt,
} from "@opencall/shared";
import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import { emit, type Core } from "./context";
import { syncCampaign } from "./campaigns";

export function memoInTransaction(tx: ParsedTransactionWithMeta, expected: string): boolean {
  return tx.transaction.message.instructions.some((ix) => {
    const instruction = ix as { programId: { toBase58(): string }; parsed?: unknown; data?: string };
    if (instruction.programId.toBase58() !== MEMO_PROGRAM_ID) return false;
    // RPCs that parse the legacy Memo program expose the string directly; others leave the raw
    // bytes in `data`. Decode either form instead of trusting that the RPC will parse it.
    if (typeof instruction.parsed === "string") return instruction.parsed === expected;
    if (instruction.data) return Buffer.from(bs58.decode(instruction.data)).toString("utf8") === expected;
    return false;
  });
}

export async function publishCampaign(
  core: Core,
  campaignId: string,
  creationSignature: string,
  tx: ParsedTransactionWithMeta,
  vaultAddress: string,
): Promise<{ published: boolean; reason?: string }> {
  const [campaign] = await core.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
  if (!campaign) throw new Error("campaign not found");
  if (campaign.publication === "published") return { published: true };
  const [signed] = await core.db
    .select()
    .from(schema.briefs)
    .where(eq(schema.briefs.campaignId, campaignId))
    .orderBy(desc(schema.briefs.version))
    .limit(1);
  if (!signed) return { published: false, reason: "no signed brief" };
  const brief = JSON.parse(signed.canonicalBytes) as Brief;
  const protocol = core.protocol(campaign.network as Network);
  const { vault } = await protocol.readCampaign(vaultAddress);
  if (!vault) return { published: false, reason: "vault account not readable yet" };

  const problems: string[] = [];
  const blockTime = tx.blockTime ?? 0;
  if (tx.meta?.err) return { published: false, reason: "creation transaction failed" };
  if (vault.authority !== brief.authority) problems.push("authority differs");
  if (vault.mint !== brief.collateralMint) problems.push("collateral mint differs");
  if (vault.name !== brief.onChainName) problems.push("on-chain name differs");
  if (vault.minTotalRaw !== brief.minTotalRaw) problems.push("funding target differs");
  if (vault.marketEndTs - vault.commitEndTs !== brief.marketDurationSecs) problems.push("market duration differs");
  if (blockTime && Math.abs(vault.commitEndTs - blockTime - brief.commitDurationSecs) > 5) problems.push("commitment duration differs");
  const planned = Math.floor(Date.parse(brief.plannedTradingEnd) / 1000);
  if (Math.abs(vault.marketEndTs - planned) > brief.timingToleranceSecs) problems.push("trading end outside the signed tolerance");
  if (!memoInTransaction(tx, briefMemo(campaignId, signed.hash))) problems.push("brief memo is missing from the creation transaction");

  const receipt: PublicationReceipt = {
    version: 1,
    network: campaign.network as Network,
    campaignId,
    briefHash: signed.hash,
    vault: vaultAddress,
    creationSignature,
    commitEndTs: vault.commitEndTs,
    marketEndTs: vault.marketEndTs,
    minTotalRaw: vault.minTotalRaw,
    authority: vault.authority,
    collateralMint: vault.mint,
    binding: "memo-in-creation-transaction",
  };

  await core.db.transaction(async (db) => {
    await db
      .update(schema.campaigns)
      .set({
        publication: problems.length ? "quarantined" : "published",
        quarantineReason: problems.length ? problems.join("; ") : null,
        vaultPda: vaultAddress,
        vaultId: vault.vaultId,
        creationSignature,
        commitEndTs: vault.commitEndTs,
        marketEndTs: vault.marketEndTs,
        publishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(schema.campaigns.id, campaignId)));
    if (!problems.length) {
      await db
        .insert(schema.publicationReceipts)
        .values({
          campaignId,
          briefHash: signed.hash,
          vaultPda: vaultAddress,
          creationSignature,
          canonicalBytes: receiptCanonical(receipt),
        })
        .onConflictDoNothing();
      await emit(db, {
        key: `${campaign.network}:campaign.published:${campaignId}`,
        network: campaign.network,
        type: "campaign.published",
        aggregateId: campaignId,
      });
    }
  });
  await syncCampaign(core, campaignId);
  return problems.length ? { published: false, reason: problems.join("; ") } : { published: true };
}
