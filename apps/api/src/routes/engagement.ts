// Inbox, preferences, webhooks, uploads and the invalidation event stream.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import {
  AppError,
  audit,
  deliverWebhook,
  encrypt,
  forbidden,
  invalidState,
  notFound,
  parseWebhookUrl,
  randomToken,
  resolvePublic,
} from "@opencall/core";
import { schema } from "@opencall/db";
import { NOTIFICATION_EVENTS } from "@opencall/shared";
import {
  assertOrigin,
  findWorkspace,
  networkOf,
  ok,
  parse,
  requireRole,
  requireSession,
  uuidParam,
  type AppContext,
} from "../http";
import type { ObjectStore } from "../storage";

const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const LOGO_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
const SHARP_FORMATS = ["png", "jpeg", "webp"];

export function engagementRoutes(app: FastifyInstance, ctx: AppContext, store: ObjectStore) {
  const { db } = ctx.core;

  app.get("/notifications", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const mine = and(eq(schema.notifications.walletId, session.walletId), eq(schema.notifications.network, network));
    const rows = await db.select().from(schema.notifications).where(mine).orderBy(desc(schema.notifications.createdAt)).limit(100);
    const [unread] = await db.select({ n: count() }).from(schema.notifications).where(and(mine, isNull(schema.notifications.readAt)));
    return ok(req, {
      unread: unread.n,
      items: rows.map((r) => ({
        id: r.id,
        messageKey: r.messageKey,
        title: String(r.data.title ?? r.messageKey),
        href: typeof r.data.href === "string" ? r.data.href : null,
        createdAt: r.createdAt.toISOString(),
        readAt: r.readAt?.toISOString() ?? null,
      })),
    });
  });

  app.patch("/notifications", async (req) => {
    const network = networkOf(req);
    const session = await requireSession(ctx, req);
    const body = parse(z.object({ ids: z.array(z.uuid()).max(100).optional(), all: z.boolean().optional() }).strict(), req.body);
    if (!body.all && !body.ids?.length) return ok(req, { marked: 0 });
    // Marking read is idempotent: already-read rows are left untouched.
    const rows = await db
      .update(schema.notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(schema.notifications.walletId, session.walletId),
          eq(schema.notifications.network, network),
          isNull(schema.notifications.readAt),
          body.all ? undefined : inArray(schema.notifications.id, body.ids!),
        ),
      )
      .returning();
    return ok(req, { marked: rows.length });
  });

  async function preferences(walletId: string) {
    const rows = await db.select().from(schema.notificationPreferences).where(eq(schema.notificationPreferences.walletId, walletId));
    return NOTIFICATION_EVENTS.map((eventType) => ({
      eventType,
      enabled: rows.find((r) => r.eventType === eventType)?.enabled ?? true,
    }));
  }

  app.get("/notification-preferences", async (req) => {
    const session = await requireSession(ctx, req);
    return ok(req, await preferences(session.walletId));
  });

  app.patch("/notification-preferences", async (req) => {
    const session = await requireSession(ctx, req);
    const body = parse(z.object({ eventType: z.enum(NOTIFICATION_EVENTS), enabled: z.boolean() }).strict(), req.body);
    await db
      .insert(schema.notificationPreferences)
      .values({ walletId: session.walletId, ...body })
      .onConflictDoUpdate({
        target: [schema.notificationPreferences.walletId, schema.notificationPreferences.eventType],
        set: { enabled: body.enabled },
      });
    return ok(req, await preferences(session.walletId));
  });

  // Webhooks. Destinations are encrypted at rest and only ever shown masked.
  async function ownerWorkspace(req: FastifyRequest) {
    const workspace = await findWorkspace(ctx, networkOf(req), (req.params as { id: string }).id);
    const session = await requireRole(ctx, req, workspace.id, ["owner"]);
    return { workspace, session };
  }

  app.get("/workspaces/:id/webhooks", async (req) => {
    const { workspace } = await ownerWorkspace(req);
    const endpoints = await db.select().from(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.workspaceId, workspace.id));
    const deliveries = endpoints.length
      ? await db
          .select()
          .from(schema.webhookDeliveries)
          .where(inArray(schema.webhookDeliveries.endpointId, endpoints.map((e) => e.id)))
          .orderBy(desc(schema.webhookDeliveries.createdAt))
          .limit(100)
      : [];
    return ok(
      req,
      endpoints.map((e) => ({
        id: e.id,
        type: e.type,
        maskedUrl: e.maskedUrl,
        active: e.active,
        createdAt: e.createdAt.toISOString(),
        deliveries: deliveries
          .filter((d) => d.endpointId === e.id)
          .slice(0, 10)
          .map((d) => ({
            id: d.id,
            eventType: String(d.payload.type ?? ""),
            state: d.state,
            attempts: d.attempts,
            responseCode: d.responseCode,
            lastError: d.lastError,
            updatedAt: d.updatedAt.toISOString(),
          })),
      })),
    );
  });

  app.post("/workspaces/:id/webhooks", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const { workspace, session } = await ownerWorkspace(req);
    const body = parse(z.object({ type: z.enum(["discord", "generic"]), url: z.string().max(500) }).strict(), req.body);
    const existing = await db.select().from(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.workspaceId, workspace.id));
    if (existing.length >= 5) throw invalidState("A community can have at most five destinations.", "limit");
    let url: URL;
    try {
      url = parseWebhookUrl(body.url, body.type);
      await resolvePublic(url.hostname);
    } catch (error) {
      throw new AppError(400, "invalid_webhook", (error as Error).message);
    }
    const secret = body.type === "generic" ? randomToken(32) : null;
    const [row] = await db
      .insert(schema.webhookEndpoints)
      .values({
        workspaceId: workspace.id,
        type: body.type,
        encryptedUrl: encrypt(ctx.core.env, body.url),
        encryptedSecret: secret ? encrypt(ctx.core.env, secret) : null,
        maskedUrl: `${url.origin}/…${body.url.slice(-4)}`,
        createdBy: session.walletId,
      })
      .returning();
    await audit(db, { workspaceId: workspace.id, network: workspace.network, actor: session.wallet, action: "webhook.create", entityType: "webhook", entityId: row.id, requestId: req.id });
    // The signing secret is returned once and never again.
    return ok(req, { id: row.id, maskedUrl: row.maskedUrl, signingSecret: secret });
  });

  async function endpointOf(req: FastifyRequest, workspaceId: string) {
    const id = uuidParam(req, "webhookId");
    const [row] = await db
      .select()
      .from(schema.webhookEndpoints)
      .where(and(eq(schema.webhookEndpoints.id, id), eq(schema.webhookEndpoints.workspaceId, workspaceId)));
    if (!row) throw notFound();
    return row;
  }

  app.delete("/workspaces/:id/webhooks/:webhookId", async (req) => {
    const { workspace, session } = await ownerWorkspace(req);
    const endpoint = await endpointOf(req, workspace.id);
    await db.delete(schema.webhookEndpoints).where(eq(schema.webhookEndpoints.id, endpoint.id));
    await audit(db, { workspaceId: workspace.id, network: workspace.network, actor: session.wallet, action: "webhook.delete", entityType: "webhook", entityId: endpoint.id, requestId: req.id });
    return ok(req, { deleted: true });
  });

  app.post("/workspaces/:id/webhooks/:webhookId/test", { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (req) => {
    const { workspace } = await ownerWorkspace(req);
    const endpoint = await endpointOf(req, workspace.id);
    const eventKey = `webhook.test:${randomToken(12)}`;
    const [delivery] = await db
      .insert(schema.webhookDeliveries)
      .values({
        endpointId: endpoint.id,
        eventKey,
        // Held back from the worker while this request delivers it.
        nextAttempt: new Date(Date.now() + 60_000),
        payload: {
          version: 1,
          id: eventKey,
          type: "webhook.test",
          network: workspace.network,
          title: `OpenCall test notification for ${workspace.name}`,
          url: `${ctx.config.origin}/${workspace.network}/c/${workspace.slug}`,
          occurredAt: new Date().toISOString(),
        },
      })
      .returning();
    const result = await deliverWebhook(ctx.core, delivery.id);
    return ok(req, {
      deliveryId: delivery.id,
      state: result?.state,
      responseCode: result?.responseCode ?? null,
      error: result?.lastError ?? null,
    });
  });

  // Logo uploads: short-lived signed target, then magic-byte check and re-encode.
  const sign = (value: string) => createHmac("sha256", ctx.config.env.SESSION_SECRET).update(value).digest("hex");

  app.post("/uploads/presign", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const network = networkOf(req);
    const body = parse(
      z
        .object({
          workspaceId: z.uuid(),
          kind: z.literal("logo"),
          size: z.number().int().positive().max(MAX_LOGO_BYTES, "Use an image of 2 MB or less."),
          mime: z.enum(LOGO_TYPES, "Use a PNG, JPEG or WebP image."),
        })
        .strict(),
      req.body,
    );
    const workspace = await findWorkspace(ctx, network, body.workspaceId);
    const session = await requireRole(ctx, req, workspace.id, ["owner"]);
    const uploadId = randomToken(18);
    const expires = Date.now() + 5 * 60_000;
    const token = `${expires}.${sign(`${uploadId}:${workspace.id}:${session.walletId}:${expires}`)}`;
    return ok(req, {
      uploadId,
      uploadUrl: `/api/v1/${network}/uploads/${uploadId}/content?workspaceId=${workspace.id}&token=${token}`,
      expiresAt: new Date(expires).toISOString(),
    });
  });

  app.put("/uploads/:uploadId/content", { bodyLimit: MAX_LOGO_BYTES }, async (req) => {
    assertOrigin(ctx, req);
    const session = await requireSession(ctx, req);
    const { uploadId } = req.params as { uploadId: string };
    const query = parse(z.object({ workspaceId: z.uuid(), token: z.string().max(200) }), req.query);
    const [expires, mac] = query.token.split(".");
    const expected = sign(`${uploadId}:${query.workspaceId}:${session.walletId}:${expires}`);
    if (!mac || mac.length !== expected.length || !timingSafeEqual(Buffer.from(mac), Buffer.from(expected)) || Number(expires) < Date.now()) {
      throw forbidden();
    }
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new AppError(400, "empty_upload", "The file was empty.");
    await store.put(`pending/${uploadId}`, req.body, "application/octet-stream");
    return ok(req, { received: req.body.length });
  });

  app.post("/uploads/complete", async (req) => {
    const network = networkOf(req);
    const body = parse(z.object({ workspaceId: z.uuid(), uploadId: z.string().regex(/^[\w-]{10,40}$/) }).strict(), req.body);
    const workspace = await findWorkspace(ctx, network, body.workspaceId);
    const session = await requireRole(ctx, req, workspace.id, ["owner"]);
    const pending = await store.get(`pending/${body.uploadId}`);
    if (!pending) throw notFound();
    let output: Buffer;
    try {
      const image = sharp(pending.bytes, { limitInputPixels: 40_000_000, failOn: "error" });
      const metadata = await image.metadata();
      if (!metadata.format || !SHARP_FORMATS.includes(metadata.format)) throw new Error("unsupported");
      // Re-encoding drops metadata and anything appended to the original file.
      output = await image.rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
    } catch {
      throw new AppError(400, "invalid_image", "Use a PNG, JPEG or WebP image.");
    }
    const key = `${workspace.id}-${randomToken(12)}.webp`;
    await store.put(key, output, "image/webp");
    await store.put(`pending/${body.uploadId}`, Buffer.alloc(0), "application/octet-stream");
    await db.insert(schema.uploads).values({ key, workspaceId: workspace.id, contentType: "image/webp", size: output.length, createdBy: session.walletId });
    return ok(req, { key, url: `/api/v1/${network}/media/${key}` });
  });

  app.get("/media/:key", async (req, reply) => {
    const { key } = req.params as { key: string };
    if (!/^[\w-]+\.webp$/.test(key)) throw notFound();
    const [upload] = await db.select().from(schema.uploads).where(eq(schema.uploads.key, key));
    const object = upload ? await store.get(key) : null;
    if (!object) throw notFound();
    return reply
      .header("content-type", "image/webp")
      .header("cache-control", "public, max-age=31536000, immutable")
      .header("cross-origin-resource-policy", "cross-origin")
      .send(object.bytes);
  });

  // Server-sent invalidation hints. Clients refetch; this stream is never financial truth.
  let streams = 0;
  app.get("/events", async (req, reply) => {
    const network = networkOf(req);
    const { campaignId } = parse(z.object({ campaignId: z.uuid() }), req.query);
    const [campaign] = await db
      .select()
      .from(schema.campaigns)
      .where(and(eq(schema.campaigns.id, campaignId), eq(schema.campaigns.network, network)));
    if (!campaign || !["published", "quarantined"].includes(campaign.publication)) throw notFound();
    if (streams >= 200) throw new AppError(503, "busy", "Live updates are busy. The page will poll instead.", undefined, true);
    streams++;
    reply.hijack();
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    let last = "";
    const tick = async () => {
      const [row] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaignId));
      const cursor = `${row.lifecycle}:${row.publication}:${row.lastSlot ?? 0}`;
      const changed = cursor !== last;
      last = cursor;
      reply.raw.write(changed ? `id: ${cursor}\nevent: invalidate\ndata: {"campaignId":"${campaignId}"}\n\n` : ": heartbeat\n\n");
    };
    await tick();
    const timer = setInterval(() => void tick().catch(() => {}), 5_000);
    const stop = () => {
      clearInterval(timer);
      reply.raw.end();
    };
    // Recycle connections so a dead proxy cannot hold them forever.
    const limit = setTimeout(stop, 5 * 60_000);
    req.raw.on("close", () => {
      streams--;
      clearInterval(timer);
      clearTimeout(limit);
    });
  });
}
