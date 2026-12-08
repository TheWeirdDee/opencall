// Public configuration and status, plus the platform operator's diagnostics.
// Operator tools can requeue and reconcile; they cannot change any on-chain outcome.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  audit,
  forbidden,
  ingestCampaign,
  invalidState,
  isWritePaused,
  notFound,
  syncCampaign,
} from "@opencall/core";
import { schema } from "@opencall/db";
import { NETWORK_NAMES, type ConfigDto, type Network } from "@opencall/shared";
import { starterKitConfig } from "./faucet";
import {
  isPlatformOperator,
  networkOf,
  ok,
  parse,
  requireSession,
  uuidParam,
  type AppContext,
} from "../http";

/** A worker is considered healthy if it reported success this recently. */
const HEARTBEAT_SECS = 90;
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export async function serviceStatus(ctx: AppContext, network: Network) {
  const rows = await ctx.core.db.select().from(schema.serviceHealth).where(eq(schema.serviceHealth.network, network));
  return ["keeper", "indexer"].map((service) => {
    const row = rows.find((r) => r.service === service);
    const age = row?.lastOk ? (Date.now() - row.lastOk.getTime()) / 1000 : null;
    return {
      service,
      healthy: age !== null && age <= HEARTBEAT_SECS,
      lastOk: row?.lastOk?.toISOString() ?? null,
      detail: row?.detail ?? null,
    };
  });
}

