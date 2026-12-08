// Financial operations: prepare, relay the user's own signature, then prove the result.
// The server never signs for a user, and never asks for a second signature while the first
// could still land.
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { PublicKey, SendTransactionError, Transaction, VersionedTransaction, type ParsedTransactionWithMeta } from "@solana/web3.js";
import bs58 from "bs58";
import { schema } from "@opencall/db";
import {
  buildAction,
  compileUnsigned,
  decodeEvents,
  explainFailure,
  quoteSwap,
  verifySigned,
  type ActionParams,
  type ChainEvent,
  type EventType,
} from "@opencall/pm-amm";
import {
  COPY,
  LIMITS,
  briefMemo,
  formatUnits,
  sha256Hex,
  type ActionName,
  type Brief,
  type Network,
  type OperationAction,
  type OperationDto,
  type PrepareInput,
  type PreparedDto,
} from "@opencall/shared";
import { AppError, conflict, decrypt, encrypt, invalidState, notFound, unavailable, type Core } from "./context";
import { decisionFor, isWritePaused, readCampaignState, syncCampaign, type CampaignChain, type CampaignRow } from "./campaigns";
import { recordTransaction } from "./ingest";
import { publishCampaign } from "./publish";

export type OperationRow = typeof schema.txOperations.$inferSelect;

const OPEN_STATUSES = ["signed", "broadcast", "broadcast_unknown"];
const DECISION_ACTION: Partial<Record<OperationAction, ActionName>> = {
  COMMIT: "commit",
  LAUNCH: "launch",
  CLAIM_COMMITTER: "claimCommitter",
  REFUND: "refund",
  SWAP: "swap",
  DEPOSIT_LP: "depositLp",
  WITHDRAW_LP: "withdrawLp",
  REDEEM_PAIR: "redeemPair",
  CLAIM_RESIDUALS: "claimResiduals",
  RESOLVE: "resolve",
  CLAIM_WINNINGS: "claimWinnings",
};
const EVENT_FOR: Record<OperationAction, EventType> = {
  CREATE_VAULT: "create_vault",
  COMMIT: "commit",
  LAUNCH: "launch",
  CLAIM_COMMITTER: "claim_lp",
  REFUND: "refund",
  SWAP: "swap",
  DEPOSIT_LP: "deposit_lp",
  WITHDRAW_LP: "withdraw_lp",
  REDEEM_PAIR: "redeem_pair",
  CLAIM_RESIDUALS: "claim_residuals",
  RESOLVE: "resolve",
  CLAIM_WINNINGS: "claim_winnings",
};

/**
 * Signed transaction bytes are kept, encrypted, only so the identical bytes can be re-sent while
 * they could still land. The indexer deletes them an hour later.
 */
export function sealSignedTx(core: Core, raw: Buffer): Buffer {
  return Buffer.from(encrypt(core.env, raw.toString("base64")), "utf8");
}

export function openSignedTx(core: Core, sealed: Buffer): Buffer | null {
  try {
    return Buffer.from(decrypt(core.env, sealed.toString("utf8")), "base64");
  } catch {
    // Unreadable (for example, written before encryption): skip the rebroadcast, never guess.
    return null;
  }
}

