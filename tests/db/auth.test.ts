// T01: signature login, replay, wrong origin and network, logout and expiry.
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { sha256 } from "@opencall/core";
import { schema } from "@opencall/db";
import { Actor, ORIGIN, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
});
afterAll(() => harness.close());

async function challenge(actor: Actor) {
  return (await actor.call("POST", "/auth/challenge", { wallet: actor.wallet, origin: ORIGIN })).data;
}

describe("wallet sessions", () => {
  it("signs in with a real signature and issues a protected cookie", async () => {
    const actor = new Actor(harness);
    const c = await challenge(actor);
    expect(c.message).toContain(`Origin: ${ORIGIN}`);
    expect(c.message).toContain("Network: devnet");
    const result = await actor.call("POST", "/auth/verify", { challengeId: c.challengeId, wallet: actor.wallet, signature: actor.sign(c.message) });
    expect(result.status).toBe(200);
    const cookie = String(result.headers["set-cookie"]);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("consumes a challenge once", async () => {
    const actor = new Actor(harness);
    const c = await challenge(actor);
    const body = { challengeId: c.challengeId, wallet: actor.wallet, signature: actor.sign(c.message) };
    expect((await actor.call("POST", "/auth/verify", body)).status).toBe(200);
    const replay = await actor.call("POST", "/auth/verify", body);
    expect(replay.status).toBe(401);
  });

  it("rejects another wallet's signature, a foreign origin and an expired challenge", async () => {
    const actor = new Actor(harness);
    const other = new Actor(harness);
    const c = await challenge(actor);
    expect((await actor.call("POST", "/auth/verify", { challengeId: c.challengeId, wallet: actor.wallet, signature: other.sign(c.message) })).status).toBe(401);
    expect((await actor.call("POST", "/auth/challenge", { wallet: actor.wallet, origin: "https://evil.example" })).status).toBe(403);
    expect((await actor.call("POST", "/auth/challenge", { wallet: actor.wallet, origin: ORIGIN }, { origin: "https://evil.example" })).status).toBe(403);

    const late = await challenge(actor);
    await harness.core.db.update(schema.authChallenges).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.authChallenges.id, late.challengeId));
    expect((await actor.call("POST", "/auth/verify", { challengeId: late.challengeId, wallet: actor.wallet, signature: actor.sign(late.message) })).status).toBe(401);
  });

  it("does not accept a devnet challenge or session on mainnet", async () => {
    const actor = new Actor(harness);
    const c = await challenge(actor);
    const crossed = await actor.call("POST", "/api/v1/mainnet/auth/verify", { challengeId: c.challengeId, wallet: actor.wallet, signature: actor.sign(c.message) });
    expect(crossed.status).toBe(401);
    await actor.signIn();
    expect((await actor.call("GET", "/me")).status).toBe(200);
    expect((await actor.call("GET", "/api/v1/mainnet/me")).status).toBe(401);
  });

  it("requires the CSRF token and origin for writes", async () => {
    const actor = await new Actor(harness).signIn();
    expect((await actor.call("PATCH", "/me", { displayName: "A" }, { "x-csrf-token": "wrong" })).status).toBe(403);
    expect((await actor.call("PATCH", "/me", { displayName: "A" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await actor.call("PATCH", "/me", { displayName: "A" })).status).toBe(200);
  });

  it("ends a session on logout, account switch and idle expiry", async () => {
    const actor = await new Actor(harness).signIn();
    const cookie = actor.cookie;
    expect((await actor.call("POST", "/auth/logout")).status).toBe(200);
    expect((await actor.call("GET", "/me", undefined, { cookie })).status).toBe(401);

    await actor.signIn();
    const first = actor.cookie;
    await actor.signIn();
    expect((await actor.call("GET", "/me", undefined, { cookie: first })).status).toBe(401);

    // Age only this test's own session: other files share the database.
    await harness.core.db
      .update(schema.sessions)
      .set({ lastSeen: new Date(Date.now() - 31 * 60_000) })
      .where(eq(schema.sessions.tokenHash, sha256(actor.cookie.split("=")[1])));
    expect((await actor.call("GET", "/me")).status).toBe(401);
  });
});
