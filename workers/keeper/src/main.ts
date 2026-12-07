// Persistent launch keeper. Holds only its own low-balance payer key; it can never move
// participant funds or resolve a market.
import { hostname } from "node:os";
import { z } from "zod";
import {
  MIN_KEEPER_LAMPORTS,
  baseEnvSchema,
  claimJob,
  createCore,
  heartbeat,
  keypairFromSecret,
  parseEnv,
  runLaunchJob,
  scheduleLaunchJobs,
  syncCampaign,
} from "@opencall/core";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { schema } from "@opencall/db";
import type { Network } from "@opencall/shared";

const env = parseEnv(
  baseEnvSchema.extend({
    DEVNET_KEEPER_KEYPAIR_SECRET: z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined)),
    KEEPER_INTERVAL_MS: z.coerce.number().int().min(2000).default(15_000),
  }),
);
const core = createCore(env, "keeper", 5);
const network: Network = "devnet";
// A deployment must have a key. Locally the keeper stays off without one, and launches can
// still be submitted by anyone from the campaign page, because launch is permissionless.
if (!env.DEVNET_KEEPER_KEYPAIR_SECRET && env.NODE_ENV === "production") {
  throw new Error("Invalid environment: DEVNET_KEEPER_KEYPAIR_SECRET is required in production");
}
const payer = env.DEVNET_KEEPER_KEYPAIR_SECRET ? keypairFromSecret(env.DEVNET_KEEPER_KEYPAIR_SECRET) : null;
const owner = `${hostname()}:${process.pid}`;
let stopping = false;

async function tick() {
  // Refresh campaigns approaching their close so scheduling uses current chain state.
  const closing = await core.db
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(
      and(
        eq(schema.campaigns.network, network),
        eq(schema.campaigns.publication, "published"),
        isNull(schema.campaigns.launchedAt),
        inArray(schema.campaigns.lifecycle, ["funding", "target_met", "eligible", "launch_blocked", "launch_pending", "unverified"]),
      ),
    )
    .limit(40);
  for (const { id } of closing) await syncCampaign(core, id);

  await scheduleLaunchJobs(core, network);
  for (let i = 0; i < 10 && !stopping; i++) {
    const job = await claimJob(core, network, "launch", owner);
    if (!job) break;
    const outcome = await runLaunchJob(core, job, payer!);
    core.log.info({ campaignId: job.campaignId, jobId: job.id, outcome }, "launch job processed");
  }

  const balance = await core.protocol(network).call((c) => c.getBalance(payer!.publicKey));
  if (balance < MIN_KEEPER_LAMPORTS) core.log.error({ balance }, "ALERT keeper SOL balance is too low");
  await heartbeat(core, network, "keeper", true, {
    payer: payer!.publicKey.toBase58(),
    lamports: balance,
    lowBalance: balance < MIN_KEEPER_LAMPORTS,
    releaseSha: core.releaseSha,
  });
}

async function main() {
  if (!payer) {
    core.log.warn(
      "keeper disabled: DEVNET_KEEPER_KEYPAIR_SECRET is not set. Automatic launches are off; anyone can still launch an eligible campaign from its page.",
    );
    await core.close();
    return;
  }
  await core.protocol(network).verifyDeployment();
  core.log.info({ payer: payer.publicKey.toBase58(), owner }, "keeper started");
  while (!stopping) {
    try {
      await tick();
    } catch (error) {
      core.log.error({ err: (error as Error).message }, "keeper tick failed");
      await heartbeat(core, network, "keeper", false, {}, (error as Error).message.slice(0, 200)).catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, env.KEEPER_INTERVAL_MS));
  }
  await core.close();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopping = true;
    // Leases expire on their own if a tick is interrupted.
    setTimeout(() => process.exit(0), 10_000).unref();
  });
}

main().catch((error) => {
  core.log.fatal({ err: error.message }, "keeper failed to start");
  process.exit(1);
});