export function operationDto(row: OperationRow): OperationDto {
  return {
    id: row.id,
    action: row.action as OperationAction,
    campaignId: row.campaignId,
    status: row.status as OperationDto["status"],
    signature: row.signature,
    error: row.error,
    postcondition: row.postcondition ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const reserveFingerprint = (chain: CampaignChain) =>
  sha256Hex(
    [chain.market?.reserveYesBits, chain.market?.reserveNoBits, chain.market?.lZeroBits, chain.market?.lastAccrualTs].join(":"),
  );

async function setStatus(core: Core, id: string, status: string, extra: Partial<OperationRow> = {}): Promise<OperationRow> {
  const [row] = await core.db
    .update(schema.txOperations)
    .set({ ...extra, status, updatedAt: new Date() })
    .where(eq(schema.txOperations.id, id))
    .returning();
  return row;
}

interface BuildResult {
  params: ActionParams;
  preState: Record<string, unknown>;
  expectedExtra: Record<string, string>;
}

function amountOf(input: PrepareInput): bigint {
  if (!input.amountRaw || !/^[1-9]\d*$/.test(input.amountRaw)) throw invalidState(COPY.amountInvalid, "invalid_amount");
  return BigInt(input.amountRaw);
}

async function buildParams(
  core: Core,
  campaign: CampaignRow,
  actor: string,
  input: PrepareInput,
  chain: CampaignChain | null,
): Promise<BuildResult> {
  const protocol = core.protocol(campaign.network as Network);
  const unit = protocol.config.collateralSymbol;
  const need = (balance: string, amount: bigint, label = unit) => {
    if (BigInt(balance) < amount) {
      throw invalidState(COPY.insufficient(formatUnits(balance), label), "insufficient_balance");
    }
  };
  const result = (params: ActionParams, preState: Record<string, unknown> = {}, expectedExtra: Record<string, string> = {}) => ({
    params,
    preState,
    expectedExtra,
  });

  if (input.action === "CREATE_VAULT") {
    if (campaign.publication !== "signed" && campaign.publication !== "creation_pending") {
      throw invalidState("Sign the market brief before creating the vault.", "brief_not_signed");
    }
    const [brief] = await core.db
      .select()
      .from(schema.briefs)
      .where(eq(schema.briefs.campaignId, campaign.id))
      .orderBy(desc(schema.briefs.version))
      .limit(1);
    if (!brief) throw invalidState("Sign the market brief before creating the vault.", "brief_not_signed");
    const signedBrief = JSON.parse(brief.canonicalBytes) as Brief;
    if (actor !== signedBrief.authority) {
      throw new AppError(403, "wrong_authority", "Only the authority wallet named in the brief can create the vault.");
    }
    const clock = await protocol.readClock();
    const planned = Math.floor(Date.parse(signedBrief.plannedTradingEnd) / 1000);
    const projected = clock.unixTimestamp + signedBrief.commitDurationSecs + signedBrief.marketDurationSecs;
    // Reserve 30s inside the tolerance for the time between signing and the chain clock advancing;
    // never let the reserved margin drive the threshold negative.
    if (Math.abs(projected - planned) > Math.max(signedBrief.timingToleranceSecs - 30, 0)) {
      throw invalidState(
        "The signed schedule is too old to create the vault within tolerance. Review the brief and sign it again.",
        "brief_expired",
      );
    }
    const vaultId = BigInt(`0x${sha256Hex(`${campaign.id}:${brief.hash}`).slice(0, 12)}`);
    const vault = protocol.vaultPda(vaultId);
    const existing = await protocol.call((c) => c.getAccountInfo(vault));
    if (existing) throw conflict("A vault for this brief already exists. Reconcile it instead of creating another.", "vault_exists");
    return result(
      {
        action: "CREATE_VAULT",
        vaultId,
        name: signedBrief.onChainName,
        commitDurationSecs: signedBrief.commitDurationSecs,
        marketDurationSecs: signedBrief.marketDurationSecs,
        minTotalRaw: BigInt(signedBrief.minTotalRaw),
        memo: briefMemo(campaign.id, brief.hash),
      },
      {},
      { vaultId: vaultId.toString() },
    );
  }

  if (!campaign.vaultPda || !chain) throw unavailable();
  const position = await protocol.readPosition(actor, campaign.vaultPda, chain.market);
  const vault = campaign.vaultPda;
  const market = chain.market;
  const pre = {
    slot: position.slot,
    collateralRaw: position.collateralRaw,
    yesRaw: position.yesRaw,
    noRaw: position.noRaw,
    commit: position.commit,
    lp: position.lp,
  };
  const needMarket = () => {
    if (!market) throw invalidState("The market has not launched.", "not_launched");
    return market;
  };

  switch (input.action) {
    case "COMMIT": {
      const amount = amountOf(input);
      if (!input.side) throw invalidState(COPY.chooseSide, "side_required");
      if (amount < LIMITS.minCommitRaw) throw invalidState(COPY.commitMinimum("1", unit), "below_minimum");
      need(position.collateralRaw, amount);
      return result({ action: "COMMIT", vault, side: input.side, amountRaw: amount }, pre, { amountRaw: amount.toString(), side: input.side });
    }
    case "LAUNCH": {
      const marketId = BigInt(`0x${sha256Hex(`${campaign.id}:${actor}:${Date.now()}`).slice(0, 12)}`);
      return result({ action: "LAUNCH", vault, marketId }, pre);
    }
    case "CLAIM_COMMITTER": {
      if (!position.commit) throw invalidState("This wallet made no commitment to this campaign.", "no_commitment");
      if (position.commit.claimed) throw invalidState("This position was already claimed.", "already_claimed");
      return result({ action: "CLAIM_COMMITTER", vault, market: needMarket().address }, pre);
    }
    case "REFUND": {
      if (!position.commit) throw invalidState("This wallet made no commitment to this campaign.", "no_commitment");
      if (position.commit.claimed) throw invalidState("This commitment was already refunded.", "already_claimed");
      const total = BigInt(position.commit.yesRaw) + BigInt(position.commit.noRaw);
      return result({ action: "REFUND", vault }, pre, { amountRaw: total.toString() });
    }
    case "SWAP": {
      const m = needMarket();
      if (!input.quoteId) throw invalidState(COPY.quoteStale, "quote_required");
      const [quote] = await core.db.select().from(schema.quotes).where(eq(schema.quotes.id, input.quoteId));
      if (
        !quote ||
        quote.campaignId !== campaign.id ||
        (quote.wallet && quote.wallet !== actor) ||
        quote.expiresAt.getTime() < Date.now() ||
        quote.reserveFingerprint !== reserveFingerprint(chain)
      ) {
        throw invalidState(COPY.quoteStale, "stale_quote");
      }
      const direction = quote.direction as Extract<ActionParams, { action: "SWAP" }>["direction"];
      const amount = BigInt(quote.amountInRaw);
      const minOut = BigInt(quote.minOutRaw);
      if (minOut <= 0n) throw invalidState("The amount is too small to receive anything.", "dust");
      const from = direction.split("To")[0];
      need(from === "usdc" ? position.collateralRaw : from === "yes" ? position.yesRaw : position.noRaw, amount, from === "usdc" ? unit : from.toUpperCase());
      // The signed minimum must still be reachable at the current chain clock.
      const current = quoteSwap(m, direction, amount, chain.chainNow);
      if (current.outRaw < minOut) throw invalidState(COPY.quoteStale, "stale_quote");
      return result({ action: "SWAP", market: m, direction, amountRaw: amount, minOutRaw: minOut }, pre, {
        direction,
        amountRaw: amount.toString(),
        minOutRaw: minOut.toString(),
      });
    }
    case "DEPOSIT_LP": {
      const amount = amountOf(input);
      need(position.collateralRaw, amount);
      return result({ action: "DEPOSIT_LP", market: needMarket(), amountRaw: amount }, pre, { amountRaw: amount.toString() });
    }
    case "WITHDRAW_LP": {
      const shares = amountOf(input);
      if (!position.lp || BigInt(position.lp.sharesBits) < shares) {
        throw invalidState("Your liquidity position holds fewer shares than that.", "insufficient_shares");
      }
      return result({ action: "WITHDRAW_LP", market: needMarket(), sharesBits: shares }, pre, { sharesBits: shares.toString() });
    }
    case "REDEEM_PAIR": {
      const amount = amountOf(input);
      need(position.yesRaw, amount, "YES");
      need(position.noRaw, amount, "NO");
      return result({ action: "REDEEM_PAIR", market: needMarket(), amountRaw: amount }, pre, { amountRaw: amount.toString() });
    }
    case "CLAIM_RESIDUALS": {
      if (!position.lp) throw invalidState("This wallet has no liquidity position here.", "no_lp_position");
      return result({ action: "CLAIM_RESIDUALS", market: needMarket() }, pre);
    }
    case "RESOLVE": {
      const m = needMarket();
      if (actor !== m.authority) {
        throw new AppError(403, "not_authority", "Only the on-chain market authority can resolve this market.");
      }
      if (!input.resolutionIntentId) throw invalidState("Sign your evidence and rationale first.", "intent_required");
      const [intent] = await core.db
        .select()
        .from(schema.resolutionIntents)
        .where(eq(schema.resolutionIntents.id, input.resolutionIntentId));
      if (!intent || intent.campaignId !== campaign.id || intent.authority !== actor) {
        throw invalidState("The signed resolution intent does not belong to this market.", "intent_mismatch");
      }
      return result({ action: "RESOLVE", market: m, side: intent.side as "yes" | "no" }, pre, {
        side: intent.side,
        resolutionIntentId: intent.id,
      });
    }
    case "CLAIM_WINNINGS": {
      const m = needMarket();
      if (BigInt(position.yesRaw) === 0n && BigInt(position.noRaw) === 0n) {
        throw invalidState("This wallet holds no outcome tokens for this market.", "nothing_to_claim");
      }
      return result({ action: "CLAIM_WINNINGS", market: m }, pre);
    }
  }
}

export interface Simulation {
  ok: boolean;
  unitsConsumed: number | null;
}

export async function prepareOperation(
  core: Core,
  network: Network,
  actor: string,
  input: PrepareInput,
  idempotencyKey: string,
): Promise<PreparedDto> {
  const [campaign] = await core.db
    .select()
    .from(schema.campaigns)
    .where(and(eq(schema.campaigns.id, input.campaignId), eq(schema.campaigns.network, network)));
  if (!campaign) throw notFound();
  const protocol = core.protocol(network);
  const requestHash = sha256Hex(JSON.stringify([input, actor]));

  const [existing] = await core.db
    .select()
    .from(schema.txOperations)
    .where(
      and(
        eq(schema.txOperations.network, network),
        eq(schema.txOperations.actor, actor),
        eq(schema.txOperations.idempotencyKey, idempotencyKey),
      ),
    );
  if (existing) {
    if (existing.requestHash !== requestHash) throw conflict("That request key was already used for a different action.", "idempotency_mismatch");
    if (existing.status !== "prepared") {
      throw conflict("This action was already submitted. Check its status before trying again.", "already_submitted");
    }
  }

  // Anything this wallet already signed for this action must be settled first.
  const open = await core.db
    .select()
    .from(schema.txOperations)
    .where(
      and(
        eq(schema.txOperations.campaignId, campaign.id),
        eq(schema.txOperations.actor, actor),
        eq(schema.txOperations.action, input.action),
        inArray(schema.txOperations.status, OPEN_STATUSES),
      ),
    );
  for (const op of open) {
    const settled = await reconcileOperation(core, op);
    if (OPEN_STATUSES.includes(settled.status)) {
      throw new AppError(409, "pending_operation", COPY.broadcastUnknown, { operationId: op.id }, true);
    }
  }

  const state = await readCampaignState(core, campaign, 0);
  if (input.action === "CREATE_VAULT") {
    const paused = await isWritePaused(core, network, true);
    if (paused) throw invalidState(paused, "writes_paused");
  } else {
    if (state.freshness !== "fresh" || !state.chain) throw unavailable(COPY.staleRead);
    const decision = await decisionFor(core, state.campaign, state.chain, state.freshness);
    const name = DECISION_ACTION[input.action]!;
    if (!decision.actions[name].allowed) {
      throw invalidState(decision.actions[name].reason ?? "This action is not available now.", "action_unavailable");
    }
  }

  const actorKey = new PublicKey(actor);
  const built = await buildParams(core, state.campaign, actor, input, state.chain);
  const action = await buildAction(protocol, actorKey, built.params);
  const { blockhash, lastValidBlockHeight } = await protocol.call((c) => c.getLatestBlockhash("confirmed"));
  const compiled = compileUnsigned(action.instructions, actorKey, blockhash, lastValidBlockHeight);

  const message = compiled.transaction.compileMessage();
  const simulation = await protocol.call((c) =>
    c.simulateTransaction(new VersionedTransaction(message), { sigVerify: false, commitment: "confirmed" }),
  );
  if (simulation.value.err) {
    const failure = explainFailure(simulation.value.logs, simulation.value.err);
    if (input.action === "DEPOSIT_LP" && failure.code === "ComputeBudgetExceeded") {
      throw invalidState(COPY.depositComputeLimit, "compute_limit");
    }
    if (failure.code === "InsufficientSol") throw invalidState(COPY.insufficientSol(protocol.config.label.toLowerCase()), "insufficient_sol");
    throw invalidState(COPY.simulationRejected(failure.reason), "simulation_failed");
  }
  const fee = await protocol.call((c) => c.getFeeForMessage(message, "confirmed"));

  const expected = { ...action.expected, ...built.expectedExtra };
  const expiresAt = new Date(Date.now() + 60_000);
  const values = {
    network,
    campaignId: campaign.id,
    actor,
    action: input.action,
    idempotencyKey,
    requestHash,
    expected,
    preState: built.preState,
    preparedTx: compiled.base64,
    messageHash: compiled.messageHash,
    blockhash,
    lastValidHeight: lastValidBlockHeight,
  };
  const [row] = existing
    ? await core.db.update(schema.txOperations).set({ ...values, updatedAt: new Date() }).where(eq(schema.txOperations.id, existing.id)).returning()
    : await core.db.insert(schema.txOperations).values(values).returning();

  return {
    operationId: row.id,
    action: input.action,
    transaction: compiled.base64,
    messageHash: compiled.messageHash,
    summary: action.summary,
    feePayer: actor,
    programId: protocol.config.programId,
    mint: protocol.config.collateralMint,
    expected,
    blockhash,
    lastValidBlockHeight,
    expiresAt: expiresAt.toISOString(),
    estimatedFeeLamports: fee.value ?? 5000,
    simulation: { ok: true, unitsConsumed: simulation.value.unitsConsumed ?? null },
  };
}

export async function getOperation(core: Core, network: Network, id: string): Promise<OperationRow> {
  const [row] = await core.db
    .select()
    .from(schema.txOperations)
    .where(and(eq(schema.txOperations.id, id), eq(schema.txOperations.network, network)));
  if (!row) throw notFound();
  return row;
}

export async function broadcastOperation(core: Core, row: OperationRow, signedBase64: string): Promise<OperationRow> {
  if (row.status !== "prepared") return reconcileOperation(core, row);
  const protocol = core.protocol(row.network as Network);
  let verified: ReturnType<typeof verifySigned>;
  try {
    verified = verifySigned(row.preparedTx, signedBase64, protocol.programId);
  } catch (error) {
    throw invalidState((error as Error).message, "signature_mismatch");
  }
  // Persist the signature before sending so a lost response can still be reconciled.
  const [claimed] = await core.db
    .update(schema.txOperations)
    .set({ status: "signed", signature: verified.signature, signedTx: sealSignedTx(core, verified.raw), updatedAt: new Date() })
    .where(and(eq(schema.txOperations.id, row.id), eq(schema.txOperations.status, "prepared")))
    .returning();
  if (!claimed) return reconcileOperation(core, await getOperation(core, row.network as Network, row.id));
  if (row.action === "CREATE_VAULT" && row.campaignId) {
    await core.db
      .update(schema.campaigns)
      .set({ publication: "creation_pending", creationSignature: verified.signature, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, row.campaignId));
  }

  try {
    await protocol.connection.sendRawTransaction(verified.raw, { preflightCommitment: "confirmed", maxRetries: 3 });
  } catch (error) {
    const logs = error instanceof SendTransactionError ? (error.logs ?? []) : [];
    const message = (error as Error).message;
    if (/Simulation failed|Transaction simulation failed/.test(message) && !/already been processed/.test(message)) {
      // Preflight refused it, so it was never forwarded to a leader.
      const failure = explainFailure(logs, message);
      await revertCreation(core, claimed);
      return setStatus(core, row.id, "rejected", { error: COPY.simulationRejected(failure.reason), signedTx: null });
    }
    core.log.warn({ operationId: row.id, err: message }, "broadcast response lost");
    return setStatus(core, row.id, "broadcast_unknown", { error: COPY.broadcastUnknown });
  }
  const sent = await setStatus(core, row.id, "broadcast");
  return waitForOperation(core, sent, 25_000);
}

export async function waitForOperation(core: Core, row: OperationRow, timeoutMs: number): Promise<OperationRow> {
  const deadline = Date.now() + timeoutMs;
  let current = row;
  while (Date.now() < deadline && OPEN_STATUSES.includes(current.status)) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    current = await reconcileOperation(core, current).catch(() => current);
  }
  return current;
}

async function revertCreation(core: Core, row: OperationRow): Promise<void> {
  if (row.action !== "CREATE_VAULT" || !row.campaignId) return;
  await core.db
    .update(schema.campaigns)
    .set({ publication: "signed", creationSignature: null, updatedAt: new Date() })
    .where(and(eq(schema.campaigns.id, row.campaignId), eq(schema.campaigns.publication, "creation_pending")));
}

/** Does the confirmed transaction contain exactly the event this operation promised? */
export function matchingEvent(row: OperationRow, events: ChainEvent[]): ChainEvent | null {
  const expected = row.expected;
  return (
    events.find((event) => {
      if (event.type !== EVENT_FOR[row.action as OperationAction] || event.actor !== row.actor) return false;
      if (expected.vault && event.vault && event.vault !== expected.vault) return false;
      if (expected.market && event.market && event.market !== expected.market) return false;
      switch (row.action as OperationAction) {
        case "COMMIT":
          return event.inputRaw === expected.amountRaw && event.detail === expected.side;
        case "SWAP":
          return (
            event.detail === expected.direction &&
            event.inputRaw === expected.amountRaw &&
            BigInt(event.outputRaw ?? 0) >= BigInt(expected.minOutRaw)
          );
        case "DEPOSIT_LP":
          return event.inputRaw === expected.amountRaw;
        case "REDEEM_PAIR":
          return event.outputRaw === expected.amountRaw;
        case "REFUND":
          return event.outputRaw === expected.amountRaw;
        case "RESOLVE":
          return event.detail === expected.side;
        default:
          return true;
      }
    }) ?? null
  );
}

async function settle(core: Core, row: OperationRow, finality: "confirmed" | "finalized"): Promise<OperationRow> {
  const protocol = core.protocol(row.network as Network);
  const tx: ParsedTransactionWithMeta | null = await protocol.call((c) =>
    c.getParsedTransaction(row.signature!, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }),
  );
  if (!tx) return row;
  if (tx.meta?.err) {
    await revertCreation(core, row);
    return setStatus(core, row.id, "confirmed_failed", { error: COPY.confirmedError, signedTx: null });
  }
  const [campaign] = row.campaignId
    ? await core.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, row.campaignId))
    : [undefined];
  const event = matchingEvent(row, decodeEvents(protocol, tx));
  if (!event) return setStatus(core, row.id, "mismatch", { error: "The confirmed transaction did not produce the expected result." });

  if (campaign) {
    if (row.action === "CREATE_VAULT") {
      const published = await publishCampaign(core, campaign.id, row.signature!, tx, row.expected.vault);
      if (!published.published && published.reason === "vault account not readable yet") return row;
    }
    const { chain, campaign: fresh } = await syncCampaign(core, campaign.id);
    if (row.action === "LAUNCH" && !chain?.vault.launched) return row;
    if (row.action === "RESOLVE" && !chain?.market?.resolved) return row;
    await recordTransaction(core, fresh, row.signature!, tx, finality);
    if (row.action === "RESOLVE" && row.expected.resolutionIntentId) {
      await core.db
        .update(schema.resolutionIntents)
        .set({ operationId: row.id, resultingSignature: row.signature })
        .where(eq(schema.resolutionIntents.id, row.expected.resolutionIntentId));
    }
  }

  return setStatus(core, row.id, finality, {
    error: null,
    signedTx: null,
    postcondition: {
      slot: tx.slot,
      blockTime: tx.blockTime,
      feeLamports: tx.meta?.fee,
      event: event.type,
      detail: event.detail,
      inputRaw: event.inputRaw,
      outputRaw: event.outputRaw,
      feeDaoRaw: event.feeDaoRaw,
      feeCreatorRaw: event.feeCreatorRaw,
    },
  });
}

