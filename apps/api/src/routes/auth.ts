import type { FastifyInstance } from "fastify";
import { and, eq, gt, isNull } from "drizzle-orm";
import { z } from "zod";
import { AppError, randomToken, sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import { authMessage, verifySignature, walletSchema } from "@opencall/shared";
import {
  SESSION_TTL_MS,
  assertOrigin,
  cookieName,
  isPlatformOperator,
  networkOf,
  ok,
  parse,
  requireSession,
  type AppContext,
} from "../http";

const CHALLENGE_TTL_MS = 5 * 60_000;

export function authRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;
  const limit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.post("/auth/challenge", limit, async (req) => {
    const network = networkOf(req);
    assertOrigin(ctx, req);
    const body = parse(z.object({ wallet: walletSchema, origin: z.string() }).strict(), req.body);
    if (body.origin !== ctx.config.origin) throw new AppError(403, "bad_origin", "This request came from an unexpected origin.");
    const nonce = randomToken(24);
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
    const message = authMessage({
      origin: ctx.config.origin,
      network,
      wallet: body.wallet,
      nonce,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
    const [row] = await db
      .insert(schema.authChallenges)
      .values({ nonceHash: sha256(nonce), network, pubkey: body.wallet, origin: body.origin, message, expiresAt })
      .returning();
    return ok(req, { challengeId: row.id, message, expiresAt: expiresAt.toISOString() });
  });

  app.post("/auth/verify", limit, async (req, reply) => {
    const network = networkOf(req);
    assertOrigin(ctx, req);
    const body = parse(
      z.object({ challengeId: z.uuid(), wallet: walletSchema, signature: z.string().min(60).max(100) }).strict(),
      req.body,
    );
    // Consume the nonce atomically: a second use of the same challenge matches no row.
    const [challenge] = await db
      .update(schema.authChallenges)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(schema.authChallenges.id, body.challengeId),
          eq(schema.authChallenges.network, network),
          eq(schema.authChallenges.pubkey, body.wallet),
          isNull(schema.authChallenges.usedAt),
          gt(schema.authChallenges.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!challenge || !verifySignature(challenge.message, body.signature, body.wallet)) {
      throw new AppError(401, "invalid_signature", "That sign-in could not be verified. Request a new message.");
    }
    const [wallet] = await db
      .insert(schema.wallets)
      .values({ network, pubkey: body.wallet })
      .onConflictDoUpdate({ target: [schema.wallets.network, schema.wallets.pubkey], set: { updatedAt: new Date() } })
      .returning();
    // Rotate: any session this browser already holds is revoked.
    const previous = req.cookies?.[cookieName(network)];
    if (previous) {
      await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.tokenHash, sha256(previous)));
    }
    const token = randomToken(32);
    const csrfToken = randomToken(24);
    await db.insert(schema.sessions).values({
      tokenHash: sha256(token),
      csrfToken,
      walletId: wallet.id,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });
    reply.setCookie(cookieName(network), token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: ctx.config.secureCookies,
      maxAge: SESSION_TTL_MS / 1000,
    });
    return ok(req, { wallet: wallet.pubkey, csrfToken });
  });

  app.post("/auth/logout", async (req, reply) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, session.id));
    reply.clearCookie(cookieName(network), { path: "/" });
    return ok(req, { signedOut: true });
  });

  app.get("/me", async (req) => {
    const session = await requireSession(ctx, req);
    const memberships = await db
      .select({ workspace: schema.workspaces, role: schema.memberships.role })
      .from(schema.memberships)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.memberships.workspaceId))
      .where(and(eq(schema.memberships.walletId, session.walletId), eq(schema.memberships.status, "active")));
    return ok(req, {
      wallet: session.wallet,
      displayName: session.displayName,
      csrfToken: session.csrfToken,
      isPlatformOperator: isPlatformOperator(ctx, session.wallet),
      memberships: memberships.map((m) => ({
        workspaceId: m.workspace.id,
        slug: m.workspace.slug,
        name: m.workspace.name,
        role: m.role,
      })),
    });
  });

  app.patch("/me", async (req) => {
    const session = await requireSession(ctx, req);
    const body = parse(z.object({ displayName: z.string().trim().max(40).nullable() }).strict(), req.body);
    await db.update(schema.wallets).set({ displayName: body.displayName || null }).where(eq(schema.wallets.id, session.walletId));
    return ok(req, { displayName: body.displayName || null });
  });
}
