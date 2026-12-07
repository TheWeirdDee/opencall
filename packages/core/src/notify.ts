// Fan semantic events out to inboxes and webhooks. Delivery never affects chain state.
import { and, eq, inArray, lte } from "drizzle-orm";
import { schema } from "@opencall/db";
import type { Network } from "@opencall/shared";
import { decrypt, type Core } from "./context";
import { postWebhook, type Resolver, type WebhookType } from "./webhooks";

const RETRY_SECS = [60, 300, 1800];

export const EVENT_TITLES: Record<string, string> = {
  "request.submitted": "A new market request is waiting for review",
  "request.decided": "A market request has a decision",
  "campaign.published": "A funding campaign is open",
  "campaign.target_met": "A campaign reached its funding target",
  "campaign.closed": "Commitments closed",
  "campaign.launched": "A market is now trading",
  "campaign.refund_available": "A campaign did not launch: refunds are open",
  "resolution.due": "A market is waiting for resolution",
  "resolution.confirmed": "A market was resolved on-chain",
  "webhook.test": "OpenCall test notification",
};

interface Context {
  workspaceId: string;
  workspaceSlug: string;
  title: string;
  href: string;
  recipients: Set<string>;
}

async function resolveContext(core: Core, event: typeof schema.outbox.$inferSelect): Promise<Context | null> {
  const { db } = core;
  const isRequest = event.eventType.startsWith("request.");
  let workspaceId: string;
  let requestId: string;
  let campaignId: string | null = null;
  let subject: string;
  let authorityWallet: string | null = null;

  if (isRequest) {
    const [request] = await db.select().from(schema.requests).where(eq(schema.requests.id, event.aggregateId));
    if (!request) return null;
    const [revision] = await db
      .select()
      .from(schema.requestRevisions)
      .where(and(eq(schema.requestRevisions.requestId, request.id), eq(schema.requestRevisions.rev, request.revision)));
    workspaceId = request.workspaceId;
    requestId = request.id;
    subject = revision.question;
  } else {
    const [campaign] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, event.aggregateId));
    if (!campaign) return null;
    workspaceId = campaign.workspaceId;
    requestId = campaign.requestId;
    campaignId = campaign.id;
    subject = campaign.question;
    authorityWallet = campaign.authority;
  }
  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId));
  const members = await db
    .select()
    .from(schema.memberships)
    .where(and(eq(schema.memberships.workspaceId, workspaceId), eq(schema.memberships.status, "active")));
  const [request] = await db.select().from(schema.requests).where(eq(schema.requests.id, requestId));
  const followers = async (type: string, id: string) =>
    (await db.select().from(schema.follows).where(and(eq(schema.follows.targetType, type), eq(schema.follows.targetId, id)))).map(
      (f) => f.walletId,
    );

  const recipients = new Set<string>();
  const add = (ids: string[]) => ids.forEach((id) => recipients.add(id));
  switch (event.eventType) {
    case "request.submitted":
      add(members.map((m) => m.walletId));
      break;
    case "request.decided":
      add([request.authorId, ...(await followers("request", requestId))]);
      break;
    case "resolution.due":
      add(members.map((m) => m.walletId));
      break;
    default:
      add(members.map((m) => m.walletId));
      add([request.authorId]);
      add(await followers("request", requestId));
      add(await followers("workspace", workspaceId));
      if (campaignId) add(await followers("campaign", campaignId));
  }
  if (campaignId) {
    // Participants and the authority learn about their own campaign's state.
    const actors = await db
      .selectDistinct({ actor: schema.chainEvents.actor })
      .from(schema.chainEvents)
      .where(eq(schema.chainEvents.campaignId, campaignId));
    const keys = [...actors.map((a) => a.actor), ...(authorityWallet ? [authorityWallet] : [])];
    if (keys.length) {
      const known = await db
        .select({ id: schema.wallets.id })
        .from(schema.wallets)
        .where(and(eq(schema.wallets.network, event.network), inArray(schema.wallets.pubkey, keys)));
      add(known.map((w) => w.id));
    }
  }
  const base = `/${event.network}/c/${workspace.slug}`;
  return {
    workspaceId,
    workspaceSlug: workspace.slug,
    title: `${EVENT_TITLES[event.eventType] ?? event.eventType}: ${subject}`,
    href: campaignId ? `${base}/campaigns/${campaignId}` : `${base}/requests/${requestId}`,
    recipients,
  };
}