/** Move an operation forward using only what the chain says. */
export async function reconcileOperation(core: Core, row: OperationRow): Promise<OperationRow> {
  if (!row.signature || ![...OPEN_STATUSES, "confirmed"].includes(row.status)) return row;
  const protocol = core.protocol(row.network as Network);
  const statuses = await protocol.call((c) => c.getSignatureStatuses([row.signature!], { searchTransactionHistory: true }));
  const status = statuses.value[0];
  if (status?.err) {
    await revertCreation(core, row);
    return setStatus(core, row.id, "confirmed_failed", { error: COPY.confirmedError, signedTx: null });
  }
  if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
    if (row.status === "confirmed") {
      return status.confirmationStatus === "finalized" ? setStatus(core, row.id, "finalized") : row;
    }
    return settle(core, row, status.confirmationStatus);
  }
  if (status || row.status === "confirmed") return row;

  const height = await protocol.call((c) => c.getBlockHeight("finalized"));
  if (height > row.lastValidHeight) {
    // One last history lookup before declaring it dead.
    const again = await protocol.call((c) => c.getSignatureStatuses([row.signature!], { searchTransactionHistory: true }));
    if (again.value[0]) return row;
    await revertCreation(core, row);
    return setStatus(core, row.id, "expired_unlanded", { error: COPY.expired, signedTx: null });
  }
  const signedBytes = row.signedTx ? openSignedTx(core, row.signedTx) : null;
  if (signedBytes) {
    // Re-send the identical signed bytes; this cannot create a second action.
    await protocol.connection.sendRawTransaction(signedBytes, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
  }
  return row;
}

