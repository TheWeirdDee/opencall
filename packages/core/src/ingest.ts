// Index confirmed activity for verified campaign accounts only.
import { and, eq, inArray, ne } from "drizzle-orm";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { schema } from "@opencall/db";
import { decodeEvents, type ChainEvent } from "@opencall/pm-amm";
import type { Network } from "@opencall/shared";
import type { Core } from "./context";
import type { CampaignRow } from "./campaigns";

export async function recordTransaction(
  core: Core,
  campaign: CampaignRow,
  signature: string,
  tx: ParsedTransactionWithMeta,
  finality: "confirmed" | "finalized",
): Promise<ChainEvent[]> {
  const protocol = core.protocol(campaign.network as Network);
  const events = decodeEvents(protocol, tx).filter(
    (e) => (e.vault && e.vault === campaign.vaultPda) || (e.market && e.market === campaign.marketPda),
  );
  const blockTime = tx.blockTime ? new Date(tx.blockTime * 1000) : null;
  const [attributed] = await core.db
    .select({ id: schema.txOperations.id })
    .from(schema.txOperations)
    .where(and(eq(schema.txOperations.network, campaign.network), eq(schema.txOperations.signature, signature)));

  await core.db.transaction(async (db) => {
    await db
      .insert(schema.chainTransactions)
      .values({
        network: campaign.network,
        signature,
        slot: tx.slot,
        blockTime,
        status: tx.meta?.err ? "failed" : "success",
        err: tx.meta?.err ?? null,
        feeLamports: tx.meta?.fee ?? null,
        finality,
      })
      .onConflictDoUpdate({
        target: [schema.chainTransactions.network, schema.chainTransactions.signature],
        set: { finality, slot: tx.slot, blockTime },
      });
    for (const event of events) {
      await db
        .insert(schema.chainEvents)
        .values({
          network: campaign.network,
          signature,
          instructionIndex: event.instructionIndex,
          eventType: event.type,
          campaignId: campaign.id,
          actor: event.actor,
          detail: event.detail,
          inputRaw: event.inputRaw,
          outputRaw: event.outputRaw,
          collateralRaw: event.collateralRaw,
          feeDaoRaw: event.feeDaoRaw,
          feeCreatorRaw: event.feeCreatorRaw,
          mint: campaign.collateralMint,
          provenance: "decoded from instruction data and inner token movements",
          attributed: !!attributed,
          slot: tx.slot,
          blockTime,
          finality,
        })
        .onConflictDoUpdate({
          target: [schema.chainEvents.network, schema.chainEvents.signature, schema.chainEvents.instructionIndex],
          set: { finality, attributed: !!attributed },
        });
    }
    if (events.some((e) => e.type === "launch")) {
      await db
        .update(schema.campaigns)
        .set({ launchSignature: signature })
        .where(eq(schema.campaigns.id, campaign.id));
    }
  });
  return events;
}

async function ingestAddress(core: Core, campaign: CampaignRow, address: string): Promise<number> {
  const protocol = core.protocol(campaign.network as Network);
  const [cursor] = await core.db
    .select()
    .from(schema.indexCursors)
    .where(and(eq(schema.indexCursors.network, campaign.network), eq(schema.indexCursors.scopeAddress, address)));

  const pending: { signature: string; finality: "confirmed" | "finalized" }[] = [];
  let before: string | undefined;
  for (let page = 0; page < 20; page++) {
    const batch = await protocol.call((c) =>
      c.getSignaturesForAddress(new PublicKey(address), { before, until: cursor?.cursorSignature ?? undefined, limit: 100 }, "confirmed"),
    );
    pending.push(
      ...batch.map((s) => ({ signature: s.signature, finality: s.confirmationStatus === "finalized" ? ("finalized" as const) : ("confirmed" as const) })),
    );
    if (batch.length < 100) break;
    before = batch[batch.length - 1].signature;
  }

  // Oldest first, and never advance the cursor past a transaction we could not read.
  let processed: string | undefined;
  let gap = false;
  for (const item of pending.reverse()) {
    const tx = await protocol.call((c) =>
      c.getParsedTransaction(item.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }),
    );
    if (!tx) {
      gap = true;
      break;
    }
    await recordTransaction(core, campaign, item.signature, tx, item.finality);
    processed = item.signature;
  }

  const values = {
    network: campaign.network,
    scopeAddress: address,
    campaignId: campaign.id,
    cursorSignature: processed ?? cursor?.cursorSignature ?? null,
    lastSuccess: new Date(),
    gapStatus: gap ? "missing_transaction" : "none",
  };
  await core.db
    .insert(schema.indexCursors)
    .values(values)
    .onConflictDoUpdate({ target: [schema.indexCursors.network, schema.indexCursors.scopeAddress], set: values });
  return pending.length;
}

export async function ingestCampaign(core: Core, campaign: CampaignRow): Promise<number> {
  if (!campaign.vaultPda) return 0;
  let count = await ingestAddress(core, campaign, campaign.vaultPda);
  if (campaign.marketPda) count += await ingestAddress(core, campaign, campaign.marketPda);
  return count;
}

/** Upgrade confirmed records to finalized, and drop events that never finalized. */
export async function reconcileFinality(core: Core, network: Network): Promise<number> {
  const rows = await core.db
    .select()
    .from(schema.chainTransactions)
    .where(and(eq(schema.chainTransactions.network, network), ne(schema.chainTransactions.finality, "finalized")))
    .limit(200);
  if (!rows.length) return 0;
  const protocol = core.protocol(network);
  const statuses = await protocol.call((c) =>
    c.getSignatureStatuses(rows.map((r) => r.signature), { searchTransactionHistory: true }),
  );
  const finalized: string[] = [];
  const vanished: string[] = [];
  statuses.value.forEach((status, i) => {
    if (status?.confirmationStatus === "finalized") finalized.push(rows[i].signature);
    else if (!status && Date.now() - rows[i].observedAt.getTime() > 5 * 60_000) vanished.push(rows[i].signature);
  });
  for (const [list, finality] of [
    [finalized, "finalized"],
    [vanished, "dropped"],
  ] as const) {
    if (!list.length) continue;
    await core.db
      .update(schema.chainTransactions)
      .set({ finality })
      .where(and(eq(schema.chainTransactions.network, network), inArray(schema.chainTransactions.signature, list)));
    await core.db
      .update(schema.chainEvents)
      .set({ finality })
      .where(and(eq(schema.chainEvents.network, network), inArray(schema.chainEvents.signature, list)));
  }
  return finalized.length + vanished.length;
}
