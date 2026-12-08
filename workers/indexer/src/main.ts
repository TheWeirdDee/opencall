// Chain ingestion and reconciliation: account snapshots, price samples, transaction decoding,
// pending-operation recovery, notifications and webhook delivery.
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import {
  baseEnvSchema,
  createCore,
  deliverDueWebhooks,
  heartbeat,
  ingestCampaign,
  parseEnv,
  processOutbox,
  reconcileFinality,
  reconcileOpenOperations,
  samplePrice,
  syncCampaign,
} from "@opencall/core";
import { schema } from "@opencall/db";
import type { Network } from "@opencall/shared";
import { z } from "zod";

const env = parseEnv(baseEnvSchema.extend({ INDEXER_INTERVAL_MS: z.coerce.number().int().min(3000).default(15_000) }));
const core = createCore(env, "indexer", 5);
const lastIngest = new Map<string, number>();
let stopping = false;
/** Last-deploy slot of the program per network; a change means the program was upgraded. */
const programDeploySlot = new Map<Network, string | null>();

const ACTIVE = ["unverified", "funding", "target_met", "eligible", "launch_pending", "launch_blocked", "live", "trading_ended", "resolution_pending"];

async function checkProgram(network: Network) {
  const deployment = await core.protocol(network).verifyDeployment();
  const previous = programDeploySlot.get(network);
  if (previous && deployment.programDeploySlot !== previous) {
    // The program was upgraded while we were running: stop new writes until someone looks.
    await core.db
      .insert(schema.writePolicies)
      .values({ network, paused: true, reason: "The on-chain program changed. New transactions are paused pending review.", updatedBy: "indexer" })
      .onConflictDoUpdate({
        target: schema.writePolicies.network,
        set: { paused: true, reason: "The on-chain program changed. New transactions are paused pending review.", updatedBy: "indexer", updatedAt: new Date() },
      });
    core.log.error({ network, from: previous, to: deployment.programDeploySlot }, "ALERT program changed, writes paused");
  }
  programDeploySlot.set(network, deployment.programDeploySlot);
}

async function tick(network: Network) {
  await reconcileOpenOperations(core, network);
  const campaigns = await core.db
    .select()
    .from(schema.campaigns)
    .where(and(eq(schema.campaigns.network, network), inArray(schema.campaigns.publication, ["published", "quarantined"])));

  let failures = 0;
  for (const campaign of campaigns) {
    const active = ACTIVE.includes(campaign.lifecycle);
    // Defaults: active accounts every tick, inactive every five minutes.
    const due = Date.now() - (lastIngest.get(campaign.id) ?? 0) > (active ? env.INDEXER_INTERVAL_MS - 1000 : 300_000);
    if (!due) continue;
    try {
      const { campaign: fresh, chain } = await syncCampaign(core, campaign.id);
      if (chain) await samplePrice(core, chain, campaign.id);
      else failures++;
      await ingestCampaign(core, fresh);
      lastIngest.set(campaign.id, Date.now());
    } catch (error) {
      failures++;
      core.log.warn({ campaignId: campaign.id, err: (error as Error).message }, "ingest failed");
    }
  }
  await reconcileFinality(core, network);
  await processOutbox(core, network);
  await heartbeat(core, network, "indexer", true, { campaigns: campaigns.length, failures, releaseSha: core.releaseSha });
}

/** Network-independent housekeeping. */
async function housekeeping() {
  await deliverDueWebhooks(core);
  await core.db.delete(schema.authChallenges).where(lt(schema.authChallenges.expiresAt, new Date(Date.now() - 3600_000)));
  await core.db.delete(schema.quotes).where(lt(schema.quotes.expiresAt, new Date(Date.now() - 3600_000)));
  // Signed bytes are kept only while an exact rebroadcast could still matter.
  await core.db.execute(sql`update tx_operations set signed_tx = null where signed_tx is not null and updated_at < now() - interval '1 hour'`);
}

async function main() {
  for (const network of env.WORKER_NETWORKS) await checkProgram(network);
  core.log.info({ networks: env.WORKER_NETWORKS }, "indexer started");
  let rounds = 0;
  while (!stopping) {
    const recheck = rounds++ % 40 === 39;
    for (const network of env.WORKER_NETWORKS) {
      try {
        if (recheck) await checkProgram(network);
        await tick(network);
      } catch (error) {
        core.log.error({ network, err: (error as Error).message }, "indexer tick failed");
        await heartbeat(core, network, "indexer", false, {}, (error as Error).message.slice(0, 200)).catch(() => {});
      }
    }
    await housekeeping().catch((error) => core.log.error({ err: (error as Error).message }, "housekeeping failed"));
    await new Promise((resolve) => setTimeout(resolve, env.INDEXER_INTERVAL_MS));
  }
  await core.close();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

main().catch((error) => {
  core.log.fatal({ err: error.message }, "indexer failed to start");
  process.exit(1);
});