/** Reconcile operations left open by lost responses or restarts. */
export async function reconcileOpenOperations(core: Core, network: Network): Promise<number> {
  const rows = await core.db
    .select()
    .from(schema.txOperations)
    .where(
      and(
        eq(schema.txOperations.network, network),
        or(inArray(schema.txOperations.status, OPEN_STATUSES), eq(schema.txOperations.status, "confirmed")),
      ),
    )
    .orderBy(schema.txOperations.updatedAt)
    .limit(50);
  for (const row of rows) {
    await reconcileOperation(core, row).catch((error) =>
      core.log.warn({ operationId: row.id, err: (error as Error).message }, "reconcile failed"),
    );
  }
  return rows.length;
}

/**
 * For wallets that sign and send themselves: record the returned signature, then let
 * reconciliation prove what the transaction actually did.
 */
/** Wait briefly for a wallet-sent transaction and require it to do exactly what was prepared. */
async function verifyLanded(core: Core, row: OperationRow, signature: string): Promise<void> {
  const protocol = core.protocol(row.network as Network);
  for (let attempt = 0; attempt < 10; attempt++) {
    const landed = await protocol
      .call((c) => c.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }))
      .catch(() => null);
    if (landed) {
      if (landed.transaction.message.version !== "legacy") {
        throw invalidState("The wallet changed the transaction format, so it cannot be matched to what was prepared.", "signature_mismatch");
      }
      const tx = Transaction.populate(landed.transaction.message as Parameters<typeof Transaction.populate>[0], landed.transaction.signatures);
      try {
        verifySigned(row.preparedTx, tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), protocol.programId, { landed: true });
      } catch (e) {
        throw invalidState(`The transaction your wallet sent does not match what was prepared: ${(e as Error).message}`, "signature_mismatch");
      }
      if (tx.feePayer?.toBase58() !== row.actor) throw invalidState("The transaction was sent from another wallet.", "signature_mismatch");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw invalidState(
    "Your wallet sent a transaction that has not appeared on Solana yet. Check your activity in a minute before trying again.",
    "signature_unconfirmed",
  );
}

