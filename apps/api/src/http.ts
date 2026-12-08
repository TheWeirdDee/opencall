// Request helpers: response envelope, session, CSRF/origin checks and role authorization.
import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, getTableName, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import { AppError, forbidden, notFound, sha256, type Core } from "@opencall/core";
import { schema } from "@opencall/db";
import { isNetwork, type Network, type Role } from "@opencall/shared";
import type { ApiConfig } from "./config";

export const IDLE_TIMEOUT_MS = 30 * 60_000;
export const SESSION_TTL_MS = 24 * 60 * 60_000;

export interface AppContext {
  core: Core;
  config: ApiConfig;
}

export interface Session {
  id: string;
  walletId: string;
  wallet: string;
  displayName: string | null;
  csrfToken: string;
}

export const cookieName = (network: Network) => `oc_session_${network}`;

export const PROXY_SECRET_HEADER = "x-opencall-proxy-secret";
export const CLIENT_IP_HEADER = "x-opencall-client-ip";

/** True when the request carries the web app's proxy secret. */
export function fromWebProxy(config: ApiConfig, req: FastifyRequest): boolean {
  const expected = config.env.WEB_PROXY_SECRET;
  const given = req.headers[PROXY_SECRET_HEADER];
  if (!expected || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The visitor's address. Browser requests reach the API through the web app's proxy, so the
 * address the API sees is the web host's; the proxy reports the visitor's under a shared secret.
 * The web app's own server-side reads carry the secret without an address and are keyed apart.
 */
export function clientIp(config: ApiConfig, req: FastifyRequest): string {
  if (!fromWebProxy(config, req)) return req.ip;
  const forwarded = req.headers[CLIENT_IP_HEADER];
  if (typeof forwarded === "string" && isIP(forwarded.trim())) return forwarded.trim();
  return "web-server";
}

export function networkOf(req: FastifyRequest): Network {
  const network = (req.params as { network?: string }).network;
  if (!isNetwork(network)) throw new AppError(400, "invalid_network", "Unknown network.");
  return network;
}

export function ok(req: FastifyRequest, data: unknown, meta: Record<string, unknown> = {}) {
  return {
    data,
    meta: { requestId: req.id, network: (req.params as { network?: string }).network, asOf: new Date().toISOString(), ...meta },
  };
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    throw new AppError(400, "invalid_input", details[0]?.message ?? "Check the highlighted fields.", details);
  }
  return result.data;
}

export const uuidParam = (req: FastifyRequest, name = "id"): string => {
  const value = (req.params as Record<string, string>)[name];
  if (!z.uuid().safeParse(value).success) throw notFound();
  return value;
};

export async function optionalSession(ctx: AppContext, req: FastifyRequest): Promise<Session | null> {
  const network = networkOf(req);
  const token = req.cookies?.[cookieName(network)];
  if (!token) return null;
  const [row] = await ctx.core.db
    .select({ session: schema.sessions, wallet: schema.wallets })
    .from(schema.sessions)
    .innerJoin(schema.wallets, eq(schema.wallets.id, schema.sessions.walletId))
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), eq(schema.wallets.network, network)));
  if (!row || row.session.revokedAt) return null;
  const now = Date.now();
  if (row.session.expiresAt.getTime() <= now || now - row.session.lastSeen.getTime() > IDLE_TIMEOUT_MS) return null;
  if (now - row.session.lastSeen.getTime() > 60_000) {
    await ctx.core.db.update(schema.sessions).set({ lastSeen: new Date() }).where(eq(schema.sessions.id, row.session.id));
  }
  return {
    id: row.session.id,
    walletId: row.wallet.id,
    wallet: row.wallet.pubkey,
    displayName: row.wallet.displayName,
    csrfToken: row.session.csrfToken,
  };
}

export function assertOrigin(ctx: AppContext, req: FastifyRequest): void {
  const origin = req.headers.origin;
  if (origin !== ctx.config.origin) throw new AppError(403, "bad_origin", "This request came from an unexpected origin.");
}

