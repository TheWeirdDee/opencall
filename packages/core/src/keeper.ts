// Permissionless launches with durable jobs: one logical job per campaign, leased rows,
// every attempt's signature stored before it is sent, and reconciliation before any retry.
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { Keypair, PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { schema } from "@opencall/db";
import { buildAction, compileUnsigned, explainFailure } from "@opencall/pm-amm";
import { LIMITS, sha256Hex, type Network } from "@opencall/shared";
import { type Core } from "./context";
import { isWritePaused, syncCampaign } from "./campaigns";
import { recordTransaction } from "./ingest";

export const MIN_KEEPER_LAMPORTS = 40_000_000;
const BACKOFF_SECS = [5, 15, 30, 60, 120];
const LEASE_MS = 90_000;

export type JobRow = typeof schema.jobs.$inferSelect;

export function backoffSecs(attempt: number): number {
  return BACKOFF_SECS[Math.min(Math.max(attempt - 1, 0), BACKOFF_SECS.length - 1)];
}

export function keypairFromSecret(secret: string): Keypair {
  const text = secret.trim();
  return Keypair.fromSecretKey(text.startsWith("[") ? Uint8Array.from(JSON.parse(text)) : bs58.decode(text));
}

/** Create a launch job for every published, unlaunched campaign whose commitments closed. */
export async function scheduleLaunchJobs(core: Core, network: Network): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const due = await core.db
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(
      and(
        eq(schema.campaigns.network, network),
        eq(schema.campaigns.publication, "published"),
        isNull(schema.campaigns.launchedAt),
        lte(schema.campaigns.commitEndTs, now + 5),
        inArray(schema.campaigns.lifecycle, ["funding", "target_met", "eligible", "launch_blocked", "launch_pending", "unverified"]),
      ),
    );
  for (const campaign of due) {
    await core.db
      .insert(schema.jobs)
      .values({ network, campaignId: campaign.id, type: "launch", logicalKey: `launch:${campaign.id}` })
      .onConflictDoNothing();
  }
  return due.length;
}

export async function claimJob(core: Core, network: Network, type: string, owner: string): Promise<JobRow | null> {
  const result = await core.db.execute(sql`
    update jobs set lease_owner = ${owner},
      lease_until = now() + (${LEASE_MS} * interval '1 millisecond'),
      updated_at = now()
    where id = (
      select id from jobs
      where network = ${network} and type = ${type} and state in ('pending','submitted')
        and run_after <= now() and (lease_until is null or lease_until < now())
      order by run_after
      for update skip locked
      limit 1
    )
    returning id`);
  const id = (result.rows[0] as { id: string } | undefined)?.id;
  if (!id) return null;
  const [job] = await core.db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
  return job;
}

async function finishJob(core: Core, job: JobRow, state: string, delaySecs = 0, error: string | null = null) {
  await core.db
    .update(schema.jobs)
    .set({
      state,
      lastError: error,
      runAfter: new Date(Date.now() + delaySecs * 1000),
      leaseOwner: null,
      leaseUntil: null,
      updatedAt: new Date(),
    })
    .where(eq(schema.jobs.id, job.id));
}

async function setBlocked(core: Core, campaignId: string, reason: string | null) {
  await core.db.update(schema.campaigns).set({ launchBlockedReason: reason }).where(eq(schema.campaigns.id, campaignId));
}

export interface LaunchOutcome {
  state: "done" | "waiting" | "retry" | "submitted";
  detail: string;
  signature?: string;
}

/**
 * Settle the previous attempt, if any. Returns null when it is safe to build a new one.
 */
async function settlePrevious(core: Core, job: JobRow, network: Network): Promise<LaunchOutcome | null> {
  const attempts = await core.db
    .select()
    .from(schema.jobAttempts)
    .where(and(eq(schema.jobAttempts.jobId, job.id), eq(schema.jobAttempts.state, "submitted")));
  const protocol = core.protocol(network);
  for (const attempt of attempts) {
    if (!attempt.signature) continue;
    const status = (
      await protocol.call((c) => c.getSignatureStatuses([attempt.signature!], { searchTransactionHistory: true }))
    ).value[0];
    const mark = (state: string, error: string | null = null) =>
      core.db.update(schema.jobAttempts).set({ state, error, updatedAt: new Date() }).where(eq(schema.jobAttempts.id, attempt.id));
    if (status?.err) {
      await mark("failed", JSON.stringify(status.err));
      continue;
    }
    if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized")) {
      const { campaign, chain } = await syncCampaign(core, job.campaignId!);
      if (!chain?.vault.launched) return { state: "submitted", detail: "confirmed, waiting for linked market" };
      const tx = await protocol.call((c) =>
        c.getParsedTransaction(attempt.signature!, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }),
      );
      if (tx) await recordTransaction(core, campaign, attempt.signature, tx, "confirmed");
      await mark("confirmed");
      await core.db
        .update(schema.jobAttempts)
        .set({ timing: { eligibleToConfirmedMs: Date.now() - job.createdAt.getTime() } })
        .where(eq(schema.jobAttempts.id, attempt.id));
      return { state: "done", detail: "launched", signature: attempt.signature };
    }
    const height = await protocol.call((c) => c.getBlockHeight("finalized"));
    // A signature that stays "processed" (landed but not confirmed) past its blockhash window is
    // as good as dead: expire it so a new attempt with a fresh blockhash can be built.
    const unconfirmed = !status || status.confirmationStatus === "processed";
    if (unconfirmed && attempt.expiryHeight && height > attempt.expiryHeight) {
      await mark("expired");
      continue;
    }
    return { state: "submitted", detail: "attempt still pending", signature: attempt.signature };
  }
  return null;
}

