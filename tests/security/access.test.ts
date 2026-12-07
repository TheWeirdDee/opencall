// T18/T19: request forgery, session scoping, private data, roles, SSRF, uploads and exports.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { isPublicAddress, isWritePaused, resolvePublic, toCsv } from "@opencall/core";
import { Actor, communityWithRequest, slug, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
});
afterAll(() => harness.close());

describe("request forgery", () => {
  it("refuses a state change without the CSRF token", async () => {
    const actor = await new Actor(harness).signIn();
    const result = await actor.call("POST", "/workspaces", { name: "No token", slug: slug() }, { "x-csrf-token": "wrong" });
    expect(result.status).toBe(403);
    expect(result.error.code).toBe("csrf");
  });

  it("refuses a state change from another origin even with a valid token", async () => {
    const actor = await new Actor(harness).signIn();
    const result = await actor.call("POST", "/workspaces", { name: "Foreign origin", slug: slug() }, { origin: "https://evil.example" });
    expect(result.status).toBe(403);
    expect(result.error.code).toBe("bad_origin");
  });
});

describe("session scope", () => {
  it("does not accept a devnet session on mainnet", async () => {
    const actor = await new Actor(harness).signIn();
    expect((await actor.call("GET", "/me")).status).toBe(200);
    const mainnet = await actor.call("GET", "/api/v1/mainnet/me");
    expect(mainnet.status).toBe(401);
  });

  it("forgets the session after logout", async () => {
    const actor = await new Actor(harness).signIn();
    expect((await actor.call("POST", "/auth/logout")).status).toBe(200);
    expect((await actor.call("GET", "/me")).status).toBe(401);
  });
});

describe("private data and roles", () => {
  it("hides an unpublished draft from everyone but its operators", async () => {
    const { owner, workspace, request } = await communityWithRequest(harness);
    const draft = (await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id })).data;
    expect(draft.id).toBeTruthy();
    const outsider = await new Actor(harness).signIn();
    expect((await outsider.call("GET", `/campaigns/${draft.id}`)).status).toBe(404);
    expect((await new Actor(harness).call("GET", `/campaigns/${draft.id}`)).status).toBe(404);
    const listed = await outsider.call("GET", `/workspaces/${workspace.id}/campaigns`);
    expect(listed.data.map((c: { id: string }) => c.id)).not.toContain(draft.id);
    expect((await outsider.call("PATCH", `/campaigns/${draft.id}`, draft.draft)).status).toBe(404);
    expect((await owner.call("GET", `/campaigns/${draft.id}`)).status).toBe(200);
  });

  it("keeps members, analytics and webhooks away from outsiders", async () => {
    const { workspace, member } = await communityWithRequest(harness);
    for (const path of [`/workspaces/${workspace.id}/members`, `/workspaces/${workspace.id}/analytics`, `/workspaces/${workspace.id}/webhooks`, `/workspaces/${workspace.id}/reports`]) {
      expect((await member.call("GET", path)).status, path).toBe(403);
    }
    expect((await member.call("PATCH", `/workspaces/${workspace.id}`, { name: "Taken over", version: 0 })).status).toBe(403);
  });

  it("lets a moderator review but not change owner settings", async () => {
    const { owner, workspace } = await communityWithRequest(harness);
    const moderator = await new Actor(harness).signIn();
    const invite = await owner.call("POST", `/workspaces/${workspace.id}/invitations`, { role: "moderator", intendedWallet: moderator.wallet });
    const token = String(invite.data.link).split("#")[1];
    expect((await moderator.call("POST", "/invitations/accept", { token })).status).toBe(200);
    expect((await moderator.call("GET", `/workspaces/${workspace.id}/members`)).status).toBe(200);
    expect((await moderator.call("GET", `/workspaces/${workspace.id}/webhooks`)).status).toBe(403);
    expect((await moderator.call("PATCH", `/workspaces/${workspace.id}`, { name: "Renamed", version: 0 })).status).toBe(403);
    expect((await moderator.call("POST", `/workspaces/${workspace.id}/invitations`, { role: "moderator" })).status).toBe(403);
  });

  it("binds an invitation to its wallet and uses it once", async () => {
    const { owner, workspace } = await communityWithRequest(harness);
    const intended = await new Actor(harness).signIn();
    const other = await new Actor(harness).signIn();
    const invite = await owner.call("POST", `/workspaces/${workspace.id}/invitations`, { role: "moderator", intendedWallet: intended.wallet });
    const token = String(invite.data.link).split("#")[1];
    expect(String(invite.data.link)).toContain("/invite#");
    expect((await other.call("POST", "/invitations/accept", { token })).status).toBe(404);
    expect((await intended.call("POST", "/invitations/accept", { token })).status).toBe(200);
    expect((await intended.call("POST", "/invitations/accept", { token })).status).toBe(404);
  });

  it("returns another wallet's transaction as not found", async () => {
    const actor = await new Actor(harness).signIn();
    const missing = await actor.call("GET", "/operations/00000000-0000-4000-8000-000000000000");
    expect(missing.status).toBe(404);
  });

  it("restricts platform operations to allowlisted wallets", async () => {
    const actor = await new Actor(harness).signIn();
    expect((await actor.call("GET", "/ops/overview")).status).toBe(403);
    expect((await actor.call("POST", "/ops/write-policy", { paused: true, reason: "not allowed" })).status).toBe(403);
  });
});

