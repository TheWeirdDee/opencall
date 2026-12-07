// Devnet starter kits: after signing in, a wallet can receive a little test SOL for fees and
// test collateral, once. The faucet key is the mint authority of the deployment's devnet test
// token; it can mint test tokens and pay fees, and holds nothing of value.
import type { FastifyInstance } from "fastify";
import { and, count, eq, gt, lt, or } from "drizzle-orm";
import { PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction } from "@solana/spl-token";
import { AppError, invalidState, keypairFromSecret, sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import type { StarterKitDto } from "@opencall/shared";
import { networkOf, ok, requireSession, type AppContext } from "../http";

const DAY_MS = 86_400_000;
/** A pending claim older than this is treated as abandoned and may be retried. */
const PENDING_STALE_MS = 120_000;

export function starterKitConfig(ctx: AppContext) {
  const env = ctx.config.env;
  if (!env.DEVNET_FAUCET_KEYPAIR_SECRET) return null;
  return { lamports: env.STARTER_KIT_LAMPORTS, collateralRaw: env.STARTER_KIT_COLLATERAL_RAW };
}

export function faucetRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;
  const env = ctx.config.env;
  const faucet = env.DEVNET_FAUCET_KEYPAIR_SECRET ? keypairFromSecret(env.DEVNET_FAUCET_KEYPAIR_SECRET) : null;

  app.post("/faucet/starter-kit", { config: { rateLimit: { max: 6, timeWindow: "1 hour" } } }, async (req) => {
    const network = networkOf(req);
    if (network !== "devnet") throw invalidState("Test funds exist on devnet only.", "devnet_only");
    if (!faucet) throw new AppError(503, "starter_kit_unavailable", "Starter kits are not enabled on this deployment.");
    const session = await requireSession(ctx, req);
    const wallet = session.wallet;
    const ipHash = sha256(`${env.SESSION_SECRET}:${req.ip}`);
    const since = new Date(Date.now() - DAY_MS);
    const done = (row: typeof schema.starterKits.$inferSelect, status: StarterKitDto["status"]): StarterKitDto => ({
      status,
      signature: row.signature,
      lamports: row.lamports,
      collateralRaw: row.collateralRaw,
    });

    const [existing] = await db
      .select()
      .from(schema.starterKits)
      .where(and(eq(schema.starterKits.network, network), eq(schema.starterKits.wallet, wallet)));
    if (existing?.status === "sent") return ok(req, done(existing, "already_claimed"));
    if (existing?.status === "pending" && Date.now() - existing.createdAt.getTime() < PENDING_STALE_MS) {
      throw new AppError(409, "starter_kit_pending", "Your starter kit is on its way. Check your balance in a moment.", undefined, true);
    }

    const [perIp] = await db
      .select({ n: count() })
      .from(schema.starterKits)
      .where(and(eq(schema.starterKits.ipHash, ipHash), eq(schema.starterKits.status, "sent"), gt(schema.starterKits.createdAt, since)));
    if (perIp.n >= env.STARTER_KIT_PER_IP_DAILY) {
      throw new AppError(429, "starter_kit_limited", "This network has claimed its starter kits for today. Try again tomorrow.");
    }
    const [today] = await db
      .select({ n: count() })
      .from(schema.starterKits)
      .where(and(eq(schema.starterKits.network, network), eq(schema.starterKits.status, "sent"), gt(schema.starterKits.createdAt, since)));
    if (today.n >= env.STARTER_KIT_DAILY_LIMIT) {
      throw new AppError(503, "starter_kit_exhausted", "Today's starter kits have all been sent. Try again tomorrow.", undefined, true);
    }

    // Claim the wallet's single row atomically, so two requests cannot both send.
    const claimed = existing
      ? await db
          .update(schema.starterKits)
          .set({ status: "pending", ipHash, error: null, createdAt: new Date() })
          .where(
            and(
              eq(schema.starterKits.id, existing.id),
              or(
                eq(schema.starterKits.status, "failed"),
                and(eq(schema.starterKits.status, "pending"), lt(schema.starterKits.createdAt, new Date(Date.now() - PENDING_STALE_MS))),
              ),
            ),
          )
          .returning()
      : await db
          .insert(schema.starterKits)
          .values({ network, wallet, ipHash, lamports: "0", collateralRaw: "0" })
          .onConflictDoNothing()
          .returning();
    const row = claimed[0];
    if (!row) throw new AppError(409, "starter_kit_pending", "Your starter kit is on its way. Check your balance in a moment.", undefined, true);

    const protocol = ctx.core.protocol(network);
    try {
      const owner = new PublicKey(wallet);
      const ata = protocol.ata(wallet);
      const [account, token] = await protocol.call((c) => c.getMultipleAccountsInfo([owner, ata]));
      const sol = BigInt(account?.lamports ?? 0);
      const held = token && token.data.length >= 72 ? token.data.readBigUInt64LE(64) : 0n;
      // Top up to the kit amount; a wallet that already has enough receives nothing.
      const lamports = BigInt(env.STARTER_KIT_LAMPORTS) > sol ? BigInt(env.STARTER_KIT_LAMPORTS) - sol : 0n;
      const collateral = BigInt(env.STARTER_KIT_COLLATERAL_RAW) > held ? BigInt(env.STARTER_KIT_COLLATERAL_RAW) - held : 0n;
      const instructions: TransactionInstruction[] = [];
      if (lamports > 0n) instructions.push(SystemProgram.transfer({ fromPubkey: faucet.publicKey, toPubkey: owner, lamports }));
      if (collateral > 0n) {
        instructions.push(createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, owner, protocol.mint));
        instructions.push(createMintToInstruction(protocol.mint, ata, faucet.publicKey, collateral));
      }
      let signature: string | null = null;
      if (instructions.length) {
        const blockhash = await protocol.call((c) => c.getLatestBlockhash("confirmed"));
        const tx = new Transaction({ feePayer: faucet.publicKey, ...blockhash }).add(...instructions);
        tx.sign(faucet);
        const raw = tx.serialize();
        // The signed bytes never change, so a retried send cannot pay twice.
        signature = await protocol.call((c) => c.sendRawTransaction(raw, { maxRetries: 3 }));
        const result = await protocol.call((c) => c.confirmTransaction({ signature: signature!, ...blockhash }, "confirmed"));
        if (result.value.err) throw new Error(`transaction failed: ${JSON.stringify(result.value.err)}`);
      }
      const [sent] = await db
        .update(schema.starterKits)
        .set({ status: "sent", signature, lamports: lamports.toString(), collateralRaw: collateral.toString() })
        .where(eq(schema.starterKits.id, row.id))
        .returning();
      req.log.info({ wallet, signature, lamports: lamports.toString(), collateral: collateral.toString() }, "starter kit sent");
      return ok(req, done(sent, instructions.length ? "sent" : "not_needed"));
    } catch (error) {
      req.log.error({ err: error, wallet }, "starter kit failed");
      await db
        .update(schema.starterKits)
        .set({ status: "failed", error: (error as Error).message.slice(0, 500) })
        .where(eq(schema.starterKits.id, row.id));
      throw new AppError(502, "starter_kit_failed", "The starter kit could not be sent. Try again in a minute.", undefined, true);
    }
  });
}
