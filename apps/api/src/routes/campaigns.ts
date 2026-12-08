// Campaign drafts, signed briefs, publication and public campaign reads.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, asc, desc, eq, gte, ilike, inArray, ne, or, type SQL } from "drizzle-orm";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import {
  AppError,
  audit,
  conflict,
  forbidden,
  invalidState,
  notFound,
  publishCampaign,
  readCampaignState,
  decisionFor,
  syncCampaign,
  unavailable,
  type CampaignRow,
} from "@opencall/core";
import { schema } from "@opencall/db";
import {
  BRIEF_SCHEMA_VERSION,
  LIMITS,
  MIN_TRADING_WINDOW_SECS,
  RISK_VERSION,
  TIMING_TOLERANCE_SECS,
  briefCanonical,
  briefHash,
  briefSchema,
  briefSigningMessage,
  campaignDraftSchema,
  utf8Length,
  verifySignature,
  type Brief,
  type CampaignDraft,
  type Network,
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
import { campaignDto, marketDto, summaryDto, vaultDto } from "../views";

const SIGN_WINDOW_SECS = 600;
const PUBLIC_STATES = ["published", "quarantined"];

/** Load a campaign for this network. Unpublished campaigns exist only for their operators. */
export async function loadCampaign(ctx: AppContext, req: FastifyRequest, id: string) {
  const network = networkOf(req);
  const [row] = await ctx.core.db
    .select({ campaign: schema.campaigns, workspace: schema.workspaces })
    .from(schema.campaigns)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.campaigns.workspaceId))
    .where(and(eq(schema.campaigns.id, id), eq(schema.campaigns.network, network)));
  if (!row) throw notFound();
  const session = await optionalSession(ctx, req);
  const role = await roleIn(ctx, row.workspace.id, session?.walletId);
  const privileged = role !== null || session?.wallet === row.campaign.authority;
  if (!PUBLIC_STATES.includes(row.campaign.publication) && !privileged) throw notFound();
  return { ...row, session, role, privileged, network };
}

/** Checks that block a brief from being signed, in the order the wizard presents them. */
export function draftProblems(draft: CampaignDraft, nowSecs: number): { field: string; message: string }[] {
  const problems: { field: string; message: string }[] = [];
  const need = (ok: boolean, field: string, message: string) => {
    if (!ok) problems.push({ field, message });
  };
  need(draft.question.length >= 10, "question", "Write the full binary question.");
  need(utf8Length(draft.onChainName) <= LIMITS.nameMaxBytes, "onChainName", "The on-chain name must be 64 bytes or fewer.");
  need(draft.yesCondition.length >= 10, "yesCondition", "Describe exactly what makes the answer YES.");
  need(draft.noCondition.length >= 10, "noCondition", "Describe exactly what makes the answer NO.");
  need(draft.sources.length >= 1, "sources", "Add at least one https source.");
  need(draft.sourcePolicy.length >= 10, "sourcePolicy", "Say which source takes priority and what happens if it is unavailable.");
  need(draft.postponementRule.length >= 10, "postponementRule", "Say how a postponed or cancelled event resolves.");
  need(Date.parse(draft.eventCutoff) / 1000 > nowSecs, "eventCutoff", "The event cutoff must be in the future.");
  need(
    draft.commitDurationSecs >= LIMITS.minCommitSecs && draft.commitDurationSecs <= LIMITS.maxCommitSecs,
    "commitDurationSecs",
    "Commitments must stay open between 1 minute and 7 days.",
  );
  need(
    draft.marketDurationSecs >= MIN_TRADING_WINDOW_SECS && draft.marketDurationSecs <= LIMITS.maxMarketSecs,
    "marketDurationSecs",
    "Trading must run between 10 minutes and 30 days after commitments close.",
  );
  need(BigInt(draft.minTotalRaw) >= LIMITS.minCommitRaw, "minTotalRaw", "The funding target must be at least 1 unit of collateral.");
  return problems;
}