export async function attachOperation(core: Core, row: OperationRow, signature: string): Promise<OperationRow> {
  if (row.status !== "prepared") return reconcileOperation(core, row);
  // A self-sending wallet returns only a signature, not the signed bytes. Verify the signature
  // really signs the prepared message (same fee payer and instructions) before trusting it.
  const prepared = Transaction.from(Buffer.from(row.preparedTx, "base64"));
  prepared.addSignature(new PublicKey(row.actor), Buffer.from(bs58.decode(signature)));
  // Wallets that send for themselves may first add a priority fee or refresh the blockhash. Then the
  // signature covers a different message, so check the transaction that actually landed instead.
  if (!prepared.verifySignatures()) await verifyLanded(core, row, signature);
  const [claimed] = await core.db
    .update(schema.txOperations)
    .set({ status: "broadcast", signature, updatedAt: new Date() })
    .where(and(eq(schema.txOperations.id, row.id), eq(schema.txOperations.status, "prepared")))
    .returning();
  if (!claimed) return reconcileOperation(core, await getOperation(core, row.network as Network, row.id));
  if (row.action === "CREATE_VAULT" && row.campaignId) {
    await core.db
      .update(schema.campaigns)
      .set({ publication: "creation_pending", creationSignature: signature, updatedAt: new Date() })
      .where(eq(schema.campaigns.id, row.campaignId));
  }
  return waitForOperation(core, claimed, 20_000);
}
