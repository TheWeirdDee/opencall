// Resolution evidence and the authority's signed intent. Nothing here resolves a market:
// only the authority's own on-chain transaction does.
import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  AppError,
  audit,
  forbidden,
  invalidState,
  notFound,
  readCampaignState,
  sha256,
} from "@opencall/core";
import { schema } from "@opencall/db";
import {
  evidenceSchema,
  resolutionIntentSchema,
  resolutionMessage,
  verifySignature,
} from "@opencall/shared";
import { ok, parse, requireRole, requireSession, uuidParam, type AppContext } from "../http";
import { loadCampaign } from "./campaigns";

export function resolutionRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  app.get("/campaigns/:id/evidence", async (req) => {
    const { campaign, session, role, privileged } = await loadCampaign(ctx, req, uuidParam(req));
    const rows = await db
      .select({ evidence: schema.resolutionEvidence, wallet: schema.wallets })
      .from(schema.resolutionEvidence)
      .innerJoin(schema.wallets, eq(schema.wallets.id, schema.resolutionEvidence.authorId))
      .where(eq(schema.resolutionEvidence.campaignId, campaign.id))
      .orderBy(desc(schema.resolutionEvidence.createdAt))
      .limit(100);
    const intents = await db
      .select()
      .from(schema.resolutionIntents)
      .where(eq(schema.resolutionIntents.campaignId, campaign.id))
      .orderBy(desc(schema.resolutionIntents.createdAt));
    return ok(req, {
      evidence: rows
        .filter(({ evidence }) => evidence.moderationState === "approved" || privileged || evidence.authorId === session?.walletId)
        .map(({ evidence, wallet }) => ({
          id: evidence.id,
          author: wallet.pubkey,
          sourceUrl: evidence.sourceUrl,
          observedAt: evidence.observedAt.toISOString(),
          summary: evidence.body,
          contentHash: evidence.contentHash,
          proposedSide: evidence.proposedSide,
          status: evidence.moderationState,
          parentId: evidence.parentId,
          createdAt: evidence.createdAt.toISOString(),
        })),
      // Only intents that reached the chain are public.
      resolutions: intents
        .filter((i) => i.resultingSignature || session?.wallet === i.authority || role !== null)
        .map((i) => ({
          id: i.id,
          authority: i.authority,
          side: i.side,
          rationale: i.rationale,
          evidenceIds: i.evidenceIds,
          signedMessage: i.signedMessage,
          signature: i.signature,
          resultingSignature: i.resultingSignature,
          createdAt: i.createdAt.toISOString(),
        })),
    });
  });

  app.post("/campaigns/:id/evidence", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { campaign } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireSession(ctx, req);
    if (!["published", "quarantined"].includes(campaign.publication)) throw invalidState("This campaign is not public.", "not_published");
    const body = parse(evidenceSchema, req.body);
    if (Date.parse(body.observedAt) > Date.now() + 60_000) throw invalidState("The observation time cannot be in the future.", "future_observation");
    if (body.parentId) {
      const [parent] = await db.select().from(schema.resolutionEvidence).where(eq(schema.resolutionEvidence.id, body.parentId));
      if (!parent || parent.campaignId !== campaign.id || parent.authorId !== session.walletId) throw forbidden();
    }
    const [row] = await db
      .insert(schema.resolutionEvidence)
      .values({
        campaignId: campaign.id,
        authorId: session.walletId,
        sourceUrl: body.sourceUrl,
        observedAt: new Date(body.observedAt),
        body: body.summary,
        contentHash: sha256(JSON.stringify([body.sourceUrl, body.observedAt, body.summary, body.proposedSide])),
        proposedSide: body.proposedSide,
        parentId: body.parentId,
      })
      .returning();
    return ok(req, { id: row.id, status: row.moderationState });
  });

  app.patch("/evidence/:id/review", async (req) => {
    const id = uuidParam(req);
    const [evidence] = await db.select().from(schema.resolutionEvidence).where(eq(schema.resolutionEvidence.id, id));
    if (!evidence) throw notFound();
    const { workspace, campaign, network } = await loadCampaign(ctx, req, evidence.campaignId);
    const session = await requireRole(ctx, req, workspace.id);
    const body = parse(z.object({ status: z.enum(["approved", "rejected"]), reason: z.string().trim().max(500).default("") }).strict(), req.body);
    await db
      .update(schema.resolutionEvidence)
      .set({ moderationState: body.status, reviewedBy: session.walletId, reviewedAt: new Date() })
      .where(eq(schema.resolutionEvidence.id, evidence.id));
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: `evidence.${body.status}`, entityType: "evidence", entityId: evidence.id, reason: body.reason, details: { campaignId: campaign.id }, requestId: req.id });
    return ok(req, { status: body.status });
  });

  /** The message the authority signs, plus any evidence that argues the other way. */
  app.post("/campaigns/:id/resolution-preview", async (req) => {
    const { campaign, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireSession(ctx, req);
    const body = parse(
      z.object({ side: z.enum(["yes", "no"]), rationale: z.string().trim().min(10).max(3000), evidenceIds: z.array(z.uuid()).max(20) }).strict(),
      req.body,
    );
    return ok(req, await intentContext(campaign, network, session.wallet, body));
  });

  async function intentContext(
    campaign: typeof schema.campaigns.$inferSelect,
    network: ReturnType<typeof import("../http").networkOf>,
    wallet: string,
    body: { side: "yes" | "no"; rationale: string; evidenceIds: string[] },
  ) {
    const state = await readCampaignState(ctx.core, campaign, 0);
    const market = state.chain?.market;
    if (!market || state.freshness !== "fresh") throw invalidState("The market state could not be verified.", "unverified");
    if (market.authority !== wallet) {
      throw new AppError(403, "not_authority", "Only the on-chain market authority can resolve this market.");
    }
    if (market.resolved) throw invalidState("This market is already resolved.", "already_resolved");
    if (state.chain!.chainNow < market.endTs) throw invalidState("Resolution opens after trading ends.", "too_early");

    const evidence = body.evidenceIds.length
      ? await db
          .select()
          .from(schema.resolutionEvidence)
          .where(and(inArray(schema.resolutionEvidence.id, body.evidenceIds), eq(schema.resolutionEvidence.campaignId, campaign.id)))
      : [];
    if (evidence.length !== new Set(body.evidenceIds).size) throw invalidState("Some evidence does not belong to this campaign.", "bad_evidence");
    const approved = await db
      .select()
      .from(schema.resolutionEvidence)
      .where(and(eq(schema.resolutionEvidence.campaignId, campaign.id), eq(schema.resolutionEvidence.moderationState, "approved")));
    const conflicts = approved.filter((e) => e.proposedSide !== body.side).map((e) => ({ id: e.id, sourceUrl: e.sourceUrl, proposedSide: e.proposedSide }));
    const [brief] = await db
      .select()
      .from(schema.briefs)
      .where(eq(schema.briefs.campaignId, campaign.id))
      .orderBy(desc(schema.briefs.version))
      .limit(1);
    if (!brief) throw invalidState("This campaign has no signed brief.", "brief_not_signed");
    return {
      conflicts,
      briefHash: brief.hash,
      message: resolutionMessage({
        network,
        origin: ctx.config.origin,
        campaignId: campaign.id,
        market: market.address,
        side: body.side,
        briefHash: brief.hash,
        rationaleHash: sha256(body.rationale),
        evidenceIds: body.evidenceIds,
      }),
    };
  }

  app.post("/campaigns/:id/resolution-intent", async (req) => {
    const { campaign, workspace, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireSession(ctx, req);
    const body = parse(resolutionIntentSchema, req.body);
    const context = await intentContext(campaign, network, session.wallet, body);
    if (context.conflicts.length && !body.acknowledgedConflict) {
      throw invalidState("Reviewed evidence argues for the other outcome. Acknowledge it before signing.", "conflict_unacknowledged");
    }
    if (!verifySignature(context.message, body.signature, session.wallet)) {
      throw new AppError(401, "invalid_signature", "That signature does not match the resolution message.");
    }
    const [intent] = await db
      .insert(schema.resolutionIntents)
      .values({
        campaignId: campaign.id,
        authority: session.wallet,
        evidenceIds: body.evidenceIds,
        side: body.side,
        rationale: body.rationale,
        briefHash: context.briefHash,
        signedMessage: context.message,
        signature: body.signature,
      })
      .returning();
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: "resolution.intent", entityType: "campaign", entityId: campaign.id, details: { side: body.side, conflicts: context.conflicts.length }, requestId: req.id });
    return ok(req, { id: intent.id });
  });
}