async function ownerPubkey(ctx: AppContext, walletId: string): Promise<string> {
  const [wallet] = await ctx.core.db.select().from(schema.wallets).where(eq(schema.wallets.id, walletId));
  return wallet.pubkey;
}

async function approvedRevision(ctx: AppContext, requestId: string) {
  const [request] = await ctx.core.db.select().from(schema.requests).where(eq(schema.requests.id, requestId));
  if (!request || request.status !== "approved") {
    throw invalidState("The linked request must be approved before a brief can be signed.", "request_not_approved");
  }
  return request.revision;
}

export function campaignRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  async function list(req: FastifyRequest, workspaceId?: string) {
    const network = networkOf(req);
    const query = parse(
      z.object({
        q: z.string().max(80).optional(),
        state: z.string().max(200).optional(),
        cursor: cursorParam,
        limit: z.coerce.number().int().min(1).max(100).default(20),
        qa: z.enum(["include"]).optional(),
      }),
      req.query,
    );
    const session = await optionalSession(ctx, req);
    const operator = workspaceId ? !!(await roleIn(ctx, workspaceId, session?.walletId)) : false;
    const filters: (SQL | undefined)[] = [eq(schema.campaigns.network, network)];
    if (workspaceId) filters.push(eq(schema.campaigns.workspaceId, workspaceId));
    // Automated QA runs stay reachable by link and in their own community, but not in public discovery.
    else if (query.qa !== "include") filters.push(ne(schema.workspaces.classification, "qa"));
    if (!operator) {
      filters.push(inArray(schema.campaigns.publication, PUBLIC_STATES), eq(schema.campaigns.hidden, false));
    }
    if (query.state) filters.push(inArray(schema.campaigns.lifecycle, query.state.split(",")));
    if (query.q) filters.push(ilike(schema.campaigns.question, `%${query.q.replace(/[%_\\]/g, "\\$&")}%`));
    filters.push(afterCursor(schema.campaigns, schema.campaigns.createdAt, schema.campaigns.id, query.cursor));
    const rows = await db
      .select({ campaign: schema.campaigns, workspace: schema.workspaces })
      .from(schema.campaigns)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.campaigns.workspaceId))
      .where(and(...filters))
      .orderBy(desc(schema.campaigns.createdAt), desc(schema.campaigns.id))
      .limit(query.limit);
    const data = await Promise.all(rows.map((r) => summaryDto(ctx, r.campaign, r.workspace)));
    return ok(req, data, {
      nextCursor: rows.length === query.limit ? rows[rows.length - 1].campaign.id : null,
    });
  }

  app.get("/campaigns", (req) => list(req));
  app.get("/workspaces/:id/campaigns", async (req) => {
    const workspace = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    return list(req, workspace.id);
  });

  app.post("/workspaces/:id/campaigns", async (req) => {
    const network = networkOf(req);
    const workspace = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, workspace.id);
    if (workspace.status !== "active") throw invalidState("This community is archived.", "archived");
    const body = parse(
      z.object({ requestId: z.uuid(), duplicateReason: z.string().trim().min(5).max(500).optional(), predecessorId: z.uuid().optional() }).strict(),
      req.body,
    );
    const [request] = await db
      .select()
      .from(schema.requests)
      .where(and(eq(schema.requests.id, body.requestId), eq(schema.requests.workspaceId, workspace.id)));
    if (!request) throw notFound();
    if (request.status !== "approved") throw invalidState("Approve the request before commissioning it.", "request_not_approved");

    const siblings = await db.select().from(schema.campaigns).where(eq(schema.campaigns.requestId, request.id));
    const active = siblings.filter((c) => !["resolved", "refund_available"].includes(c.lifecycle));
    if (active.length && !body.duplicateReason) {
      throw new AppError(409, "active_duplicate", "This request already has an active campaign. Record why you need another.", {
        campaignId: active[0].id,
      });
    }
    if (body.predecessorId && !siblings.some((c) => c.id === body.predecessorId)) throw notFound();

    const [revision] = await db
      .select()
      .from(schema.requestRevisions)
      .where(and(eq(schema.requestRevisions.requestId, request.id), eq(schema.requestRevisions.rev, request.revision)));
    let name = revision.question;
    while (utf8Length(name) > LIMITS.nameMaxBytes) name = [...name].slice(0, -1).join("");
    const untilCutoff = Math.floor((revision.eventCutoff.getTime() - Date.now()) / 1000);
    const commitDurationSecs = Math.min(86_400, Math.max(LIMITS.minCommitSecs, Math.floor(untilCutoff / 4)));
    const draft: CampaignDraft = {
      requestId: request.id,
      question: revision.question,
      onChainName: name.trim(),
      yesCondition: revision.proposedYes,
      noCondition: revision.proposedNo,
      eventCutoff: revision.eventCutoff.toISOString(),
      displayTimeZone: "UTC",
      sources: revision.sources,
      sourcePolicy: "",
      postponementRule: "",
      authority: session.wallet,
      minTotalRaw: "100000000",
      commitDurationSecs,
      marketDurationSecs: Math.min(LIMITS.maxMarketSecs, Math.max(MIN_TRADING_WINDOW_SECS, untilCutoff - commitDurationSecs)),
      duplicateReason: body.duplicateReason,
      predecessorId: body.predecessorId,
    };
    const protocol = ctx.core.protocol(network);
    const [campaign] = await db
      .insert(schema.campaigns)
      .values({
        workspaceId: workspace.id,
        requestId: request.id,
        predecessorId: body.predecessorId,
        network,
        program: protocol.config.programId,
        collateralMint: protocol.config.collateralMint,
        draft,
        question: draft.question,
        authority: draft.authority,
        minTotalRaw: draft.minTotalRaw,
        createdBy: session.walletId,
      })
      .returning();
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: "campaign.draft", entityType: "campaign", entityId: campaign.id, reason: body.duplicateReason, requestId: req.id });
    return ok(req, await campaignDto(ctx, campaign, workspace, { wallet: session.wallet, role: session.role }));
  });

  app.get("/campaigns/:id", async (req) => {
    const { campaign, workspace, session, role } = await loadCampaign(ctx, req, uuidParam(req));
    const data = await campaignDto(ctx, campaign, workspace, { wallet: session?.wallet ?? null, role });
    return ok(req, data, { slot: data.lastSlot ?? undefined, freshness: data.freshness });
  });

  app.patch("/campaigns/:id", async (req) => {
    const { campaign, workspace, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireRole(ctx, req, workspace.id);
    if (!["draft", "signed"].includes(campaign.publication)) {
      throw invalidState("A published or pending market brief cannot be edited.", "immutable");
    }
    const draft = parse(campaignDraftSchema, req.body);
    if (draft.requestId !== campaign.requestId) throw invalidState("A campaign cannot move to another request.", "immutable");
    // Any change invalidates an earlier signature: the authority must sign the new bytes.
    const [updated] = await db
      .update(schema.campaigns)
      .set({
        draft,
        question: draft.question,
        authority: draft.authority,
        minTotalRaw: draft.minTotalRaw,
        publication: "draft",
        updatedAt: new Date(),
      })
      .where(and(eq(schema.campaigns.id, campaign.id), eq(schema.campaigns.publication, campaign.publication)))
      .returning();
    if (!updated) throw conflict("This campaign changed. Reload and try again.", "version_conflict");
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: "campaign.edit", entityType: "campaign", entityId: campaign.id, requestId: req.id });
    return ok(req, await campaignDto(ctx, updated, workspace, { wallet: session.wallet, role: session.role }));
  });

  app.delete("/campaigns/:id", async (req) => {
    const { campaign, workspace, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireRole(ctx, req, workspace.id);
    // Only app drafts can be cancelled. A published vault exists on-chain regardless.
    if (campaign.publication !== "draft" || campaign.creationSignature) {
      throw invalidState("Only an unsigned draft can be discarded.", "immutable");
    }
    const signed = await db.select().from(schema.briefs).where(eq(schema.briefs.campaignId, campaign.id));
    const operations = await db.select().from(schema.txOperations).where(eq(schema.txOperations.campaignId, campaign.id));
    if (signed.length || operations.length) {
      await db.update(schema.campaigns).set({ hidden: true }).where(eq(schema.campaigns.id, campaign.id));
    } else {
      await db.delete(schema.campaigns).where(eq(schema.campaigns.id, campaign.id));
    }
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: "campaign.discard", entityType: "campaign", entityId: campaign.id, requestId: req.id });
    return ok(req, { discarded: true });
  });

  /** The exact bytes the authority is about to sign, built from the current draft. */
  app.get("/campaigns/:id/brief/preview", async (req) => {
    const { campaign, workspace, network, privileged } = await loadCampaign(ctx, req, uuidParam(req));
    await requireSession(ctx, req);
    if (!privileged) throw forbidden();
    if (!["draft", "signed"].includes(campaign.publication)) throw invalidState("This brief is already published.", "immutable");
    const draft = campaign.draft as unknown as CampaignDraft;
    const protocol = ctx.core.protocol(network);
    const clock = await protocol.readClock().catch(() => {
      throw unavailable();
    });
    const problems = draftProblems(draft, clock.unixTimestamp);
    if (problems.length) throw new AppError(422, "draft_incomplete", problems[0].message, problems);

    const commitEnd = clock.unixTimestamp + draft.commitDurationSecs;
    const tradingEnd = commitEnd + draft.marketDurationSecs;
    const brief: Brief = briefSchema.parse({
      schemaVersion: BRIEF_SCHEMA_VERSION,
      network,
      genesisHash: protocol.config.genesisHash,
      program: protocol.config.programId,
      collateralMint: protocol.config.collateralMint,
      communityId: workspace.id,
      requestId: campaign.requestId,
      requestRevision: await approvedRevision(ctx, campaign.requestId),
      campaignId: campaign.id,
      question: draft.question,
      onChainName: draft.onChainName,
      yesCondition: draft.yesCondition,
      noCondition: draft.noCondition,
      eventCutoff: draft.eventCutoff,
      plannedCommitEnd: new Date(commitEnd * 1000).toISOString(),
      plannedTradingEnd: new Date(tradingEnd * 1000).toISOString(),
      displayTimeZone: draft.displayTimeZone,
      sources: draft.sources,
      sourcePolicy: draft.sourcePolicy,
      postponementRule: draft.postponementRule,
      authority: draft.authority,
      minTotalRaw: draft.minTotalRaw,
      commitDurationSecs: draft.commitDurationSecs,
      marketDurationSecs: draft.marketDurationSecs,
      timingToleranceSecs: TIMING_TOLERANCE_SECS + SIGN_WINDOW_SECS,
      riskVersion: RISK_VERSION,
      owner: await ownerPubkey(ctx, workspace.ownerWalletId),
    });
    const hash = briefHash(brief);
    const cutoff = Date.parse(draft.eventCutoff) / 1000;
    const warnings: string[] = [];
    if (tradingEnd < cutoff - TIMING_TOLERANCE_SECS) {
      warnings.push("Trading ends before the event cutoff. The authority must wait for the outcome before resolving.");
    }
    if (tradingEnd > cutoff + TIMING_TOLERANCE_SECS) {
      warnings.push("Trading continues after the event cutoff, when the outcome may already be known.");
    }
    return ok(req, {
      brief,
      hash,
      message: briefSigningMessage({ network, origin: ctx.config.origin, campaignId: campaign.id, hash }),
      warnings,
    });
  });

  app.post("/campaigns/:id/brief/sign", async (req) => {
    const { campaign, workspace, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireSession(ctx, req);
    if (!["draft", "signed"].includes(campaign.publication)) throw invalidState("This brief is already published.", "immutable");
    const body = parse(z.object({ brief: briefSchema, signature: z.string().min(80).max(100) }).strict(), req.body);
    const brief = body.brief;
    const draft = campaign.draft as unknown as CampaignDraft;
    if (session.wallet !== draft.authority) {
      throw new AppError(403, "wrong_authority", "Connect the authority wallet named in this brief to sign it.");
    }

    // Everything signed must equal the stored draft and this deployment's configuration.
    const protocol = ctx.core.protocol(network);
    const expected: Partial<Brief> = {
      network,
      genesisHash: protocol.config.genesisHash,
      program: protocol.config.programId,
      collateralMint: protocol.config.collateralMint,
      communityId: workspace.id,
      requestId: campaign.requestId,
      requestRevision: await approvedRevision(ctx, campaign.requestId),
      campaignId: campaign.id,
      question: draft.question,
      onChainName: draft.onChainName,
      yesCondition: draft.yesCondition,
      noCondition: draft.noCondition,
      eventCutoff: draft.eventCutoff,
      displayTimeZone: draft.displayTimeZone,
      sourcePolicy: draft.sourcePolicy,
      postponementRule: draft.postponementRule,
      authority: draft.authority,
      minTotalRaw: draft.minTotalRaw,
      commitDurationSecs: draft.commitDurationSecs,
      marketDurationSecs: draft.marketDurationSecs,
      timingToleranceSecs: TIMING_TOLERANCE_SECS + SIGN_WINDOW_SECS,
      riskVersion: RISK_VERSION,
      owner: await ownerPubkey(ctx, workspace.ownerWalletId),
    };
    for (const [key, value] of Object.entries(expected)) {
      if (brief[key as keyof Brief] !== value) {
        throw invalidState("The brief no longer matches the draft. Review it and sign again.", "brief_changed");
      }
    }
    if (brief.sources.join("\n") !== draft.sources.join("\n")) {
      throw invalidState("The brief no longer matches the draft. Review it and sign again.", "brief_changed");
    }
    const clock = await protocol.readClock().catch(() => {
      throw unavailable();
    });
    const commitEnd = Date.parse(brief.plannedCommitEnd) / 1000;
    const tradingEnd = Date.parse(brief.plannedTradingEnd) / 1000;
    const startedAt = commitEnd - brief.commitDurationSecs;
    if (
      tradingEnd - commitEnd !== brief.marketDurationSecs ||
      startedAt > clock.unixTimestamp + 60 ||
      startedAt < clock.unixTimestamp - SIGN_WINDOW_SECS
    ) {
      throw invalidState("The proposed schedule expired. Review the brief and sign it again.", "brief_expired");
    }
    const problems = draftProblems(draft, clock.unixTimestamp);
    if (problems.length) throw new AppError(422, "draft_incomplete", problems[0].message, problems);

    const hash = briefHash(brief);
    const message = briefSigningMessage({ network, origin: ctx.config.origin, campaignId: campaign.id, hash });
    if (!verifySignature(message, body.signature, brief.authority)) {
      throw new AppError(401, "invalid_signature", "That signature does not match the brief.");
    }
    await db.transaction(async (tx) => {
      const [latest] = await tx
        .select()
        .from(schema.briefs)
        .where(eq(schema.briefs.campaignId, campaign.id))
        .orderBy(desc(schema.briefs.version))
        .limit(1);
      await tx.insert(schema.briefs).values({
        campaignId: campaign.id,
        version: (latest?.version ?? 0) + 1,
        schemaVersion: brief.schemaVersion,
        canonicalBytes: briefCanonical(brief),
        hash,
        authorityPubkey: brief.authority,
        signedMessage: message,
        signature: body.signature,
        riskVersion: brief.riskVersion,
      });
      const [updated] = await tx
        .update(schema.campaigns)
        .set({ publication: "signed", updatedAt: new Date() })
        .where(and(eq(schema.campaigns.id, campaign.id), inArray(schema.campaigns.publication, ["draft", "signed"])))
        .returning();
      if (!updated) throw conflict("This campaign changed. Reload and try again.", "version_conflict");
      await audit(tx, { workspaceId: workspace.id, network, actor: session.wallet, action: "brief.sign", entityType: "campaign", entityId: campaign.id, details: { hash }, requestId: req.id });
    });
    return ok(req, { hash });
  });

  /** Public, downloadable proof of what the authority signed and which vault carries it. */
  app.get("/campaigns/:id/brief", async (req) => {
    const { campaign, network } = await loadCampaign(ctx, req, uuidParam(req));
    const [brief] = await db
      .select()
      .from(schema.briefs)
      .where(eq(schema.briefs.campaignId, campaign.id))
      .orderBy(desc(schema.briefs.version))
      .limit(1);
    if (!brief) throw notFound();
    const [receipt] = await db.select().from(schema.publicationReceipts).where(eq(schema.publicationReceipts.campaignId, campaign.id));
    return ok(req, {
      canonicalBrief: brief.canonicalBytes,
      brief: JSON.parse(brief.canonicalBytes),
      sha256: brief.hash,
      signedMessage: brief.signedMessage,
      signature: brief.signature,
      signer: brief.authorityPubkey,
      signedAt: brief.signedAt.toISOString(),
      receipt: receipt ? JSON.parse(receipt.canonicalBytes) : null,
      network,
      verification: [
        "Canonicalize the brief with RFC 8785 and hash it with SHA-256; it must equal sha256.",
        "Verify the Ed25519 signature of signedMessage (UTF-8) with the signer public key.",
        "Open the creation transaction and check its memo contains the same hash.",
        "The signature records the promised rules. The on-chain program does not enforce them.",
      ],
    });
  });

  /** Recover a publication whose response was lost: only a verified creation is accepted. */
  app.post("/campaigns/:id/publish", async (req) => {
    const { campaign, workspace, privileged, network } = await loadCampaign(ctx, req, uuidParam(req));
    await requireSession(ctx, req);
    if (!privileged) throw forbidden();
    if (campaign.publication === "published") return ok(req, { published: true });
    const body = parse(z.object({ signature: z.string().min(80).max(100).optional() }).strict(), req.body);
    const signature = body.signature ?? campaign.creationSignature;
    if (!signature) throw invalidState("No vault creation transaction is recorded for this campaign.", "no_creation");
    const protocol = ctx.core.protocol(network);
    const tx = await protocol
      .call((c) => c.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }))
      .catch(() => {
        throw unavailable();
      });
    if (!tx) return ok(req, { published: false, pending: true, reason: "The transaction is not confirmed yet." });
    const { decodeEvents } = await import("@opencall/pm-amm");
    const event = decodeEvents(protocol, tx).find((e) => e.type === "create_vault" && e.actor === campaign.authority);
    if (!event?.vault || tx.meta?.err) throw invalidState("That transaction did not create this campaign's vault.", "mismatch");
    const result = await publishCampaign(ctx.core, campaign.id, signature, tx, event.vault);
    await audit(db, { workspaceId: workspace.id, network, actor: campaign.authority, action: "campaign.publish", entityType: "campaign", entityId: campaign.id, details: { signature, published: result.published }, requestId: req.id });
    return ok(req, result);
  });

  app.get("/campaigns/:id/state", async (req) => {
    const { campaign } = await loadCampaign(ctx, req, uuidParam(req));
    const state = await readCampaignState(ctx.core, campaign);
    const decision = await decisionFor(ctx.core, state.campaign, state.chain, state.freshness);
    return ok(
      req,
      { vault: vaultDto(state.chain), market: marketDto(state.chain), chainNow: state.chain?.chainNow ?? null, decision },
      { slot: state.chain?.slot, freshness: state.freshness },
    );
  });

  app.get("/campaigns/:id/history", async (req) => {
    const { campaign } = await loadCampaign(ctx, req, uuidParam(req));
    const query = parse(z.object({ from: z.iso.datetime().optional() }), req.query);
    const since = query.from ? new Date(query.from) : null;
    const samples = await db
      .select()
      .from(schema.priceSamples)
      .where(and(eq(schema.priceSamples.campaignId, campaign.id), since ? gte(schema.priceSamples.observedAt, since) : undefined))
      .orderBy(desc(schema.priceSamples.observedAt))
      .limit(1000);
    const events = await db
      .select()
      .from(schema.chainEvents)
      .where(and(eq(schema.chainEvents.campaignId, campaign.id), or(since ? gte(schema.chainEvents.blockTime, since) : undefined)))
      .orderBy(desc(schema.chainEvents.slot))
      .limit(200);
    const cursors = await db
      .select()
      .from(schema.indexCursors)
      .where(eq(schema.indexCursors.campaignId, campaign.id))
      .orderBy(asc(schema.indexCursors.lastSuccess));
    return ok(req, {
      samples: samples.reverse().map((s) => ({ at: s.observedAt.toISOString(), priceBps: s.priceBps, slot: s.slot })),
      method: samples[0]?.method ?? "pm-AMM indicative price from accrued reserves",
      events: events
        .filter((e) => e.finality !== "dropped")
        .map((e) => ({
          signature: e.signature,
          type: e.eventType,
          actor: e.actor,
          detail: e.detail,
          inputRaw: e.inputRaw,
          outputRaw: e.outputRaw,
          collateralRaw: e.collateralRaw,
          slot: e.slot,
          blockTime: e.blockTime?.toISOString() ?? null,
          finality: e.finality,
          attributed: e.attributed,
        })),
      coverage: {
        lastIndexedAt: cursors[0]?.lastSuccess?.toISOString() ?? null,
        gaps: cursors.filter((c) => c.gapStatus !== "none").length,
      },
    });
  });

  app.post("/campaigns/:id/launch-check", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { campaign, network } = await loadCampaign(ctx, req, uuidParam(req));
    if (campaign.publication !== "published") throw invalidState("This campaign is not open.", "not_published");
    await syncCampaign(ctx.core, campaign.id);
    const [fresh] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaign.id));
    const state = await readCampaignState(ctx.core, fresh);
    const decision = await decisionFor(ctx.core, state.campaign, state.chain, state.freshness);
    if (decision.actions.launch.allowed) {
      // Only queues the permissionless job; the keeper re-validates before signing.
      await db
        .insert(schema.jobs)
        .values({ network: network as Network, campaignId: campaign.id, type: "launch", logicalKey: `launch:${campaign.id}` })
        .onConflictDoNothing();
    }
    const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.logicalKey, `launch:${campaign.id}`));
    return ok(req, {
      eligible: decision.actions.launch.allowed,
      reason: decision.actions.launch.reason ?? null,
      state: decision.state,
      queued: !!job && ["pending", "submitted"].includes(job.state),
      nextCheckAt: job?.runAfter.toISOString() ?? null,
    });
  });

  app.post("/campaigns/:id/visibility", async (req) => {
    const { campaign, workspace, network } = await loadCampaign(ctx, req, uuidParam(req));
    const session = await requireRole(ctx, req, workspace.id);
    const body = parse(z.object({ hidden: z.boolean(), reason: z.string().trim().min(3).max(500) }).strict(), req.body);
    // Hides the listing from discovery. Direct links, claims and refunds keep working.
    await db.update(schema.campaigns).set({ hidden: body.hidden }).where(eq(schema.campaigns.id, campaign.id));
    await audit(db, { workspaceId: workspace.id, network, actor: session.wallet, action: body.hidden ? "campaign.hide" : "campaign.restore", entityType: "campaign", entityId: campaign.id, reason: body.reason, requestId: req.id });
    return ok(req, { hidden: body.hidden });
  });

  /** Read-only address check used by pages that accept a pasted account address. */
  app.get("/lookup/:address", async (req) => {
    const network = networkOf(req);
    const address = (req.params as { address: string }).address;
    try {
      new PublicKey(address);
    } catch {
      throw notFound();
    }
    const rows: CampaignRow[] = await db
      .select()
      .from(schema.campaigns)
      .where(and(eq(schema.campaigns.network, network), or(eq(schema.campaigns.vaultPda, address), eq(schema.campaigns.marketPda, address))));
    const visible = rows.find((r) => PUBLIC_STATES.includes(r.publication));
    if (!visible) throw notFound();
    const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, visible.workspaceId));
    return ok(req, { campaignId: visible.id, workspaceSlug: workspace.slug });
  });
}
