// Devnet starter kits: one per wallet, limited per network address and per day, devnet only,
// and never sent without a signed-in session. No test here reaches a live cluster.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import bs58 from "bs58";
import nacl from "tweetnacl";
import { eq } from "drizzle-orm";
import { sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import { earlierAttempt } from "../../apps/api/src/routes/faucet";
import { Actor, startHarness, type Harness } from "../support/api";

const SECRET = "test-session-secret-0123456789abcdef";
const PROXY = "web-proxy-secret-0123456789abcdef0123";
let enabled: Harness;
let disabled: Harness;

beforeAll(async () => {
  const faucet = nacl.sign.keyPair();
  enabled = await startHarness(inject("databaseUrl"), {
    DEVNET_FAUCET_KEYPAIR_SECRET: bs58.encode(faucet.secretKey),
    STARTER_KIT_PER_IP_DAILY: "2",
    WEB_PROXY_SECRET: PROXY,
  });
  disabled = await startHarness(inject("databaseUrl"));
});
afterAll(async () => {
  await enabled.close();
  await disabled.close();
});

describe("starter kits", () => {
  it("is off without a faucet key, and says so in the config", async () => {
    const actor = await new Actor(disabled).signIn();
    expect((await actor.call("GET", "/config")).data.starterKit).toBeNull();
    const result = await actor.call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(503);
    expect(result.error.code).toBe("starter_kit_unavailable");
  });

  it("advertises the kit amounts when enabled", async () => {
    const config = (await new Actor(enabled).call("GET", "/config")).data;
    expect(config.starterKit).toEqual({ lamports: 50_000_000, collateralRaw: 100_000_000 });
  });

  it("needs a signed-in session", async () => {
    const result = await new Actor(enabled).call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(401);
  });

  it("exists on devnet only", async () => {
    const actor = await new Actor(enabled).signIn();
    const result = await actor.call("POST", "/api/v1/mainnet/faucet/starter-kit");
    expect(result.status).toBe(422);
    expect(result.error.code).toBe("devnet_only");
  });

  it("never sends a second kit to the same wallet", async () => {
    const actor = await new Actor(enabled).signIn();
    await enabled.core.db.insert(schema.starterKits).values({
      network: "devnet",
      wallet: actor.wallet,
      ipHash: "seeded",
      lamports: "50000000",
      collateralRaw: "100000000",
      status: "sent",
      signature: "seeded-signature",
    });
    const result = await actor.call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(200);
    expect(result.data.status).toBe("already_claimed");
    expect(result.data.signature).toBe("seeded-signature");
  });

  it("limits kits per network address", async () => {
    const actor = await new Actor(enabled).signIn();
    const ipHash = sha256(`${SECRET}:${actorIp(actor)}`);
    for (const n of [1, 2]) {
      await enabled.core.db.insert(schema.starterKits).values({ network: "devnet", wallet: `seed-${n}-${actor.wallet}`, ipHash, lamports: "0", collateralRaw: "0", status: "sent" });
    }
    const result = await actor.call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(429);
    expect(result.error.code).toBe("starter_kit_limited");
  });

  it("limits by the visitor's address reported by the web proxy, not the proxy's own", async () => {
    const visitor = "203.0.113.77";
    const ipHash = sha256(`${SECRET}:${visitor}`);
    for (const n of [1, 2]) {
      await enabled.core.db.insert(schema.starterKits).values({ network: "devnet", wallet: `proxy-${n}-${visitor}`, ipHash, lamports: "0", collateralRaw: "0", status: "sent" });
    }
    const viaProxy = { "x-opencall-proxy-secret": PROXY, "x-opencall-client-ip": visitor };
    const same = await new Actor(enabled).signIn();
    expect((await same.call("POST", "/faucet/starter-kit", undefined, viaProxy)).error.code).toBe("starter_kit_limited");
    // Another visitor behind the same proxy address is unaffected.
    const other = await new Actor(enabled).signIn();
    const otherVisit = { ...viaProxy, "x-opencall-client-ip": "203.0.113.78" };
    expect((await other.call("POST", "/faucet/starter-kit", undefined, otherVisit)).error.code).not.toBe("starter_kit_limited");
    // Without the secret, the reported address is ignored and the connection's own is used.
    const forged = await new Actor(enabled).signIn();
    const forgedVisit = { "x-opencall-proxy-secret": "wrong", "x-opencall-client-ip": visitor };
    expect((await forged.call("POST", "/faucet/starter-kit", undefined, forgedVisit)).error.code).not.toBe("starter_kit_limited");
  });

  it("records a failure and allows a retry when the cluster cannot be reached", async () => {
    const actor = await new Actor(enabled).signIn();
    const result = await actor.call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(502);
    expect(result.error.code).toBe("starter_kit_failed");
    const [row] = await enabled.core.db.select().from(schema.starterKits).where(eq(schema.starterKits.wallet, actor.wallet));
    expect(row.status).toBe("failed");
    // A failed kit is not a claimed kit: the next attempt is accepted and tried again.
    expect((await actor.call("POST", "/faucet/starter-kit")).error.code).toBe("starter_kit_failed");
  });
});

describe("an earlier kit transaction", () => {
  // A stand-in cluster: what getSignatureStatuses and getBlockHeight report.
  type Cluster = Parameters<typeof earlierAttempt>[0];
  const cluster = (status: unknown, height = 100): Cluster => ({
    call: ((fn: (c: unknown) => unknown) =>
      Promise.resolve(fn({ getSignatureStatuses: async () => ({ value: [status] }), getBlockHeight: async () => height }))) as Cluster["call"],
  });

  it("counts as sent once confirmed", async () => {
    expect(await earlierAttempt(cluster({ err: null, confirmationStatus: "confirmed" }), "sig", "200")).toBe("landed");
    expect(await earlierAttempt(cluster({ err: null, confirmationStatus: "finalized" }), "sig", "200")).toBe("landed");
  });

  it("is not resent while it could still land", async () => {
    expect(await earlierAttempt(cluster({ err: null, confirmationStatus: "processed" }), "sig", "200")).toBe("undecided");
    expect(await earlierAttempt(cluster(null, 150), "sig", "200")).toBe("undecided");
    expect(await earlierAttempt(cluster(null), "sig", null)).toBe("undecided");
    const down: Cluster = { call: (() => Promise.reject(new Error("rpc down"))) as Cluster["call"] };
    expect(await earlierAttempt(down, "sig", "200")).toBe("undecided");
  });

  it("may be replaced once it failed or its blockhash expired", async () => {
    expect(await earlierAttempt(cluster({ err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" }), "sig", "200")).toBe("dropped");
    expect(await earlierAttempt(cluster(null, 201), "sig", "200")).toBe("dropped");
  });

  it("blocks a resend when the cluster cannot say what happened", async () => {
    const actor = await new Actor(enabled).signIn();
    await enabled.core.db.insert(schema.starterKits).values({
      network: "devnet",
      wallet: actor.wallet,
      ipHash: "seeded",
      lamports: "50000000",
      collateralRaw: "100000000",
      status: "failed",
      signature: "5".repeat(87),
      lastValidBlockHeight: "1000",
    });
    const result = await actor.call("POST", "/faucet/starter-kit");
    expect(result.status).toBe(409);
    expect(result.error.code).toBe("starter_kit_pending");
  });
});

/** The harness gives each actor its own forwarded address (tests/support/api.ts). */
function actorIp(actor: Actor): string {
  return (actor as unknown as { ip: string }).ip;
}
