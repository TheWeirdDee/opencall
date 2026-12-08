// Persistent launch keeper. Holds only its own low-balance payer key per network; it can never move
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
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import type { Keypair } from "@solana/web3.js";
import { schema } from "@opencall/db";
import type { Network } from "@opencall/shared";

const secret = z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined));
const env = parseEnv(
  baseEnvSchema.extend({
    DEVNET_KEEPER_KEYPAIR_SECRET: secret,
    MAINNET_KEEPER_KEYPAIR_SECRET: secret,
    KEEPER_INTERVAL_MS: z.coerce.number().int().min(2000).default(15_000),
  }),
);
const core = createCore(env, "keeper", 5);
const secrets: Record<Network, string | undefined> = {
  devnet: env.DEVNET_KEEPER_KEYPAIR_SECRET,
  mainnet: env.MAINNET_KEEPER_KEYPAIR_SECRET,
};
// A deployment must have a key for every network it serves. Locally the keeper stays off without
// one, and launches can still be submitted by anyone from the campaign page, because launch is
// permissionless.
const payers = new Map<Network, Keypair>();
for (const network of env.WORKER_NETWORKS) {
  const key = secrets[network];
  if (key) payers.set(network, keypairFromSecret(key));
  else if (env.NODE_ENV === "production") {
    throw new Error(`Invalid environment: ${network.toUpperCase()}_KEEPER_KEYPAIR_SECRET is required in production`);
  }
}
const owner = `${hostname()}:${process.pid}`;
let stopping = false;

async function tick(network: Network, payer: Keypair) {
  // Refresh only campaigns about to close; the indexer keeps the rest current.
  const soon = Math.floor(Date.now() / 1000) + 60;
  const closing = await core.db
    .select({ id: schema.campaigns.id })
    .from(schema.campaigns)
    .where(
      and(
        eq(schema.campaigns.network, network),
        eq(schema.campaigns.publication, "published"),
        isNull(schema.campaigns.launchedAt),
        lte(schema.campaigns.commitEndTs, soon),
        inArray(schema.campaigns.lifecycle, ["funding", "target_met", "eligible", "launch_blocked", "launch_pending", "unverified"]),
      ),
    )
    .limit(40);
  for (const { id } of closing) await syncCampaign(core, id);

  await scheduleLaunchJobs(core, network);
  for (let i = 0; i < 10 && !stopping; i++) {
    const job = await claimJob(core, network, "launch", owner);
    if (!job) break;
    const outcome = await runLaunchJob(core, job, payer);
    core.log.info({ network, campaignId: job.campaignId, jobId: job.id, outcome }, "launch job processed");
  }

  const balance = await core.protocol(network).call((c) => c.getBalance(payer.publicKey));
  if (balance < MIN_KEEPER_LAMPORTS) core.log.error({ network, balance }, "ALERT keeper SOL balance is too low");
  await heartbeat(core, network, "keeper", true, {
    payer: payer.publicKey.toBase58(),
    lamports: balance,
    lowBalance: balance < MIN_KEEPER_LAMPORTS,
    releaseSha: core.releaseSha,
  });
}

async function main() {
  if (!payers.size) {
    core.log.warn(
      "keeper disabled: no keeper key is set. Automatic launches are off; anyone can still launch an eligible campaign from its page.",
    );
    await core.close();
    return;
  }
  for (const [network, payer] of payers) {
    await core.protocol(network).verifyDeployment();
    core.log.info({ network, payer: payer.publicKey.toBase58(), owner }, "keeper started");
  }
  while (!stopping) {
    for (const [network, payer] of payers) {
      try {
        await tick(network, payer);
      } catch (error) {
        core.log.error({ network, err: (error as Error).message }, "keeper tick failed");
        await heartbeat(core, network, "keeper", false, {}, (error as Error).message.slice(0, 200)).catch(() => {});
      }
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