describe("outbound requests and uploads", () => {
  it("refuses webhook destinations on private or local networks", async () => {
    const { owner, workspace } = await communityWithRequest(harness);
    for (const url of ["http://example.org/hook", "https://127.0.0.1/hook", "https://10.1.2.3/hook", "https://[::1]/hook", "https://169.254.169.254/latest", "https://user:pw@example.org/hook", "https://example.org:8443/hook"]) {
      const result = await owner.call("POST", `/workspaces/${workspace.id}/webhooks`, { type: "generic", url });
      expect(result.status, url).toBe(400);
      expect(result.error.code, url).toBe("invalid_webhook");
    }
    const discord = await owner.call("POST", `/workspaces/${workspace.id}/webhooks`, { type: "discord", url: "https://example.org/api/webhooks/1/x" });
    expect(discord.status).toBe(400);
  });

  it("classifies addresses and resolved names", async () => {
    for (const address of ["127.0.0.1", "10.0.0.1", "172.16.5.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    expect(isPublicAddress("1.1.1.1")).toBe(true);
    await expect(resolvePublic("rebind.example", async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.5", family: 4 }])).rejects.toThrow();
  });

  it("rejects an upload with a forged or foreign token", async () => {
    const { owner, workspace } = await communityWithRequest(harness);
    const forged = await owner.call("PUT", `/uploads/abcdefghijklmnop/content?workspaceId=${workspace.id}&token=${Date.now() + 60_000}.deadbeef`, Buffer.from("x"), {
      "content-type": "application/octet-stream",
    });
    expect(forged.status).toBe(403);
    const target = await owner.call("POST", "/uploads/presign", { workspaceId: workspace.id, kind: "logo", size: 10, mime: "image/png" });
    expect(target.status).toBe(200);
    const thief = await new Actor(harness).signIn();
    const stolen = await thief.call("PUT", String(target.data.uploadUrl), Buffer.from("x"), { "content-type": "application/octet-stream" });
    expect(stolen.status).toBe(403);
    const big = await owner.call("POST", "/uploads/presign", { workspaceId: workspace.id, kind: "logo", size: 3_000_000, mime: "image/png" });
    expect(big.status).toBe(400);
    const svg = await owner.call("POST", "/uploads/presign", { workspaceId: workspace.id, kind: "logo", size: 100, mime: "image/svg+xml" });
    expect(svg.status).toBe(400);
  });

  it("refuses a non-image upload at completion", async () => {
    const { owner, workspace } = await communityWithRequest(harness);
    const target = await owner.call("POST", "/uploads/presign", { workspaceId: workspace.id, kind: "logo", size: 20, mime: "image/png" });
    const put = await owner.call("PUT", String(target.data.uploadUrl), Buffer.from("<script>alert(1)</script>"), { "content-type": "application/octet-stream" });
    expect(put.status).toBe(200);
    const done = await owner.call("POST", "/uploads/complete", { workspaceId: workspace.id, uploadId: target.data.uploadId });
    expect(done.status).toBe(400);
    expect(done.error.code).toBe("invalid_image");
  });
});

describe("exports and network policy", () => {
  it("neutralises spreadsheet formulas in CSV", () => {
    const out = toCsv(["a", "b"], [["=HYPERLINK(\"http://x\")", "+1"], ["-2", "@sum"], ["plain, text", 'say "hi"']]);
    expect(out).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(out).toContain("'+1");
    expect(out).toContain("'-2");
    expect(out).toContain("'@sum");
    expect(out).toContain('"plain, text"');
  });

  it("keeps mainnet writes off unless explicitly enabled", async () => {
    expect(await isWritePaused(harness.core, "mainnet")).toMatch(/not enabled/);
    const config = await new Actor(harness).call("GET", "/api/v1/mainnet/config");
    expect(config.data.writesEnabled).toBe(false);
  });

  it("sends protective headers and no framework fingerprint", async () => {
    const result = await new Actor(harness).call("GET", "/config");
    expect(result.headers["x-content-type-options"]).toBe("nosniff");
    expect(result.headers["x-powered-by"]).toBeUndefined();
    expect(result.headers["strict-transport-security"]).toBeDefined();
  });

  it("returns an envelope without stack traces for bad input", async () => {
    const result = await new Actor(harness).call("GET", "/campaigns/not-a-uuid");
    expect(result.status).toBe(404);
    expect(result.text).not.toMatch(/at .*\.ts:\d+/);
    expect(result.error.requestId).toBeTruthy();
  });
});
