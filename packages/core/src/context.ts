import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import pino, { type Logger } from "pino";
import { createDb, schema, type Db, type Tx } from "@opencall/db";
import { Protocol } from "@opencall/pm-amm";
import { NETWORK_NAMES, type Network } from "@opencall/shared";
import { collateralMint, rpcUrls, type BaseEnv } from "./env";

export interface Core {
  db: Db;
  env: BaseEnv;
  log: Logger;
  protocol: (network: Network) => Protocol;
  releaseSha: string;
  close: () => Promise<void>;
}

export function createLogger(level: string, service: string): Logger {
  return pino({
    level,
    base: { service },
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        "*.secret",
        "*.signedTx",
        "*.signedTransaction",
        "*.url",
        "*.token",
      ],
      censor: "[redacted]",
    },
  });
}

export function createCore(env: BaseEnv, service: string, poolSize = 10): Core {
  const { db, pool } = createDb(env.DATABASE_URL, poolSize);
  const protocols = new Map<Network, Protocol>(
    NETWORK_NAMES.map((network) => [
      network,
      new Protocol({
        network,
        rpcUrls: rpcUrls(env, network),
        collateralMint: collateralMint(env, network),
        collateralSymbol: network === "devnet" ? env.DEVNET_COLLATERAL_SYMBOL : undefined,
      }),
    ]),
  );
  return {
    db,
    env,
    log: createLogger(env.LOG_LEVEL, service),
    protocol: (network) => protocols.get(network)!,
    releaseSha: env.RELEASE_SHA ?? env.RAILWAY_GIT_COMMIT_SHA ?? "development",
    close: () => pool.end(),
  };
}

export const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

/** AES-256-GCM for webhook destinations and signing secrets at rest. */
export function encrypt(env: BaseEnv, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(env.ENCRYPTION_KEY, "hex"), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

export function decrypt(env: BaseEnv, packed: string): string {
  const [iv, tag, body] = packed.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(env.ENCRYPTION_KEY, "hex"), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
}

export async function audit(
  db: Db | Tx,
  entry: {
    workspaceId?: string | null;
    network: string;
    actor: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string | null;
    details?: Record<string, unknown>;
    requestId?: string;
  },
): Promise<void> {
  await db.insert(schema.auditEvents).values(entry);
}

/** Record a semantic event once. Consumers fan it out to inboxes and webhooks. */
export async function emit(
  db: Db | Tx,
  event: { key: string; network: string; type: string; aggregateId: string; payload?: Record<string, unknown> },
): Promise<void> {
  await db
    .insert(schema.outbox)
    .values({
      eventKey: event.key,
      network: event.network,
      eventType: event.type,
      aggregateId: event.aggregateId,
      payload: event.payload ?? {},
    })
    .onConflictDoNothing();
}

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public retryable = false,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const notFound = () => new AppError(404, "not_found", "This page could not be found.");
export const forbidden = () => new AppError(403, "forbidden", "You do not have permission to do this in this community.");
export const conflict = (message: string, code = "conflict") => new AppError(409, code, message);
export const invalidState = (message: string, code = "invalid_state") => new AppError(422, code, message);
export const unavailable = (message = "Solana data is temporarily unavailable. Your funds remain subject to the on-chain program.") =>
  new AppError(503, "unavailable", message, undefined, true);
