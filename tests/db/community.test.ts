// T03 and T04: roles, invitations, ownership, requests, support, comments and decisions.
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Actor, communityWithRequest, requestFields, slug, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
});
afterAll(() => harness.close());

const actor = () => new Actor(harness).signIn();

describe("workspaces and roles", () => {
  it("keeps URLs unique and reserved routes unavailable", async () => {
    const owner = await actor();
    const url = slug();
    expect((await owner.call("POST", "/workspaces", { name: "One", slug: url })).status).toBe(200);
    const duplicate = await owner.call("POST", "/workspaces", { name: "Two", slug: url });
    expect(duplicate.status).toBe(409);
    expect(duplicate.error.message).toBe("This community URL is already taken.");
    expect((await owner.call("POST", "/workspaces", { name: "Ops", slug: "ops" })).status).toBe(400);
  });

  it("redirects an old URL after a rename and detects version conflicts", async () => {
    const owner = await actor();
    const old = slug();
    const created = (await owner.call("POST", "/workspaces", { name: "Rename me", slug: old })).data;
    const next = slug();
    expect((await owner.call("PATCH", `/workspaces/${created.id}`, { slug: next, version: 0 })).status).toBe(200);
    expect((await owner.call("GET", `/workspaces/${old}`)).data.slug).toBe(next);
    expect((await owner.call("PATCH", `/workspaces/${created.id}`, { name: "Late", version: 0 })).status).toBe(409);
  });

  it("invites once, enforces the intended wallet, revokes, and protects the last owner", async () => {
    const owner = await actor();
    const moderator = await actor();
    const stranger = await actor();
    const ws = (await owner.call("POST", "/workspaces", { name: "Team", slug: slug() })).data;

    const invite = (await owner.call("POST", `/workspaces/${ws.id}/invitations`, { intendedWallet: moderator.wallet })).data;
    const token = invite.link.split("#")[1];
    expect((await stranger.call("POST", "/invitations/accept", { token })).status).toBe(404);
    expect((await moderator.call("POST", "/invitations/accept", { token })).data.role).toBe("moderator");
    expect((await moderator.call("POST", "/invitations/accept", { token })).status).toBe(404);

    // Moderators cannot manage roles or settings.
    expect((await moderator.call("POST", `/workspaces/${ws.id}/invitations`, {})).status).toBe(403);
    expect((await moderator.call("PATCH", `/workspaces/${ws.id}`, { name: "Mine", version: 0 })).status).toBe(403);

    const revoked = (await owner.call("POST", `/workspaces/${ws.id}/invitations`, {})).data;
    expect((await owner.call("DELETE", `/workspaces/${ws.id}/invitations/${revoked.id}`)).status).toBe(200);
    expect((await stranger.call("POST", "/invitations/accept", { token: revoked.link.split("#")[1] })).status).toBe(404);

    const members = (await owner.call("GET", `/workspaces/${ws.id}/members`)).data.members;
    const ownerId = members.find((m: { role: string }) => m.role === "owner").walletId;
    const modId = members.find((m: { role: string }) => m.role === "moderator").walletId;
    expect((await owner.call("DELETE", `/workspaces/${ws.id}/members/${ownerId}`)).error.code).toBe("last_owner");
    expect((await owner.call("DELETE", `/workspaces/${ws.id}/members/${modId}`)).status).toBe(200);
    expect((await moderator.call("GET", `/workspaces/${ws.id}/members`)).status).toBe(403);
  });

  it("transfers ownership only when the intended wallet accepts", async () => {
    const owner = await actor();
    const successor = await actor();
    const stranger = await actor();
    const ws = (await owner.call("POST", "/workspaces", { name: "Handover", slug: slug() })).data;
    const offer = (await owner.call("POST", `/workspaces/${ws.id}/ownership-transfer`, { newOwner: successor.wallet, confirm: true })).data;
    expect((await stranger.call("POST", `/workspaces/${ws.id}/ownership-transfer/accept`, { transferId: offer.id })).status).toBe(403);
    expect((await owner.call("GET", `/workspaces/${ws.id}`)).data.role).toBe("owner");
    expect((await successor.call("POST", `/workspaces/${ws.id}/ownership-transfer/accept`, { transferId: offer.id })).status).toBe(200);
    expect((await successor.call("GET", `/workspaces/${ws.id}`)).data.role).toBe("owner");
    expect((await owner.call("GET", `/workspaces/${ws.id}`)).data.role).toBe("moderator");
  });
});

describe("requests", () => {
  it("records sourced requests, warns about duplicates and counts one support per wallet", async () => {
    const { member, workspace, request } = await communityWithRequest(harness);
    expect((await member.call("POST", `/workspaces/${workspace.id}/requests`, { ...requestFields(), sources: [] })).status).toBe(400);
    expect((await member.call("POST", `/workspaces/${workspace.id}/requests`, { ...requestFields(), sources: ["http://insecure.example"] })).status).toBe(400);

    const same = { ...requestFields(), eventCutoff: request.eventCutoff, question: `  ${request.question.toUpperCase()} ` };
    const duplicate = (await member.call("POST", `/workspaces/${workspace.id}/requests`, same)).data;
    expect(duplicate.duplicates.map((d: { id: string }) => d.id)).toContain(request.id);

    await member.call("PUT", `/requests/${request.id}/support`);
    expect((await member.call("PUT", `/requests/${request.id}/support`)).data.supportCount).toBe(1);
    expect((await member.call("DELETE", `/requests/${request.id}/support`)).data.supportCount).toBe(0);
  });

  it("keeps revision history and sends an approved request back for review", async () => {
    const { owner, member, request } = await communityWithRequest(harness);
    const fields = requestFields("Will the example project ship version 3 before the deadline?");
    expect((await owner.call("PATCH", `/requests/${request.id}`, { ...fields, revision: 1 })).status).toBe(403);
    const revised = (await member.call("PATCH", `/requests/${request.id}`, { ...fields, revision: 1 })).data;
    expect(revised.status).toBe("in_review");
    expect(revised.revisions.map((r: { rev: number }) => r.rev)).toEqual([1, 2]);
    expect((await owner.call("POST", `/requests/${request.id}/decision`, { decision: "approve", revision: 1 })).status).toBe(409);
  });

  it("restricts decisions and moderation, and leaves a tombstone", async () => {
    const { owner, member, request } = await communityWithRequest(harness);
    const outsider = await actor();
    expect((await outsider.call("POST", `/requests/${request.id}/decision`, { decision: "decline", revision: 1, reason: "no" })).status).toBe(403);
    expect((await owner.call("POST", `/requests/${request.id}/decision`, { decision: "decline", revision: 1, reason: "" })).status).toBe(400);

    const comment = (await member.call("POST", `/requests/${request.id}/comments`, { body: "<script>alert(1)</script>" })).data;
    expect((await outsider.call("PATCH", `/comments/${comment.id}`, { body: "hijacked" })).status).toBe(403);
    expect((await outsider.call("DELETE", `/comments/${comment.id}`)).status).toBe(403);
    expect((await owner.call("DELETE", `/comments/${comment.id}`)).status).toBe(200);
    const [stored] = (await outsider.call("GET", `/requests/${request.id}/comments`)).data;
    expect(stored.removed).toBe(true);
    expect(stored.body).toBeNull();
  });
});
