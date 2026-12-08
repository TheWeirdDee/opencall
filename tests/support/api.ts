// Drives the real API in-process: real database, real signatures, real sessions.
// Only the Solana clock is substituted, and only in these isolated tests.
import { schema } from "@opencall/db";
import { randomUUID } from "node:crypto";
import bs58 from "bs58";
import nacl from "tweetnacl";

import { createCore, type Core } from "@opencall/core";
import { buildApp } from "../../apps/api/src/app";
import { loadApiConfig } from "../../apps/api/src/config";

export const ORIGIN = "http://localhost:3000";

export interface Harness {
  app: Awaited<ReturnType<typeof buildApp>>;
  core: Core;
  close: () => Promise<void>;
}

export async function startHarness(databaseUrl: string, overrides: Record<string, string> = {}): Promise<Harness> {
  const config = loadApiConfig({
    NODE_ENV: "test",
    DATABASE_URL: databaseUrl,
    APP_ORIGIN: ORIGIN,
    SESSION_SECRET: "test-session-secret-0123456789abcdef",
    ENCRYPTION_KEY: "11".repeat(32),
    // Unroutable on purpose: database tests must not depend on a live cluster.
    DEVNET_RPC_PRIMARY: "http://127.0.0.1:1",
    LOG_LEVEL: "silent",
    ...overrides,
  });
  const core = createCore(config.env, "test");
  // Explicit fixture approval: tests never approve a live-chain deployment.
  const protocol = core.protocol("devnet");
  protocol.verifyDeployment = async () => ({ programOwner: "fixture-loader", programDeploySlot: "100", decimals: 6 });
  await core.db.insert(schema.programApprovals).values({ network: "devnet", programId: protocol.programId.toBase58(), programOwner: "fixture-loader", deploymentSlot: "100", approvedBy: "test-harness", reason: "Controlled database test fixture" }).onConflictDoNothing();
  const app = await buildApp(core, config);
  return {
    app,
    core,
    close: async () => {
      await app.close();
      await core.close();
    },
  };
}

/** Give the clock a fixed source so brief scheduling can be tested without a cluster. */
export function useClock(core: Core, now: () => number = () => Math.floor(Date.now() / 1000)) {
  const protocol = core.protocol("devnet");
  protocol.readClock = async () => ({ slot: 1000, unixTimestamp: now() });
}

let address = 0;

export class Actor {
  readonly keys = nacl.sign.keyPair();
  readonly wallet = bs58.encode(this.keys.publicKey);
  private readonly ip = `10.0.${Math.floor(++address / 250)}.${address % 250}`;
  cookie = "";
  csrf = "";

  constructor(private readonly harness: Harness) {}

  sign(message: string): string {
    return bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), this.keys.secretKey));
  }

  async call(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await this.harness.app.inject({
      method,
      url: url.startsWith("/api") ? url : `/api/v1/devnet${url}`,
      headers: {
        origin: ORIGIN,
        "x-forwarded-for": this.ip,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.csrf ? { "x-csrf-token": this.csrf } : {}),
        ...(method === "POST" && url.includes("/operations/prepare") ? { "idempotency-key": randomUUID() } : {}),
        ...headers,
      },
      payload: body as object | undefined,
    });
    const json = response.headers["content-type"]?.toString().includes("json") ? response.json() : null;
    return { status: response.statusCode, data: json?.data, meta: json?.meta, error: json?.error, text: response.body, headers: response.headers };
  }

  async signIn(): Promise<this> {
    const challenge = await this.call("POST", "/auth/challenge", { wallet: this.wallet, origin: ORIGIN });
    const verified = await this.call("POST", "/auth/verify", {
      challengeId: challenge.data.challengeId,
      wallet: this.wallet,
      signature: this.sign(challenge.data.message),
    });
    if (verified.status !== 200) throw new Error(`sign-in failed: ${verified.text}`);
    this.cookie = String(verified.headers["set-cookie"]).split(";")[0];
    this.csrf = verified.data.csrfToken;
    return this;
  }
}

export const slug = () => `team-${randomUUID().slice(0, 8)}`;

export const requestFields = (question = "Will the example project ship version 2 before the deadline?") => ({
  question,
  context: "Fixture used by automated tests only.",
  category: "technology" as const,
  sources: ["https://example.org/releases"],
  excerpt: "",
  proposedYes: "A version 2 release is published before the cutoff.",
  proposedNo: "No version 2 release is published before the cutoff.",
  eventCutoff: new Date(Date.now() + 3 * 86_400_000).toISOString(),
});

/** A community with one approved request, ready for a campaign draft. */
export async function communityWithRequest(harness: Harness) {
  const owner = await new Actor(harness).signIn();
  const member = await new Actor(harness).signIn();
  const workspace = (await owner.call("POST", "/workspaces", { name: "Test community", slug: slug() })).data;
  const request = (await member.call("POST", `/workspaces/${workspace.id}/requests`, requestFields())).data;
  await owner.call("POST", `/requests/${request.id}/decision`, { decision: "approve", revision: 1, reason: "Clear rules" });
  return { owner, member, workspace, request };
}