/** Authenticated request. Unsafe methods also require the origin and CSRF token. */
export async function requireSession(ctx: AppContext, req: FastifyRequest): Promise<Session> {
  const session = await optionalSession(ctx, req);
  if (!session) throw new AppError(401, "unauthenticated", "Connect a wallet to continue.");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    assertOrigin(ctx, req);
    if (req.headers["x-csrf-token"] !== session.csrfToken) {
      throw new AppError(403, "csrf", "Your session changed. Reload and try again.");
    }
  }
  return session;
}

export async function roleIn(ctx: AppContext, workspaceId: string, walletId: string | undefined): Promise<Role | null> {
  if (!walletId) return null;
  const [row] = await ctx.core.db
    .select()
    .from(schema.memberships)
    .where(
      and(
        eq(schema.memberships.workspaceId, workspaceId),
        eq(schema.memberships.walletId, walletId),
        eq(schema.memberships.status, "active"),
      ),
    );
  return (row?.role as Role) ?? null;
}

export async function requireRole(
  ctx: AppContext,
  req: FastifyRequest,
  workspaceId: string,
  roles: Role[] = ["owner", "moderator"],
): Promise<Session & { role: Role }> {
  const session = await requireSession(ctx, req);
  const role = await roleIn(ctx, workspaceId, session.walletId);
  if (!role || !roles.includes(role)) throw forbidden();
  return { ...session, role };
}

/** Resolve a workspace by id, slug or a previous slug, scoped to the network. */
export async function findWorkspace(ctx: AppContext, network: Network, idOrSlug: string) {
  const { db } = ctx.core;
  const isId = z.uuid().safeParse(idOrSlug).success;
  let [row] = await db
    .select()
    .from(schema.workspaces)
    .where(
      and(
        eq(schema.workspaces.network, network),
        isId ? eq(schema.workspaces.id, idOrSlug) : eq(schema.workspaces.slug, idOrSlug),
      ),
    );
  if (!row && !isId) {
    const [alias] = await db
      .select()
      .from(schema.workspaceSlugAliases)
      .where(and(eq(schema.workspaceSlugAliases.network, network), eq(schema.workspaceSlugAliases.slug, idOrSlug)));
    if (alias) [row] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, alias.workspaceId));
  }
  if (!row) throw notFound();
  return row;
}

export function isPlatformOperator(ctx: AppContext, wallet: string): boolean {
  return ctx.config.opsWallets.includes(wallet);
}

export function idempotencyKey(req: FastifyRequest): string {
  const key = req.headers["idempotency-key"];
  if (typeof key !== "string" || !z.uuid().safeParse(key).success) {
    throw new AppError(400, "idempotency_key", "A UUID Idempotency-Key header is required.");
  }
  return key;
}

export function csv(reply: FastifyReply, filename: string, body: string) {
  return reply
    .header("content-type", "text/csv; charset=utf-8")
    .header("content-disposition", `attachment; filename="${filename}"`)
    .header("cache-control", "no-store")
    .send(body);
}

/**
 * Keyset pagination. The cursor is the id of the last row on the previous page; rows that sort
 * after it on (key, id) descending come next. The comparison runs in the database, so rows that
 * share a key (the same slot, or timestamps with microsecond precision) are neither skipped nor
 * repeated. List queries using this must order by key desc, id desc.
 */
export const cursorParam = z.uuid().optional();
export function afterCursor(table: PgTable, key: AnyColumn, id: AnyColumn, cursor: string | undefined): SQL | undefined {
  if (!cursor) return undefined;
  const t = sql.identifier(getTableName(table));
  const k = sql.identifier(key.name);
  const i = sql.identifier(id.name);
  return sql`(${key}, ${id}) < (select c.${k}, c.${i} from ${t} c where c.${i} = ${cursor})`;
}
