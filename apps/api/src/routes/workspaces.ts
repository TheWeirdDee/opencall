import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, count, desc, eq, gt, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import { z } from "zod";
import { AppError, audit, conflict, forbidden, notFound, randomToken, sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import {
  walletSchema,
  workspaceCreateSchema,
  workspaceUpdateSchema,
  type Role,
  type WorkspaceDto,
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

const INVITE_TTL_MS = 7 * 86_400_000;
type WorkspaceRow = typeof schema.workspaces.$inferSelect;

export function workspaceRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db } = ctx.core;

  async function dto(req: FastifyRequest, row: WorkspaceRow): Promise<WorkspaceDto> {
    const session = await optionalSession(ctx, req);
    const [requests] = await db.select({ n: count() }).from(schema.requests).where(and(eq(schema.requests.workspaceId, row.id), eq(schema.requests.hidden, false)));
    const campaigns = await db
      .select({ launchedAt: schema.campaigns.launchedAt })
      .from(schema.campaigns)
      .where(and(eq(schema.campaigns.workspaceId, row.id), eq(schema.campaigns.publication, "published"), eq(schema.campaigns.hidden, false)));
    const followers = await db
      .select({ walletId: schema.follows.walletId })
      .from(schema.follows)
      .where(and(eq(schema.follows.targetType, "workspace"), eq(schema.follows.targetId, row.id)));
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      accent: row.accent,
      logoUrl: row.logoKey ? `/api/v1/${row.network}/media/${row.logoKey}` : null,
      status: row.status as WorkspaceDto["status"],
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      role: await roleIn(ctx, row.id, session?.walletId),
      following: !!session && followers.some((f) => f.walletId === session.walletId),
      stats: {
        requests: requests.n,
        campaigns: campaigns.length,
        launched: campaigns.filter((c) => c.launchedAt).length,
        followers: followers.length,
      },
    };
  }

  app.get("/workspaces", async (req) => {
    const network = networkOf(req);
    const query = parse(
      z.object({ q: z.string().max(80).optional(), cursor: cursorParam, limit: z.coerce.number().int().min(1).max(100).default(20) }),
      req.query,
    );
    const filters: (SQL | undefined)[] = [eq(schema.workspaces.network, network), eq(schema.workspaces.status, "active")];
    if (query.q) filters.push(ilike(schema.workspaces.name, `%${query.q.replace(/[%_\\]/g, "\\$&")}%`));
    filters.push(afterCursor(schema.workspaces, schema.workspaces.createdAt, schema.workspaces.id, query.cursor));
    const rows = await db
      .select()
      .from(schema.workspaces)
      .where(and(...filters))
      .orderBy(desc(schema.workspaces.createdAt), desc(schema.workspaces.id))
      .limit(query.limit);
    return ok(req, await Promise.all(rows.map((r) => dto(req, r))), {
      nextCursor: rows.length === query.limit ? rows[rows.length - 1].id : null,
    });
  });

  app.post("/workspaces", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const body = parse(workspaceCreateSchema, req.body);
    const { qa, ...fields } = body;
    const [alias] = await db
      .select()
      .from(schema.workspaceSlugAliases)
      .where(and(eq(schema.workspaceSlugAliases.network, network), eq(schema.workspaceSlugAliases.slug, body.slug)));
    if (alias) throw conflict("This community URL is already taken.", "slug_taken");
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(schema.workspaces)
        .values({ ...fields, network, classification: qa ? "qa" : "unclassified", ownerWalletId: session.walletId })
        .onConflictDoNothing()
        .returning();
      if (!created) throw conflict("This community URL is already taken.", "slug_taken");
      await tx.insert(schema.memberships).values({ workspaceId: created.id, walletId: session.walletId, role: "owner" });
      await audit(tx, { workspaceId: created.id, network, actor: session.wallet, action: "workspace.create", entityType: "workspace", entityId: created.id, requestId: req.id });
      return created;
    });
    return ok(req, await dto(req, row));
  });

  app.get("/workspaces/:id", async (req) => {
    const row = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    return ok(req, await dto(req, row));
  });

  app.patch("/workspaces/:id", async (req) => {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id, ["owner"]);
    const { version, ...changes } = parse(workspaceUpdateSchema, req.body);
    if (changes.logoKey) {
      const [upload] = await db.select().from(schema.uploads).where(eq(schema.uploads.key, changes.logoKey));
      if (!upload || upload.workspaceId !== row.id) throw forbidden();
    }
    const updated = await db.transaction(async (tx) => {
      if (changes.slug && changes.slug !== row.slug) {
        const [taken] = await tx
          .select()
          .from(schema.workspaces)
          .where(and(eq(schema.workspaces.network, network), eq(schema.workspaces.slug, changes.slug)));
        const [alias] = await tx
          .select()
          .from(schema.workspaceSlugAliases)
          .where(and(eq(schema.workspaceSlugAliases.network, network), eq(schema.workspaceSlugAliases.slug, changes.slug)));
        if (taken || (alias && alias.workspaceId !== row.id)) throw conflict("This community URL is already taken.", "slug_taken");
        await tx.insert(schema.workspaceSlugAliases).values({ network, slug: row.slug, workspaceId: row.id }).onConflictDoNothing();
      }
      const [next] = await tx
        .update(schema.workspaces)
        .set({ ...changes, version: version + 1, updatedAt: new Date() })
        .where(and(eq(schema.workspaces.id, row.id), eq(schema.workspaces.version, version)))
        .returning();
      if (!next) throw conflict("Someone else changed these settings. Reload and try again.", "version_conflict");
      await audit(tx, { workspaceId: row.id, network, actor: session.wallet, action: "workspace.update", entityType: "workspace", entityId: row.id, details: { fields: Object.keys(changes) }, requestId: req.id });
      return next;
    });
    return ok(req, await dto(req, updated));
  });

  app.get("/workspaces/:id/members", async (req) => {
    const row = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id);
    const members = await db
      .select({ membership: schema.memberships, wallet: schema.wallets })
      .from(schema.memberships)
      .innerJoin(schema.wallets, eq(schema.wallets.id, schema.memberships.walletId))
      .where(and(eq(schema.memberships.workspaceId, row.id), eq(schema.memberships.status, "active")));
    const invitations =
      session.role === "owner"
        ? await db
            .select()
            .from(schema.invitations)
            .where(
              and(
                eq(schema.invitations.workspaceId, row.id),
                isNull(schema.invitations.acceptedAt),
                isNull(schema.invitations.revokedAt),
                gt(schema.invitations.expiresAt, new Date()),
              ),
            )
        : [];
    const [transfer] = await db
      .select()
      .from(schema.ownershipTransfers)
      .where(
        and(
          eq(schema.ownershipTransfers.workspaceId, row.id),
          isNull(schema.ownershipTransfers.acceptedAt),
          isNull(schema.ownershipTransfers.revokedAt),
        ),
      );
    return ok(req, {
      members: members.map((m) => ({
        walletId: m.wallet.id,
        wallet: m.wallet.pubkey,
        displayName: m.wallet.displayName,
        role: m.membership.role,
      })),
      invitations: invitations.map((i) => ({ id: i.id, role: i.role, intendedWallet: i.intendedWallet, expiresAt: i.expiresAt })),
      transfer: transfer ? { id: transfer.id, intendedOwner: transfer.intendedOwner, expiresAt: transfer.expiresAt } : null,
    });
  });

  app.post("/workspaces/:id/invitations", async (req) => {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id, ["owner"]);
    const body = parse(z.object({ role: z.literal("moderator").default("moderator"), intendedWallet: walletSchema.optional() }).strict(), req.body);
    const token = randomToken(32);
    const [invite] = await db
      .insert(schema.invitations)
      .values({
        workspaceId: row.id,
        tokenHash: sha256(token),
        role: body.role,
        intendedWallet: body.intendedWallet,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
        createdBy: session.walletId,
      })
      .returning();
    await audit(db, { workspaceId: row.id, network, actor: session.wallet, action: "invitation.create", entityType: "invitation", entityId: invite.id, requestId: req.id });
    // The token is shown once; only its hash is stored. Fragments are not sent to servers.
    return ok(req, { id: invite.id, link: `${ctx.config.origin}/${network}/invite#${token}`, expiresAt: invite.expiresAt });
  });

  app.delete("/workspaces/:id/invitations/:inviteId", async (req) => {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id, ["owner"]);
    const inviteId = uuidParam(req, "inviteId");
    const [revoked] = await db
      .update(schema.invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.invitations.id, inviteId), eq(schema.invitations.workspaceId, row.id), isNull(schema.invitations.acceptedAt)))
      .returning();
    if (!revoked) throw notFound();
    await audit(db, { workspaceId: row.id, network, actor: session.wallet, action: "invitation.revoke", entityType: "invitation", entityId: inviteId, requestId: req.id });
    return ok(req, { revoked: true });
  });

  app.post("/invitations/accept", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const { token } = parse(z.object({ token: z.string().min(20).max(100) }).strict(), req.body);
    const result = await db.transaction(async (tx) => {
      const [invite] = await tx.select().from(schema.invitations).where(eq(schema.invitations.tokenHash, sha256(token))).for("update");
      const [workspace] = invite
        ? await tx.select().from(schema.workspaces).where(and(eq(schema.workspaces.id, invite.workspaceId), eq(schema.workspaces.network, network)))
        : [];
      if (
        !invite ||
        !workspace ||
        invite.acceptedAt ||
        invite.revokedAt ||
        invite.expiresAt.getTime() < Date.now() ||
        (invite.intendedWallet && invite.intendedWallet !== session.wallet)
      ) {
        throw new AppError(404, "invite_invalid", "This invitation is not valid for your wallet. Ask the owner for a new one.");
      }
      await tx.update(schema.invitations).set({ acceptedAt: new Date(), acceptedBy: session.walletId }).where(eq(schema.invitations.id, invite.id));
      await tx
        .insert(schema.memberships)
        .values({ workspaceId: workspace.id, walletId: session.walletId, role: invite.role })
        .onConflictDoUpdate({
          target: [schema.memberships.workspaceId, schema.memberships.walletId],
          set: { status: "active", updatedAt: new Date() },
        });
      await audit(tx, { workspaceId: workspace.id, network, actor: session.wallet, action: "invitation.accept", entityType: "invitation", entityId: invite.id, requestId: req.id });
      return { workspaceId: workspace.id, slug: workspace.slug, role: invite.role as Role };
    });
    return ok(req, result);
  });

  async function changeMember(req: FastifyRequest, remove: boolean) {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id, ["owner"]);
    const walletId = uuidParam(req, "walletId");
    const role = await roleIn(ctx, row.id, walletId);
    if (!role) throw notFound();
    // The only owner can never be demoted or removed; ownership moves by transfer.
    if (role === "owner") throw conflict("A community must keep an owner. Transfer ownership first.", "last_owner");
    if (remove) {
      await db
        .update(schema.memberships)
        .set({ status: "revoked", updatedAt: new Date() })
        .where(and(eq(schema.memberships.workspaceId, row.id), eq(schema.memberships.walletId, walletId)));
    } else {
      parse(z.object({ role: z.literal("moderator") }).strict(), req.body);
    }
    await audit(db, { workspaceId: row.id, network, actor: session.wallet, action: remove ? "member.revoke" : "member.update", entityType: "wallet", entityId: walletId, requestId: req.id });
    return ok(req, { walletId, removed: remove });
  }
  app.patch("/workspaces/:id/members/:walletId", (req) => changeMember(req, false));
  app.delete("/workspaces/:id/members/:walletId", (req) => changeMember(req, true));

  app.post("/workspaces/:id/ownership-transfer", async (req) => {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, row.id, ["owner"]);
    const body = parse(z.object({ newOwner: walletSchema, confirm: z.literal(true) }).strict(), req.body);
    if (body.newOwner === session.wallet) throw conflict("That wallet already owns this community.");
    const transfer = await db.transaction(async (tx) => {
      await tx
        .update(schema.ownershipTransfers)
        .set({ revokedAt: new Date() })
        .where(and(eq(schema.ownershipTransfers.workspaceId, row.id), isNull(schema.ownershipTransfers.acceptedAt), isNull(schema.ownershipTransfers.revokedAt)));
      const [created] = await tx
        .insert(schema.ownershipTransfers)
        .values({ workspaceId: row.id, currentOwner: session.walletId, intendedOwner: body.newOwner, expiresAt: new Date(Date.now() + INVITE_TTL_MS) })
        .returning();
      await audit(tx, { workspaceId: row.id, network, actor: session.wallet, action: "ownership.offer", entityType: "transfer", entityId: created.id, requestId: req.id });
      return created;
    });
    return ok(req, { id: transfer.id, intendedOwner: transfer.intendedOwner, expiresAt: transfer.expiresAt });
  });

  app.delete("/workspaces/:id/ownership-transfer", async (req) => {
    const row = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    await requireRole(ctx, req, row.id, ["owner"]);
    await db
      .update(schema.ownershipTransfers)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.ownershipTransfers.workspaceId, row.id), isNull(schema.ownershipTransfers.acceptedAt), isNull(schema.ownershipTransfers.revokedAt)));
    return ok(req, { cancelled: true });
  });

  app.get("/ownership-transfers", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const rows = await db
      .select({ transfer: schema.ownershipTransfers, workspace: schema.workspaces })
      .from(schema.ownershipTransfers)
      .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.ownershipTransfers.workspaceId))
      .where(
        and(
          eq(schema.workspaces.network, network),
          eq(schema.ownershipTransfers.intendedOwner, session.wallet),
          isNull(schema.ownershipTransfers.acceptedAt),
          isNull(schema.ownershipTransfers.revokedAt),
          gt(schema.ownershipTransfers.expiresAt, new Date()),
        ),
      );
    return ok(req, rows.map((r) => ({ id: r.transfer.id, workspaceId: r.workspace.id, slug: r.workspace.slug, name: r.workspace.name })));
  });

  app.post("/workspaces/:id/ownership-transfer/accept", async (req) => {
    const network = networkOf(req);
    const row = await findWorkspace(ctx, network, (req.params as { id: string }).id);
    const session = await requireSession(ctx, req);
    const { transferId } = parse(z.object({ transferId: z.uuid() }).strict(), req.body);
    await db.transaction(async (tx) => {
      const [transfer] = await tx.select().from(schema.ownershipTransfers).where(eq(schema.ownershipTransfers.id, transferId)).for("update");
      if (
        !transfer ||
        transfer.workspaceId !== row.id ||
        transfer.intendedOwner !== session.wallet ||
        transfer.acceptedAt ||
        transfer.revokedAt ||
        transfer.expiresAt.getTime() < Date.now()
      ) {
        throw forbidden();
      }
      // Demote first: the database allows only one active owner at a time.
      await tx
        .update(schema.memberships)
        .set({ role: "moderator", updatedAt: new Date() })
        .where(and(eq(schema.memberships.workspaceId, row.id), eq(schema.memberships.walletId, transfer.currentOwner)));
      await tx
        .insert(schema.memberships)
        .values({ workspaceId: row.id, walletId: session.walletId, role: "owner" })
        .onConflictDoUpdate({
          target: [schema.memberships.workspaceId, schema.memberships.walletId],
          set: { role: "owner", status: "active", updatedAt: new Date() },
        });
      await tx.update(schema.workspaces).set({ ownerWalletId: session.walletId }).where(eq(schema.workspaces.id, row.id));
      await tx.update(schema.ownershipTransfers).set({ acceptedAt: new Date() }).where(eq(schema.ownershipTransfers.id, transfer.id));
      await audit(tx, { workspaceId: row.id, network, actor: session.wallet, action: "ownership.accept", entityType: "transfer", entityId: transfer.id, requestId: req.id });
    });
    return ok(req, { owner: session.wallet });
  });

  // Follows for workspaces, requests and campaigns, each validated against the network.
  async function follow(req: FastifyRequest, on: boolean) {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const type = (req.params as { type: string }).type;
    const targetId = uuidParam(req, "targetId");
    let exists = false;
    if (type === "workspace") {
      const [r] = await db.select({ id: schema.workspaces.id }).from(schema.workspaces).where(and(eq(schema.workspaces.id, targetId), eq(schema.workspaces.network, network)));
      exists = !!r;
    } else if (type === "request") {
      const [r] = await db
        .select({ id: schema.requests.id })
        .from(schema.requests)
        .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.requests.workspaceId))
        .where(and(eq(schema.requests.id, targetId), eq(schema.workspaces.network, network)));
      exists = !!r;
    } else if (type === "campaign") {
      const [r] = await db
        .select({ id: schema.campaigns.id })
        .from(schema.campaigns)
        .where(and(eq(schema.campaigns.id, targetId), eq(schema.campaigns.network, network), or(eq(schema.campaigns.publication, "published"), eq(schema.campaigns.publication, "quarantined"))));
      exists = !!r;
    }
    if (!exists) throw notFound();
    if (on) {
      await db.insert(schema.follows).values({ walletId: session.walletId, targetType: type, targetId, network }).onConflictDoNothing();
    } else {
      await db
        .delete(schema.follows)
        .where(and(eq(schema.follows.walletId, session.walletId), eq(schema.follows.targetType, type), eq(schema.follows.targetId, targetId)));
    }
    return ok(req, { following: on });
  }
  app.put("/follows/:type/:targetId", (req) => follow(req, true));
  app.delete("/follows/:type/:targetId", (req) => follow(req, false));

  app.get("/follows", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const rows = await db.select().from(schema.follows).where(and(eq(schema.follows.walletId, session.walletId), eq(schema.follows.network, network)));
    const ids = rows.filter((r) => r.targetType === "workspace").map((r) => r.targetId);
    const workspaces = ids.length ? await db.select().from(schema.workspaces).where(inArray(schema.workspaces.id, ids)) : [];
    return ok(req, rows.map((r) => ({ type: r.targetType, id: r.targetId, name: workspaces.find((w) => w.id === r.targetId)?.name ?? null })));
  });
}
