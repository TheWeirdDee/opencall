// Quotes, user-signed operations, positions and the wallet's portfolio.
import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { z } from "zod";
import {
  AppError,
  attachOperation,
  broadcastOperation,
  decisionFor,
  getOperation,
  invalidState,
  notFound,
  operationDto,
  prepareOperation,
  readCampaignState,
  reconcileOperation,
  reserveFingerprint,
  toCsv,
  unavailable,
  type CampaignChain,
  type CampaignRow,
} from "@opencall/core";
import { schema } from "@opencall/db";
import { PRICE_IMPACT_METHOD, pendingResiduals, quoteSwap } from "@opencall/pm-amm";
import {
  COPY,
  applySlippage,
  prepareSchema,
  quoteRequestSchema,
  walletSchema,
  type Network,
  type PositionDto,
  type QuoteDto,
} from "@opencall/shared";
import {
  afterCursor,
  csv,
  cursorParam,
  idempotencyKey,
  networkOf,
  ok,
  parse,
  requireSession,
  uuidParam,
  type AppContext,
} from "../http";
import { summaryDto } from "../views";
import { loadCampaign } from "./campaigns";

const QUOTE_TTL_MS = 15_000;

export function tradingRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  async function positionFor(campaign: CampaignRow, chain: CampaignChain, wallet: string): Promise<PositionDto> {
    const protocol = ctx.core.protocol(campaign.network as Network);
    const raw = await protocol.readPosition(wallet, campaign.vaultPda!, chain.market);
    const residuals = raw.lp && chain.market ? pendingResiduals(chain.market, raw.lp, chain.chainNow) : null;
    const committed = raw.commit ? BigInt(raw.commit.yesRaw) + BigInt(raw.commit.noRaw) : 0n;
    return {
      commit: raw.commit
        ? {
            yesRaw: raw.commit.yesRaw,
            noRaw: raw.commit.noRaw,
            claimed: raw.commit.claimed,
            refundableRaw: raw.commit.claimed || chain.vault.launched ? "0" : committed.toString(),
          }
        : null,
      lp: raw.lp
        ? {
            sharesBits: raw.lp.sharesBits,
            collateralDepositedRaw: raw.lp.collateralDepositedRaw,
            pendingYesRaw: residuals?.yesRaw.toString() ?? "0",
            pendingNoRaw: residuals?.noRaw.toString() ?? "0",
          }
        : null,
      yesRaw: raw.yesRaw,
      noRaw: raw.noRaw,
      collateralRaw: raw.collateralRaw,
      solLamports: raw.solLamports,
      slot: raw.slot,
    };
  }

  // Chain balances are public; signing in is not needed to read them.
  app.get("/campaigns/:id/position", async (req) => {
    const { campaign } = await loadCampaign(ctx, req, uuidParam(req));
    const { wallet } = parse(z.object({ wallet: walletSchema }), req.query);
    const state = await readCampaignState(ctx.core, campaign);
    if (!campaign.vaultPda || !state.chain) throw unavailable();
    const position = await positionFor(state.campaign, state.chain, wallet).catch(() => {
      throw unavailable();
    });
    return ok(req, position, { slot: position.slot });
  });

  app.get("/wallets/:wallet/balances", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) => {
    const network = networkOf(req);
    const wallet = parse(walletSchema, (req.params as { wallet: string }).wallet);
    const protocol = ctx.core.protocol(network);
    const [info, token] = await protocol
      .call((c) => c.getMultipleAccountsInfo([new PublicKey(wallet), protocol.ata(wallet)]))
      .catch(() => {
        throw unavailable();
      });
    return ok(req, {
      solLamports: String(info?.lamports ?? 0),
      collateralRaw: token && token.data.length >= 72 ? token.data.readBigUInt64LE(64).toString() : "0",
      mint: protocol.config.collateralMint,
    });
  });

  app.post("/campaigns/:id/quote", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req) => {
    const { campaign, network } = await loadCampaign(ctx, req, uuidParam(req));
    const body = parse(quoteRequestSchema, req.body);
    const state = await readCampaignState(ctx.core, campaign, 2);
    if (state.freshness !== "fresh" || !state.chain) throw unavailable(COPY.staleRead);
    const decision = await decisionFor(ctx.core, state.campaign, state.chain, state.freshness);
    if (!decision.actions.swap.allowed || !state.chain.market) {
      throw invalidState(decision.actions.swap.reason ?? "Trading is not open.", "action_unavailable");
    }
    let quote: ReturnType<typeof quoteSwap>;
    try {
      quote = quoteSwap(state.chain.market, body.direction, BigInt(body.amountRaw), state.chain.chainNow);
    } catch (error) {
      throw invalidState((error as Error).message, "quote_failed");
    }
    const minOut = applySlippage(quote.outRaw, body.slippageBps);
    if (minOut <= 0n) throw invalidState("The amount is too small to receive anything.", "dust");
    const asOf = new Date();
    const expiresAt = new Date(asOf.getTime() + QUOTE_TTL_MS);
    const [row] = await db
      .insert(schema.quotes)
      .values({
        network,
        campaignId: campaign.id,
        wallet: body.wallet,
        direction: body.direction,
        amountInRaw: body.amountRaw,
        estimatedOutRaw: quote.outRaw.toString(),
        minOutRaw: minOut.toString(),
        reserveFingerprint: reserveFingerprint(state.chain),
        slot: state.chain.slot,
        expiresAt,
      })
      .returning();
    const data: QuoteDto = {
      quoteId: row.id,
      direction: body.direction,
      amountInRaw: body.amountRaw,
      estimatedOutRaw: row.estimatedOutRaw,
      minOutRaw: row.minOutRaw,
      feeRaw: quote.feeRaw.toString(),
      priceImpactBps: quote.priceImpactBps,
      priceImpactMethod: PRICE_IMPACT_METHOD,
      priceYes: quote.priceYes,
      slippageBps: body.slippageBps,
      slot: state.chain.slot,
      asOf: asOf.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
    return ok(req, data, { slot: state.chain.slot, freshness: state.freshness });
  });

  const operationLimit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.post("/operations/prepare", operationLimit, async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const input = parse(prepareSchema, req.body);
    return ok(req, await prepareOperation(ctx.core, network, session.wallet, input, idempotencyKey(req)));
  });

  async function ownOperation(req: Parameters<typeof requireSession>[1]) {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const row = await getOperation(ctx.core, network, uuidParam(req));
    if (row.actor !== session.wallet) throw notFound();
    return row;
  }

  app.post("/operations/:id/broadcast", operationLimit, async (req) => {
    const row = await ownOperation(req);
    const body = parse(z.object({ signedTransaction: z.string().min(100).max(4000) }).strict(), req.body);
    return ok(req, operationDto(await broadcastOperation(ctx.core, row, body.signedTransaction)));
  });

  app.post("/operations/:id/attach", operationLimit, async (req) => {
    const row = await ownOperation(req);
    const body = parse(z.object({ signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/) }).strict(), req.body);
    const [used] = await db
      .select()
      .from(schema.txOperations)
      .where(and(eq(schema.txOperations.network, row.network), eq(schema.txOperations.signature, body.signature)));
    if (used && used.id !== row.id) throw new AppError(409, "signature_used", "That transaction belongs to another operation.");
    return ok(req, operationDto(await attachOperation(ctx.core, row, body.signature)));
  });

  app.get("/operations/:id", async (req) => {
    const row = await ownOperation(req);
    const settled = await reconcileOperation(ctx.core, row).catch(() => row);
    return ok(req, operationDto(settled));
  });

  app.get("/operations", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const query = parse(z.object({ campaignId: z.uuid().optional() }), req.query);
    const rows = await db
      .select()
      .from(schema.txOperations)
      .where(
        and(
          eq(schema.txOperations.network, network),
          eq(schema.txOperations.actor, session.wallet),
          query.campaignId ? eq(schema.txOperations.campaignId, query.campaignId) : undefined,
        ),
      )
      .orderBy(desc(schema.txOperations.createdAt))
      .limit(100);
    // Reconcile anything still open so the Activity page self-heals even if the worker is down.
    const open = rows.filter((r) => ["signed", "broadcast", "broadcast_unknown", "confirmed"].includes(r.status));
    await Promise.all(open.map(async (r) => {
      const settled = await reconcileOperation(ctx.core, r).catch(() => r);
      const index = rows.findIndex((x) => x.id === settled.id);
      if (index >= 0) rows[index] = settled;
    }));
    // A prepared proposal that was never signed is not activity.
    return ok(req, rows.filter((r) => r.status !== "prepared").map(operationDto));
  });

  /**
   * Outcome token mints this wallet holds a balance of, read from its token accounts on Solana.
   * Tokens can arrive by plain transfer, so holdings are found by mint, not only by activity.
   */
  async function heldMints(network: Network, wallet: string): Promise<string[]> {
    const accounts = await ctx.core
      .protocol(network)
      .call((c) => c.getTokenAccountsByOwner(new PublicKey(wallet), { programId: TOKEN_PROGRAM_ID }, "confirmed"));
    const mints = new Set<string>();
    for (const { account } of accounts.value) {
      // SPL token account layout: mint (0..32), owner (32..64), amount u64 (64..72).
      if (account.data.length >= 72 && account.data.readBigUInt64LE(64) > 0n) mints.add(new PublicKey(account.data.subarray(0, 32)).toBase58());
    }
    return [...mints];
  }

  /** Campaigns this wallet has acted in or holds outcome tokens of, newest first, one page at a time. */
  async function portfolioCampaigns(network: Network, wallet: string, cursor: string | undefined, limit: number) {
    const events = await db
      .selectDistinct({ id: schema.chainEvents.campaignId })
      .from(schema.chainEvents)
      .where(and(eq(schema.chainEvents.network, network), eq(schema.chainEvents.actor, wallet)));
    const operations = await db
      .selectDistinct({ id: schema.txOperations.campaignId })
      .from(schema.txOperations)
      .where(
        and(
          eq(schema.txOperations.network, network),
          eq(schema.txOperations.actor, wallet),
          inArray(schema.txOperations.status, ["confirmed", "finalized", "broadcast", "broadcast_unknown"]),
        ),
      );
    const ids = [...new Set([...events, ...operations].map((r) => r.id).filter(Boolean))] as string[];
    // If the cluster cannot be read, activity still finds positions; holdings are added when it can.
    let holdingsComplete = true;
    const mints = await heldMints(network, wallet).catch(() => { holdingsComplete = false; return [] as string[]; });
    const rows = await db
      .select({ campaign: schema.campaigns, workspace: schema.workspaces })
      .from(schema.campaigns)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.campaigns.workspaceId))
      .where(
        and(
          eq(schema.campaigns.network, network),
          or(
            eq(schema.campaigns.authority, wallet),
            ids.length ? inArray(schema.campaigns.id, ids) : undefined,
            mints.length ? inArray(schema.campaigns.yesMint, mints) : undefined,
            mints.length ? inArray(schema.campaigns.noMint, mints) : undefined,
          ),
          inArray(schema.campaigns.publication, ["published", "quarantined"]),
          afterCursor(schema.campaigns, schema.campaigns.createdAt, schema.campaigns.id, cursor),
        ),
      )
      .orderBy(desc(schema.campaigns.createdAt), desc(schema.campaigns.id))
      .limit(limit);
    return { rows, holdingsComplete, nextCursor: rows.length === limit ? rows[rows.length - 1].campaign.id : null };
  }

  const history = (network: Network, wallet: string) =>
    db
      .select({ event: schema.chainEvents, question: schema.campaigns.question })
      .from(schema.chainEvents)
      .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.chainEvents.campaignId))
      .where(and(eq(schema.chainEvents.network, network), eq(schema.chainEvents.actor, wallet)))
      .orderBy(desc(schema.chainEvents.slot))
      .limit(500);

  app.get("/portfolio", async (req) => {
    const network = networkOf(req);
    const query = parse(z.object({ wallet: walletSchema.optional(), cursor: cursorParam, limit: z.coerce.number().int().min(1).max(100).default(25) }), req.query);
    const wallet = query.wallet ?? (await requireSession(ctx, req)).wallet;
    const { rows, holdingsComplete, nextCursor } = await portfolioCampaigns(network, wallet, query.cursor, query.limit);
    const positions = [];
    for (const row of rows) {
      const state = await readCampaignState(ctx.core, row.campaign);
      const summary = await summaryDto(ctx, state.campaign, row.workspace, state);
      const decision = await decisionFor(ctx.core, state.campaign, state.chain, state.freshness);
      const position = state.chain ? await positionFor(state.campaign, state.chain, wallet).catch(() => null) : null;
      positions.push({ campaign: summary, actions: decision.actions, position, winningSide: state.chain?.market?.winningSide ?? 0 });
    }
    const events = await history(network, wallet);
    return ok(req, {
      wallet,
      positions,
      history: events.map(({ event, question }) => ({
        signature: event.signature,
        type: event.eventType,
        campaignId: event.campaignId,
        question,
        detail: event.detail,
        inputRaw: event.inputRaw,
        outputRaw: event.outputRaw,
        blockTime: event.blockTime?.toISOString() ?? null,
        finality: event.finality,
        attributed: event.attributed,
      })),
      // Tokens can move outside this app, so acquisition prices are not known.
      costBasis: "unknown",
      holdingsComplete,
    }, { nextCursor });
  });

  app.get("/portfolio.csv", async (req, reply) => {
    const network = networkOf(req);
    const query = parse(z.object({ wallet: walletSchema.optional() }), req.query);
    const wallet = query.wallet ?? (await requireSession(ctx, req)).wallet;
    const events = await history(network, wallet);
    const decimals = ctx.core.protocol(network).config.decimals;
    return csv(
      reply,
      `opencall-${network}-activity.csv`,
      toCsv(
        ["network", "block_time", "type", "detail", "input_raw", "output_raw", "decimals", "campaign_id", "signature", "finality"],
        events.map(({ event }) => [
          network,
          event.blockTime?.toISOString(),
          event.eventType,
          event.detail,
          event.inputRaw,
          event.outputRaw,
          decimals,
          event.campaignId,
          event.signature,
          event.finality,
        ]),
      ),
    );
  });
}
