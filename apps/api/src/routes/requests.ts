import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, count, desc, eq, ne, type SQL } from "drizzle-orm";
import { z } from "zod";
import { audit, conflict, emit, forbidden, invalidState, notFound, sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import {
  STATE_LABELS,
  commentSchema,
  decisionSchema,
  requestFieldsSchema,
  type CampaignState,
  type RequestDto,
  type RequestFields,
} from "@opencall/shared";
import {
  findWorkspace,
  networkOf,
  ok,
  optionalSession,
  parse,
  requireRole,
  requireSession,
  roleIn,
  uuidParam,
  afterCursor,
  cursorParam,
  type AppContext,
} from "../http";

export function normalizedRequestHash(question: string, eventCutoff: string): string {
  const text = question.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return sha256(`${text}|${new Date(eventCutoff).toISOString()}`);
}

type RequestRow = typeof schema.requests.$inferSelect;

export function requestRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;
  const writeLimit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  async function load(req: FastifyRequest, id: string) {
    const network = networkOf(req);
    const [row] = await db
      .select({ request: schema.requests, workspace: schema.workspaces })
      .from(schema.requests)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.requests.workspaceId))
      .where(and(eq(schema.requests.id, id), eq(schema.workspaces.network, network)));
    if (!row) throw notFound();
    if (row.request.hidden) {
      const session = await optionalSession(ctx, req);
      if (!(await roleIn(ctx, row.workspace.id, session?.walletId))) throw notFound();
    }
    return row;
  }

  async function dto(req: FastifyRequest, request: RequestRow, slug: string, full = false): Promise<RequestDto> {
    const session = await optionalSession(ctx, req);
    const [revision] = await db
      .select()
      .from(schema.requestRevisions)
      .where(and(eq(schema.requestRevisions.requestId, request.id), eq(schema.requestRevisions.rev, request.revision)));
    const wallet = async (id: string | null) =>
      id ? ((await db.select().from(schema.wallets).where(eq(schema.wallets.id, id)))[0]?.pubkey ?? null) : null;
    const [supports] = await db.select({ n: count() }).from(schema.requestSupports).where(eq(schema.requestSupports.requestId, request.id));
    const supported = session
      ? (await db.select().from(schema.requestSupports).where(and(eq(schema.requestSupports.requestId, request.id), eq(schema.requestSupports.walletId, session.walletId)))).length > 0
      : false;
    const following = session
      ? (await db.select().from(schema.follows).where(and(eq(schema.follows.targetType, "request"), eq(schema.follows.targetId, request.id), eq(schema.follows.walletId, session.walletId)))).length > 0
      : false;
    const duplicates = full
      ? await db
          .select({ id: schema.requests.id, status: schema.requests.status, question: schema.requestRevisions.question })
          .from(schema.requests)
          .innerJoin(
            schema.requestRevisions,
            and(eq(schema.requestRevisions.requestId, schema.requests.id), eq(schema.requestRevisions.rev, schema.requests.revision)),
          )
          .where(and(eq(schema.requests.workspaceId, request.workspaceId), eq(schema.requests.normalizedHash, request.normalizedHash), ne(schema.requests.id, request.id)))
      : [];
    const campaigns = full
      ? await db
          .select()
          .from(schema.campaigns)
          .where(and(eq(schema.campaigns.requestId, request.id), eq(schema.campaigns.publication, "published")))
      : [];
    const revisions = full
      ? await db.select().from(schema.requestRevisions).where(eq(schema.requestRevisions.requestId, request.id)).orderBy(asc(schema.requestRevisions.rev))
      : [];
    return {
      id: request.id,
      workspaceId: request.workspaceId,
      workspaceSlug: slug,
      author: (await wallet(request.authorId))!,
      status: request.status as RequestDto["status"],
      revision: request.revision,
      question: revision.question,
      context: revision.context,
      category: revision.category,
      sources: revision.sources,
      excerpt: revision.excerpt,
      proposedYes: revision.proposedYes,
      proposedNo: revision.proposedNo,
      eventCutoff: revision.eventCutoff.toISOString(),
      decisionReason: request.decisionReason,
      decidedBy: await wallet(request.decidedBy),
      decidedAt: request.decidedAt?.toISOString() ?? null,
      supportCount: supports.n,
      supported,
      following,
      createdAt: request.createdAt.toISOString(),
      duplicates,
      campaigns: campaigns.map((c) => ({ id: c.id, question: c.question, state: STATE_LABELS[c.lifecycle as CampaignState] ?? c.lifecycle })),
      revisions: revisions.map((r) => ({ rev: r.rev, question: r.question, createdAt: r.createdAt.toISOString() })),
    };
  }

  const revisionValues = (requestId: string, rev: number, body: RequestFields) => ({
    requestId,
    rev,
    question: body.question,
    context: body.context,
    category: body.category,
    sources: body.sources,
    excerpt: body.excerpt,
    proposedYes: body.proposedYes,
    proposedNo: body.proposedNo,
    eventCutoff: new Date(body.eventCutoff),
  });

  app.get("/workspaces/:id/requests", async (req) => {
    const network = networkOf(req);
    const workspace = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const query = parse(
      z.object({
        status: z.enum(["submitted", "in_review", "approved", "declined"]).optional(),
        cursor: cursorParam,
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      req.query,
    );
    const session = await optionalSession(ctx, req);
    const operator = !!(await roleIn(ctx, workspace.id, session?.walletId));
    const filters: (SQL | undefined)[] = [eq(schema.requests.workspaceId, workspace.id)];
    if (!operator) filters.push(eq(schema.requests.hidden, false));
    if (query.status) filters.push(eq(schema.requests.status, query.status));
    filters.push(afterCursor(schema.requests, schema.requests.createdAt, schema.requests.id, query.cursor));
    const rows = await db
      .select()
      .from(schema.requests)
      .where(and(...filters))
      .orderBy(desc(schema.requests.createdAt), desc(schema.requests.id))
      .limit(query.limit);
    return ok(req, await Promise.all(rows.map((r) => dto(req, r, workspace.slug))), {
      nextCursor: rows.length === query.limit ? rows[rows.length - 1].id : null,
    });
  });

  app.post("/workspaces/:id/requests", writeLimit, async (req) => {
    const network = networkOf(req);
    const workspace = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireSession(ctx, req);
    if (workspace.status !== "active") throw invalidState("This community is archived and not taking new requests.", "archived");
    const body = parse(requestFieldsSchema, req.body);
    if (Date.parse(body.eventCutoff) <= Date.now()) throw invalidState("The event cutoff must be in the future.", "past_cutoff");
    const hash = normalizedRequestHash(body.question, body.eventCutoff);
    const row = await db.transaction(async (tx) => {
      const [request] = await tx
        .insert(schema.requests)
        .values({ workspaceId: workspace.id, authorId: session.walletId, normalizedHash: hash, eventCutoff: new Date(body.eventCutoff) })
        .returning();
      await tx.insert(schema.requestRevisions).values(revisionValues(request.id, 1, body));
      await emit(tx, { key: `${network}:request.submitted:${request.id}`, network, type: "request.submitted", aggregateId: request.id });
      return request;
    });
    return ok(req, await dto(req, row, workspace.slug, true));
  });

  app.get("/requests/:id", async (req) => {
    const { request, workspace } = await load(req, uuidParam(req));
    return ok(req, await dto(req, request, workspace.slug, true));
  });

  app.patch("/requests/:id", writeLimit, async (req) => {
    const { request, workspace } = await load(req, uuidParam(req));
    const session = await requireSession(ctx, req);
    if (request.authorId !== session.walletId) throw forbidden();
    const body = parse(requestFieldsSchema.extend({ revision: z.number().int().positive() }), req.body);
    const { revision, ...fields } = body;
    const updated = await db.transaction(async (tx) => {
      // Edits never overwrite history; an approved request goes back for review.
      const [next] = await tx
        .update(schema.requests)
        .set({
          revision: revision + 1,
          status: request.status === "submitted" ? "submitted" : "in_review",
          normalizedHash: normalizedRequestHash(fields.question, fields.eventCutoff),
          eventCutoff: new Date(fields.eventCutoff),
          updatedAt: new Date(),
        })
        .where(and(eq(schema.requests.id, request.id), eq(schema.requests.revision, revision)))
        .returning();
      if (!next) throw conflict("This request changed. Reload and try again.", "version_conflict");
      await tx.insert(schema.requestRevisions).values(revisionValues(request.id, revision + 1, fields));
      return next;
    });
    return ok(req, await dto(req, updated, workspace.slug, true));
  });

  app.post("/requests/:id/decision", async (req) => {
    const network = networkOf(req);
    const { request, workspace } = await load(req, uuidParam(req));
    const session = await requireRole(ctx, req, workspace.id);
    const body = parse(decisionSchema, req.body);
    if (body.revision !== request.revision) throw conflict("This request was revised. Review the latest version.", "version_conflict");
    const status = body.decision === "approve" ? "approved" : body.decision === "decline" ? "declined" : "in_review";
    const updated = await db.transaction(async (tx) => {
      const [next] = await tx
        .update(schema.requests)
        .set({
          status,
          decisionReason: body.reason || null,
          decidedBy: status === "in_review" ? null : session.walletId,
          decidedAt: status === "in_review" ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(schema.requests.id, request.id), eq(schema.requests.revision, body.revision)))
        .returning();
      await audit(tx, { workspaceId: workspace.id, network, actor: session.wallet, action: `request.${body.decision}`, entityType: "request", entityId: request.id, reason: body.reason, details: { revision: body.revision }, requestId: req.id });
      if (status !== "in_review") {
        await emit(tx, { key: `${network}:request.decided:${request.id}:${body.revision}:${status}`, network, type: "request.decided", aggregateId: request.id });
      }
      return next;
    });
    return ok(req, await dto(req, updated, workspace.slug, true));
  });

  async function support(req: FastifyRequest, on: boolean) {
    const { request } = await load(req, uuidParam(req));
    const session = await requireSession(ctx, req);
    if (on) await db.insert(schema.requestSupports).values({ requestId: request.id, walletId: session.walletId }).onConflictDoNothing();
    else await db.delete(schema.requestSupports).where(and(eq(schema.requestSupports.requestId, request.id), eq(schema.requestSupports.walletId, session.walletId)));
    const [supports] = await db.select({ n: count() }).from(schema.requestSupports).where(eq(schema.requestSupports.requestId, request.id));
    return ok(req, { supported: on, supportCount: supports.n });
  }
  app.put("/requests/:id/support", (req) => support(req, true));
  app.delete("/requests/:id/support", (req) => support(req, false));

  app.get("/requests/:id/comments", async (req) => {
    const { request } = await load(req, uuidParam(req));
    const rows = await db
      .select({ comment: schema.comments, wallet: schema.wallets })
      .from(schema.comments)
      .innerJoin(schema.wallets, eq(schema.wallets.id, schema.comments.authorId))
      .where(eq(schema.comments.requestId, request.id))
      .orderBy(asc(schema.comments.createdAt))
      .limit(200);
    return ok(
      req,
      rows.map(({ comment, wallet }) => ({
        id: comment.id,
        author: wallet.pubkey,
        body: comment.moderationState === "visible" ? comment.body : null,
        removed: comment.moderationState !== "visible",
        revision: comment.revision,
        createdAt: comment.createdAt.toISOString(),
        updatedAt: comment.updatedAt.toISOString(),
      })),
    );
  });

  app.post("/requests/:id/comments", writeLimit, async (req) => {
    const { request, workspace } = await load(req, uuidParam(req));
    const session = await requireSession(ctx, req);
    if (workspace.status !== "active") throw invalidState("This community is archived.", "archived");
    const body = parse(commentSchema, req.body);
    // Stored as plain text and always rendered as text, never as HTML.
    const [comment] = await db.insert(schema.comments).values({ requestId: request.id, authorId: session.walletId, body: body.body }).returning();
    return ok(req, { id: comment.id });
  });

  async function loadComment(req: FastifyRequest) {
    const id = uuidParam(req);
    const [comment] = await db.select().from(schema.comments).where(eq(schema.comments.id, id));
    if (!comment) throw notFound();
    const { workspace } = await load(req, comment.requestId);
    return { comment, workspace };
  }

  app.patch("/comments/:id", writeLimit, async (req) => {
    const network = networkOf(req);
    const { comment, workspace } = await loadComment(req);
    const session = await requireSession(ctx, req);
    if (comment.authorId !== session.walletId || comment.moderationState !== "visible") throw forbidden();
    const body = parse(commentSchema, req.body);
    await db.update(schema.comments).set({ body: body.body, revision: comment.revision + 1, updatedAt: new Date() }).where(eq(schema.comments.id, comment.id));
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: "comment.edit", entityType: "comment", entityId: comment.id, details: { previousHash: sha256(comment.body), revision: comment.revision }, requestId: req.id });
    return ok(req, { id: comment.id });
  });

  app.delete("/comments/:id", async (req) => {
    const network = networkOf(req);
    const { comment, workspace } = await loadComment(req);
    const session = await requireSession(ctx, req);
    const own = comment.authorId === session.walletId;
    if (!own && !(await roleIn(ctx, workspace.id, session.walletId))) throw forbidden();
    await db.update(schema.comments).set({ moderationState: own ? "deleted" : "removed", updatedAt: new Date() }).where(eq(schema.comments.id, comment.id));
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: own ? "comment.delete" : "comment.moderate", entityType: "comment", entityId: comment.id, requestId: req.id });
    return ok(req, { removed: true });
  });

  app.post("/reports", writeLimit, async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const body = parse(
      z.object({ targetType: z.enum(["request", "comment", "campaign"]), targetId: z.uuid(), reason: z.string().trim().min(5).max(500) }).strict(),
      req.body,
    );
    let workspaceId: string;
    if (body.targetType === "request") workspaceId = (await load(req, body.targetId)).workspace.id;
    else if (body.targetType === "comment") {
      const [comment] = await db.select().from(schema.comments).where(eq(schema.comments.id, body.targetId));
      if (!comment) throw notFound();
      workspaceId = (await load(req, comment.requestId)).workspace.id;
    } else {
      const [campaign] = await db.select().from(schema.campaigns).where(and(eq(schema.campaigns.id, body.targetId), eq(schema.campaigns.network, network)));
      if (!campaign || campaign.publication === "draft") throw notFound();
      workspaceId = campaign.workspaceId;
    }
    await db.insert(schema.reports).values({ network, workspaceId, reporterId: session.walletId, ...body }).onConflictDoNothing();
    return ok(req, { received: true });
  });

  app.get("/workspaces/:id/reports", async (req) => {
    const workspace = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    await requireRole(ctx, req, workspace.id);
    const rows = await db.select().from(schema.reports).where(eq(schema.reports.workspaceId, workspace.id)).orderBy(desc(schema.reports.createdAt)).limit(100);
    return ok(req, rows.map((r) => ({ id: r.id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, createdAt: r.createdAt, resolvedAt: r.resolvedAt })));
  });

  app.post("/requests/:id/visibility", async (req) => {
    const network = networkOf(req);
    const { request, workspace } = await load(req, uuidParam(req));
    const session = await requireRole(ctx, req, workspace.id);
    const body = parse(z.object({ hidden: z.boolean(), reason: z.string().trim().min(3).max(500) }).strict(), req.body);
    await db.update(schema.requests).set({ hidden: body.hidden }).where(eq(schema.requests.id, request.id));
    await db.update(schema.reports).set({ resolvedAt: new Date() }).where(and(eq(schema.reports.targetType, "request"), eq(schema.reports.targetId, request.id)));
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: body.hidden ? "request.hide" : "request.restore", entityType: "request", entityId: request.id, reason: body.reason, requestId: req.id });
    return ok(req, { hidden: body.hidden });
  });
}

