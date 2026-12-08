// Workspace analytics and the public on-chain evidence ledger.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, count, countDistinct, desc, eq, gte, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { notFound, toCsv, workspaceAnalytics } from "@opencall/core";
import { schema } from "@opencall/db";
import { explorerTxUrl, type ChainEventDto, type Classification, type Network } from "@opencall/shared";
import { afterCursor, csv, cursorParam, findWorkspace, networkOf, ok, parse, requireRole, type AppContext } from "../http";

export function insightRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  async function analytics(req: FastifyRequest) {
    const workspace = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    await requireRole(ctx, req, workspace.id);
    const query = parse(
      z.object({
        from: z.iso.datetime().optional(),
        to: z.iso.datetime().optional(),
        attribution: z.enum(["all", "app", "external"]).default("all"),
      }),
      req.query,
    );
    return {
      workspace,
      data: await workspaceAnalytics(ctx.core, workspace.id, {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        attribution: query.attribution,
      }),
    };
  }

  app.get("/workspaces/:id/analytics", async (req) => ok(req, (await analytics(req)).data));

  app.get("/workspaces/:id/analytics.csv", async (req, reply) => {
    const { workspace, data } = await analytics(req);
    return csv(
      reply,
      `opencall-${workspace.network}-${workspace.slug}-campaigns.csv`,
      toCsv(
        ["network", "campaign_id", "question", "state", "committed_raw", "trades", "volume_raw", "distinct_wallets", "from", "to", "gaps"],
        data.campaigns.map((c) => [
          workspace.network,
          c.id,
          c.question,
          c.state,
          c.committedRaw,
          c.trades,
          c.volumeRaw,
          c.wallets,
          data.cohort.from,
          data.cohort.to,
          data.coverage.gaps,
        ]),
      ),
    );
  });

  const filterSchema = z.object({
    campaignId: z.uuid().optional(),
    type: z.string().max(32).optional(),
    // Campaign id, vault, market or transaction signature.
    q: z.string().trim().max(100).optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    cursor: cursorParam,
    limit: z.coerce.number().int().min(1).max(200).default(50),
  });

  async function events(network: Network, query: z.infer<typeof filterSchema>) {
    // Public evidence covers linked public campaigns only.
    const filters: (SQL | undefined)[] = [
      eq(schema.chainEvents.network, network),
      inArray(schema.campaigns.publication, ["published", "quarantined"]),
    ];
    if (query.campaignId) filters.push(eq(schema.chainEvents.campaignId, query.campaignId));
    if (query.type) filters.push(eq(schema.chainEvents.eventType, query.type));
    if (query.from) filters.push(gte(schema.chainEvents.blockTime, new Date(query.from)));
    if (query.to) filters.push(lte(schema.chainEvents.blockTime, new Date(query.to)));
    filters.push(afterCursor(schema.chainEvents, schema.chainEvents.slot, schema.chainEvents.id, query.cursor));
    if (query.q) {
      filters.push(
        or(
          eq(schema.chainEvents.signature, query.q),
          eq(schema.campaigns.vaultPda, query.q),
          eq(schema.campaigns.marketPda, query.q),
          z.uuid().safeParse(query.q).success ? eq(schema.campaigns.id, query.q) : undefined,
        ),
      );
    }
    const rows = await db
      .select({
        event: schema.chainEvents,
        question: schema.campaigns.question,
        classification: schema.workspaces.classification,
        status: schema.chainTransactions.status,
      })
      .from(schema.chainEvents)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.chainEvents.campaignId))
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.campaigns.workspaceId))
      .innerJoin(
        schema.chainTransactions,
        and(
          eq(schema.chainTransactions.network, schema.chainEvents.network),
          eq(schema.chainTransactions.signature, schema.chainEvents.signature),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(schema.chainEvents.slot), desc(schema.chainEvents.id))
      .limit(query.limit);
    const items = rows.map(
      ({ event, question, classification, status }): ChainEventDto => ({
        signature: event.signature,
        slot: event.slot,
        blockTime: event.blockTime?.toISOString() ?? null,
        type: event.eventType,
        actor: event.actor,
        campaignId: event.campaignId,
        question,
        inputRaw: event.inputRaw,
        outputRaw: event.outputRaw,
        feeDaoRaw: event.feeDaoRaw,
        feeCreatorRaw: event.feeCreatorRaw,
        finality: event.finality,
        status: status as "success" | "failed",
        qa: classification !== "unclassified",
        classification: classification as Classification,
        attributed: event.attributed,
      }),
    );
    return { items, nextCursor: rows.length === query.limit ? rows[rows.length - 1].event.id : null };
  }

  /** Public aggregate counts for the landing page. Every number is a database count of verified records. */
  app.get("/stats", async (req) => {
    const network = networkOf(req);
    const publicCampaign = and(
      eq(schema.campaigns.network, network),
      inArray(schema.campaigns.publication, ["published", "quarantined"]),
      eq(schema.campaigns.hidden, false),
    );
    const [communities] = await db
      .select({ n: count() })
      .from(schema.workspaces)
      .where(and(eq(schema.workspaces.network, network), eq(schema.workspaces.status, "active")));
    const [campaigns] = await db
      .select({ n: count(), launched: count(schema.campaigns.launchedAt) })
      .from(schema.campaigns)
      .where(publicCampaign);
    const [activity] = await db
      .select({
        transactions: countDistinct(schema.chainEvents.signature),
        wallets: countDistinct(schema.chainEvents.actor),
        qaTransactions: sql<number>`count(distinct ${schema.chainEvents.signature}) filter (where ${schema.workspaces.classification} = 'qa')`.mapWith(Number),
        staffTransactions: sql<number>`count(distinct ${schema.chainEvents.signature}) filter (where ${schema.workspaces.classification} = 'staff')`.mapWith(Number),
        communityTransactions: sql<number>`count(distinct ${schema.chainEvents.signature}) filter (where ${schema.workspaces.classification} = 'unclassified')`.mapWith(Number),
        communityWallets: sql<number>`count(distinct ${schema.chainEvents.actor}) filter (where ${schema.workspaces.classification} = 'unclassified')`.mapWith(Number),
      })
      .from(schema.chainEvents)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.chainEvents.campaignId))
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.campaigns.workspaceId))
      .where(and(publicCampaign, ne(schema.chainEvents.finality, "dropped")));
    return ok(req, {
      network,
      communities: communities.n,
      publicCampaigns: campaigns.n,
      launchedMarkets: campaigns.launched,
      confirmedTransactions: activity.transactions,
      qaTransactions: activity.qaTransactions,
      staffTransactions: activity.staffTransactions,
      communityTransactions: activity.communityTransactions,
      communityWallets: activity.communityWallets,
      wallets: activity.wallets,
    });
  });

  app.get("/evidence", async (req) => {
    const query = parse(filterSchema, req.query);
    const { items, nextCursor } = await events(networkOf(req), query);
    return ok(req, items, { nextCursor });
  });

  app.get("/evidence.csv", async (req, reply) => {
    const network = networkOf(req);
    const query = parse(filterSchema, req.query);
    const { items: rows } = await events(network, { ...query, limit: 200 });
    return csv(
      reply,
      `opencall-${network}-evidence.csv`,
      toCsv(
        ["network", "signature", "slot", "block_time", "type", "actor", "campaign_id", "input_raw", "output_raw", "fee_dao_raw", "fee_creator_raw", "finality", "status", "classification", "app_attributed"],
        rows.map((r) => [network, r.signature, r.slot, r.blockTime, r.type, r.actor, r.campaignId, r.inputRaw, r.outputRaw, r.feeDaoRaw, r.feeCreatorRaw, r.finality, r.status, r.classification, r.attributed]),
      ),
    );
  });

  app.get("/evidence/:signature", async (req) => {
    const network = networkOf(req);
    const signature = (req.params as { signature: string }).signature;
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) throw notFound();
    const { items: rows } = await events(network, { q: signature, limit: 20 });
    if (!rows.length) throw notFound();
    const [tx] = await db
      .select()
      .from(schema.chainTransactions)
      .where(and(eq(schema.chainTransactions.network, network), eq(schema.chainTransactions.signature, signature)));
    return ok(req, {
      signature,
      slot: tx.slot,
      blockTime: tx.blockTime?.toISOString() ?? null,
      status: tx.status,
      finality: tx.finality,
      feeLamports: tx.feeLamports,
      events: rows,
      explorerUrl: explorerTxUrl(network, signature),
    });
  });
}