export function systemRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  app.get("/config", async (req) => {
    const network = networkOf(req);
    const paused = await isWritePaused(ctx.core, network);
    const protocol = ctx.core.protocol(network);
    const data: ConfigDto = {
      ...protocol.config,
      writesEnabled: !paused,
      writesPausedReason: paused,
      appOrigin: ctx.config.origin,
      faucetUrl: network === "devnet" ? FAUCET_URL : null,
      starterKit: network === "devnet" ? starterKitConfig(ctx) : null,
      releaseSha: ctx.core.releaseSha,
    };
    return ok(req, data);
  });

  app.get("/status", async (req) => {
    const network = networkOf(req);
    const protocol = ctx.core.protocol(network);
    const rpc = await protocol
      .readClock()
      .then((clock) => ({ healthy: true, slot: clock.slot }))
      .catch(() => ({ healthy: false, slot: null }));
    const database = await db
      .execute(sql`select 1`)
      .then(() => true)
      .catch(() => false);
    const services = database ? await serviceStatus(ctx, network) : [];
    return ok(req, {
      network,
      release: ctx.core.releaseSha,
      database,
      rpc,
      writesPaused: database ? await isWritePaused(ctx.core, network) : "Status unavailable.",
      // Public view: no balances, errors or addresses.
      services: services.map(({ service, healthy, lastOk, detail }) => ({ service, healthy, lastOk, release: typeof detail?.releaseSha === "string" ? detail.releaseSha : null })),
    });
  });

  async function operator(req: FastifyRequest) {
    const session = await requireSession(ctx, req);
    if (!isPlatformOperator(ctx, session.wallet)) throw forbidden();
    return session;
  }

  app.get("/ops/overview", async (req) => {
    const network = networkOf(req);
    await operator(req);
    const jobs = await db.select().from(schema.jobs).where(eq(schema.jobs.network, network)).orderBy(desc(schema.jobs.updatedAt)).limit(50);
    const open = await db
      .select({ id: schema.txOperations.id, action: schema.txOperations.action, status: schema.txOperations.status, updatedAt: schema.txOperations.updatedAt })
      .from(schema.txOperations)
      .where(inArray(schema.txOperations.status, ["signed", "broadcast", "broadcast_unknown", "mismatch"]))
      .limit(50);
    const dead = await db.select().from(schema.webhookDeliveries).where(eq(schema.webhookDeliveries.state, "dead")).limit(50);
    const campaigns = await db
      .select()
      .from(schema.campaigns)
      .where(eq(schema.campaigns.network, network))
      .orderBy(desc(schema.campaigns.updatedAt))
      .limit(50);
    const gaps = await db.select().from(schema.indexCursors).where(eq(schema.indexCursors.network, network));
    const [policy] = await db.select().from(schema.writePolicies).where(eq(schema.writePolicies.network, network));
    const reports = await db.select().from(schema.reports).where(eq(schema.reports.network, network)).orderBy(desc(schema.reports.createdAt)).limit(50);
    return ok(req, {
      services: await serviceStatus(ctx, network),
      jobs: jobs.map((j) => ({ id: j.id, type: j.type, campaignId: j.campaignId, state: j.state, attempts: j.attemptCount, lastError: j.lastError, runAfter: j.runAfter })),
      openOperations: open,
      deadDeliveries: dead.map((d) => ({ id: d.id, eventKey: d.eventKey, attempts: d.attempts, lastError: d.lastError })),
      campaigns: campaigns.map((c) => ({ id: c.id, question: c.question, publication: c.publication, lifecycle: c.lifecycle, quarantineReason: c.quarantineReason, lastVerifiedAt: c.lastVerifiedAt })),
      indexGaps: gaps.filter((g) => g.gapStatus !== "none").length,
      writePolicy: { paused: policy?.paused ?? false, reason: policy?.reason ?? null, updatedAt: policy?.updatedAt ?? null },
      reports: reports.map((r) => ({ id: r.id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, createdAt: r.createdAt })),
    });
  });

  const reasonSchema = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

  app.post("/ops/jobs/:id/retry", async (req) => {
    const network = networkOf(req);
    const session = await operator(req);
    const { reason } = parse(reasonSchema, req.body);
    const id = uuidParam(req);
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
    if (!job || job.network !== network) throw notFound();
    if (job.state === "done") throw invalidState("This job already completed.", "done");
    // Requeue only. The worker settles earlier attempts and re-checks eligibility first.
    await db
      .update(schema.jobs)
      .set({ state: "pending", runAfter: new Date(), leaseOwner: null, leaseUntil: null, updatedAt: new Date() })
      .where(eq(schema.jobs.id, job.id));
    await audit(db, { network, actor: session.wallet, action: "ops.job.retry", entityType: "job", entityId: job.id, reason, requestId: req.id });
    return ok(req, { requeued: true });
  });

  app.post("/ops/campaigns/:id/reconcile", async (req) => {
    const network = networkOf(req);
    const session = await operator(req);
    const { reason } = parse(reasonSchema, req.body);
    const id = uuidParam(req);
    const [campaign] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, id));
    if (!campaign || campaign.network !== network) throw notFound();
    const synced = await syncCampaign(ctx.core, campaign.id);
    const indexed = await ingestCampaign(ctx.core, synced.campaign);
    await audit(db, { network, actor: session.wallet, action: "ops.campaign.reconcile", entityType: "campaign", entityId: campaign.id, reason, details: { indexed }, requestId: req.id });
    return ok(req, { lifecycle: synced.campaign.lifecycle, publication: synced.campaign.publication, indexed });
  });

  app.post("/ops/write-policy", async (req) => {
    const network = networkOf(req);
    const session = await operator(req);
    const body = parse(z.object({ paused: z.boolean(), reason: z.string().trim().min(5).max(500) }).strict(), req.body);
    const values = { network, paused: body.paused, reason: body.reason, updatedBy: session.wallet, updatedAt: new Date() };
    await db.insert(schema.writePolicies).values(values).onConflictDoUpdate({ target: schema.writePolicies.network, set: values });
    await audit(db, { network, actor: session.wallet, action: "ops.write-policy", entityType: "network", entityId: network, reason: body.reason, details: { paused: body.paused }, requestId: req.id });
    return ok(req, { paused: body.paused });
  });

  // Label who produced a workspace's activity, so QA runs and team-run campaigns are never
  // reported as community use. Platform operators only, with a reason, audited.
  app.post("/ops/workspaces/:id/classification", async (req) => {
    const network = networkOf(req);
    const session = await operator(req);
    const body = parse(z.object({ classification: z.enum(["qa", "staff", "unclassified"]), reason: z.string().trim().min(5).max(500) }).strict(), req.body);
    const id = uuidParam(req);
    const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, id));
    if (!workspace || workspace.network !== network) throw notFound();
    await db.update(schema.workspaces).set({ classification: body.classification, updatedAt: new Date() }).where(eq(schema.workspaces.id, id));
    await audit(db, { workspaceId: id, network, actor: session.wallet, action: "ops.workspace.classify", entityType: "workspace", entityId: id, reason: body.reason, details: { from: workspace.classification, to: body.classification }, requestId: req.id });
    return ok(req, { classification: body.classification });
  });
}

/** Process-level probes, outside the network prefix. */
export function healthRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/healthz", async () => ({ status: "ok", release: ctx.core.releaseSha }));
  app.get("/readyz", async (_req, reply) => {
    const database = await ctx.core.db
      .execute(sql`select count(*) from drizzle.__drizzle_migrations`)
      .then(() => true)
      .catch(() => false);
    const workers: Record<string, boolean> = {};
    if (database) {
      for (const network of NETWORK_NAMES.filter((n) => n === "devnet")) {
        for (const service of await serviceStatus(ctx, network)) workers[service.service] = service.healthy;
      }
    }
    // Readiness is about this API; worker health is reported alongside it.
    return reply.code(database ? 200 : 503).send({ status: database ? "ready" : "not_ready", database, workers });
  });
}