export async function runLaunchJob(core: Core, job: JobRow, payer: Keypair): Promise<LaunchOutcome> {
  const network = job.network as Network;
  const protocol = core.protocol(network);
  const campaignId = job.campaignId!;
  const finish = async (outcome: LaunchOutcome, delay = 0) => {
    const state = outcome.state === "done" ? "done" : outcome.state === "submitted" ? "submitted" : "pending";
    await finishJob(core, job, state, delay, outcome.state === "retry" ? outcome.detail : null);
    return outcome;
  };

  return core.db.transaction(async (lockTx) => {
    // Held for the duration of the attempt so no second worker can submit for this campaign.
    const locked = await lockTx.execute(sql`select pg_try_advisory_xact_lock(hashtext(${campaignId})) as ok`);
    if (!(locked.rows[0] as { ok: boolean }).ok) return finish({ state: "waiting", detail: "another worker holds the lock" }, 5);

    const previous = await settlePrevious(core, job, network);
    if (previous) return finish(previous, previous.state === "submitted" ? 5 : 0);

    const { campaign, chain } = await syncCampaign(core, campaignId);
    if (!chain || campaign.publication !== "published") {
      return finish({ state: "retry", detail: "chain state is unavailable or quarantined" }, 15);
    }
    if (chain.vault.launched) {
      await setBlocked(core, campaignId, null);
      return finish({ state: "done", detail: "already launched" });
    }
    const { vault, chainNow } = chain;
    if (chainNow < vault.commitEndTs) return finish({ state: "waiting", detail: "commitments still open" }, Math.max(vault.commitEndTs - chainNow, 5));
    const met = BigInt(vault.yesRaw) + BigInt(vault.noRaw) >= BigInt(vault.minTotalRaw);
    if (!met || chainNow + LIMITS.launchHeadroomSecs >= vault.marketEndTs) {
      await setBlocked(core, campaignId, null);
      return finish({ state: "done", detail: met ? "launch window closed" : "target not reached" });
    }
    const paused = await isWritePaused(core, network, true);
    if (paused) return finish({ state: "retry", detail: paused }, 30);

    const attemptNo = job.attemptCount + 1;
    await core.db.update(schema.jobs).set({ attemptCount: attemptNo }).where(eq(schema.jobs.id, job.id));
    const delay = backoffSecs(attemptNo);

    const balance = await protocol.call((c) => c.getBalance(payer.publicKey));
    if (balance < MIN_KEEPER_LAMPORTS) {
      await setBlocked(core, campaignId, "the keeper does not have enough SOL. Any wallet can launch it instead");
      core.log.error({ balance }, "ALERT keeper SOL balance is too low");
      return finish({ state: "retry", detail: "insufficient keeper SOL" }, delay);
    }

    const marketId = BigInt(`0x${sha256Hex(`${campaignId}:${attemptNo}:${job.id}`).slice(0, 12)}`);
    const built = await buildAction(protocol, payer.publicKey, { action: "LAUNCH", vault: vault.address, marketId });
    const { blockhash, lastValidBlockHeight } = await protocol.call((c) => c.getLatestBlockhash("confirmed"));
    const { transaction } = compileUnsigned(built.instructions, payer.publicKey, blockhash, lastValidBlockHeight);
    const simulation = await protocol.call((c) =>
      c.simulateTransaction(new VersionedTransaction(transaction.compileMessage()), { sigVerify: false, commitment: "confirmed" }),
    );
    if (simulation.value.err) {
      const failure = explainFailure(simulation.value.logs, simulation.value.err);
      await setBlocked(core, campaignId, failure.reason);
      await core.db.insert(schema.jobAttempts).values({ jobId: job.id, attemptNo, state: "simulation_failed", error: failure.code });
      return finish({ state: "retry", detail: failure.reason }, delay);
    }

    transaction.sign(payer);
    const signature = bs58.encode(transaction.signature!);
    await core.db.insert(schema.jobAttempts).values({
      jobId: job.id,
      attemptNo,
      signature,
      blockhash,
      expiryHeight: lastValidBlockHeight,
      state: "submitted",
    });
    await finishJob(core, job, "submitted", 3);
    await setBlocked(core, campaignId, null);
    try {
      await protocol.connection.sendRawTransaction(transaction.serialize(), { preflightCommitment: "confirmed" });
      await protocol.connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    } catch (error) {
      // Unknown outcome: the next run reconciles this exact signature before doing anything else.
      core.log.warn({ campaignId, err: (error as Error).message }, "launch response uncertain");
      return finish({ state: "submitted", detail: "waiting for confirmation", signature }, 5);
    }
    const settled = await settlePrevious(core, job, network);
    return finish(settled ?? { state: "submitted", detail: "waiting", signature }, 3);
  });
}

export async function heartbeat(
  core: Core,
  network: Network,
  service: string,
  ok: boolean,
  detail: Record<string, unknown> = {},
  error: string | null = null,
): Promise<void> {
  const values = {
    network,
    service,
    lastOk: ok ? new Date() : undefined,
    lastError: error,
    detail: { ...detail, releaseSha: core.releaseSha },
    checkedAt: new Date(),
  };
  await core.db
    .insert(schema.serviceHealth)
    .values(values)
    .onConflictDoUpdate({ target: [schema.serviceHealth.network, schema.serviceHealth.service], set: values });
}

export const keeperPublicKey = (payer: Keypair): string => new PublicKey(payer.publicKey).toBase58();