export async function processOutbox(core: Core, network: Network): Promise<number> {
  const events = await core.db
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.network, network), eq(schema.outbox.state, "ready")))
    .orderBy(schema.outbox.createdAt)
    .limit(50);
  for (const event of events) {
    const context = await resolveContext(core, event);
    await core.db.transaction(async (db) => {
      if (context) {
        const ids = [...context.recipients];
        const optedOut = ids.length
          ? await db
              .select()
              .from(schema.notificationPreferences)
              .where(
                and(
                  inArray(schema.notificationPreferences.walletId, ids),
                  eq(schema.notificationPreferences.eventType, event.eventType),
                  eq(schema.notificationPreferences.enabled, false),
                ),
              )
          : [];
        const muted = new Set(optedOut.map((p) => p.walletId));
        const rows = ids
          .filter((id) => !muted.has(id))
          .map((walletId) => ({
            eventKey: event.eventKey,
            walletId,
            network: event.network,
            messageKey: event.eventType,
            data: { title: context.title, href: context.href },
          }));
        if (rows.length) await db.insert(schema.notifications).values(rows).onConflictDoNothing();

        const endpoints = await db
          .select()
          .from(schema.webhookEndpoints)
          .where(and(eq(schema.webhookEndpoints.workspaceId, context.workspaceId), eq(schema.webhookEndpoints.active, true)));
        for (const endpoint of endpoints) {
          await db
            .insert(schema.webhookDeliveries)
            .values({
              endpointId: endpoint.id,
              eventKey: event.eventKey,
              payload: {
                version: 1,
                id: event.eventKey,
                type: event.eventType,
                network: event.network,
                title: context.title,
                url: `${core.env.APP_ORIGIN}${context.href}`,
                occurredAt: event.createdAt.toISOString(),
              },
            })
            .onConflictDoNothing();
        }
      }
      await db.update(schema.outbox).set({ state: "done" }).where(eq(schema.outbox.id, event.id));
    });
  }
  return events.length;
}

export function webhookBody(type: WebhookType, payload: Record<string, unknown>, network: string): string {
  if (type !== "discord") return JSON.stringify(payload);
  const label = network === "devnet" ? " [devnet test]" : "";
  return JSON.stringify({
    content: `${String(payload.title)}${label}\n${String(payload.url)}`.slice(0, 1900),
    allowed_mentions: { parse: [] },
  });
}

export async function deliverWebhook(core: Core, deliveryId: string, resolver?: Resolver) {
  const [delivery] = await core.db.select().from(schema.webhookDeliveries).where(eq(schema.webhookDeliveries.id, deliveryId));
  if (!delivery || delivery.state === "delivered") return delivery;
  const [endpoint] = await core.db
    .select()
    .from(schema.webhookEndpoints)
    .where(eq(schema.webhookEndpoints.id, delivery.endpointId));
  let code: number | null = null;
  let error: string | null = null;
  try {
    code = await postWebhook(
      {
        url: decrypt(core.env, endpoint.encryptedUrl),
        type: endpoint.type as WebhookType,
        secret: endpoint.encryptedSecret ? decrypt(core.env, endpoint.encryptedSecret) : null,
        eventId: delivery.eventKey,
        body: webhookBody(endpoint.type as WebhookType, delivery.payload, String(delivery.payload.network)),
      },
      resolver,
    );
    if (code < 200 || code >= 300) error = `receiver answered ${code}`;
  } catch (e) {
    error = (e as Error).message.slice(0, 200);
  }
  const attempts = delivery.attempts + 1;
  const retry = error ? RETRY_SECS[attempts - 1] : undefined;
  const [updated] = await core.db
    .update(schema.webhookDeliveries)
    .set({
      attempts,
      responseCode: code,
      lastError: error,
      // "delivered" only on a verified provider acknowledgement.
      state: !error ? "delivered" : retry ? "queued" : "dead",
      nextAttempt: new Date(Date.now() + (retry ?? 0) * 1000),
      updatedAt: new Date(),
    })
    .where(eq(schema.webhookDeliveries.id, delivery.id))
    .returning();
  return updated;
}

export async function deliverDueWebhooks(core: Core, resolver?: Resolver): Promise<number> {
  const due = await core.db
    .select({ id: schema.webhookDeliveries.id })
    .from(schema.webhookDeliveries)
    .where(and(eq(schema.webhookDeliveries.state, "queued"), lte(schema.webhookDeliveries.nextAttempt, new Date())))
    .limit(25);
  for (const { id } of due) await deliverWebhook(core, id, resolver);
  return due.length;
}
