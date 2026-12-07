// T05: campaign drafts, signed briefs and what invalidates a signature.
import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { schema } from "@opencall/db";
import { briefHash, sha256Hex, verifySignature } from "@opencall/shared";
import { Actor, communityWithRequest, startHarness, useClock, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
  useClock(harness.core);
});
afterAll(() => harness.close());

async function draftCampaign() {
  const community = await communityWithRequest(harness);
  const campaign = (await community.owner.call("POST", `/workspaces/${community.workspace.id}/campaigns`, { requestId: community.request.id })).data;
  return { ...community, campaign };
}

const complete = (draft: Record<string, unknown>) => ({
  ...draft,
  sourcePolicy: "The project release page takes priority over any other report.",
  postponementRule: "A cancelled or postponed release resolves NO at the cutoff.",
});

describe("signed market brief", () => {
  it("requires an approved request and records why a second active campaign exists", async () => {
    const { owner, member, workspace, request } = await draftCampaign();
    expect((await member.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id })).status).toBe(403);
    expect((await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id })).error.code).toBe("active_duplicate");
    expect((await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id, duplicateReason: "Different target size" })).status).toBe(200);
  });

  it("hides drafts from the public", async () => {
    const { member, campaign } = await draftCampaign();
    expect((await member.call("GET", `/campaigns/${campaign.id}`)).status).toBe(404);
    expect((await new Actor(harness).call("GET", "/campaigns")).data.map((c: { id: string }) => c.id)).not.toContain(campaign.id);
  });

  it("refuses to preview an incomplete brief", async () => {
    const { owner, campaign } = await draftCampaign();
    const preview = await owner.call("GET", `/campaigns/${campaign.id}/brief/preview`);
    expect(preview.status).toBe(422);
    expect(preview.error.details.map((d: { field: string }) => d.field)).toEqual(expect.arrayContaining(["sourcePolicy", "postponementRule"]));
  });

  it("accepts only the authority's signature over the exact canonical bytes", async () => {
    const { owner, member, campaign } = await draftCampaign();
    expect((await owner.call("PATCH", `/campaigns/${campaign.id}`, complete(campaign.draft))).status).toBe(200);
    const preview = (await owner.call("GET", `/campaigns/${campaign.id}/brief/preview`)).data;
    expect(preview.hash).toBe(briefHash(preview.brief));
    expect(preview.message).toContain(preview.hash);

    expect((await member.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: member.sign(preview.message) })).status).toBe(404);
    const forged = await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: member.sign(preview.message) });
    expect(forged.error.code).toBe("invalid_signature");
    const tampered = await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, {
      brief: { ...preview.brief, minTotalRaw: "1000000" },
      signature: owner.sign(preview.message),
    });
    expect(tampered.error.code).toBe("brief_changed");

    const signed = await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: owner.sign(preview.message) });
    expect(signed.data.hash).toBe(preview.hash);

    const [stored] = await harness.core.db.select().from(schema.briefs).where(eq(schema.briefs.campaignId, campaign.id)).orderBy(desc(schema.briefs.version));
    expect(sha256Hex(stored.canonicalBytes)).toBe(preview.hash);
    expect(verifySignature(stored.signedMessage, stored.signature, owner.wallet)).toBe(true);
  });

  it("returns to draft when terms change, so the old signature cannot publish them", async () => {
    const { owner, campaign } = await draftCampaign();
    await owner.call("PATCH", `/campaigns/${campaign.id}`, complete(campaign.draft));
    const preview = (await owner.call("GET", `/campaigns/${campaign.id}/brief/preview`)).data;
    await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: owner.sign(preview.message) });

    const edited = await owner.call("PATCH", `/campaigns/${campaign.id}`, { ...complete(campaign.draft), minTotalRaw: "250000000" });
    expect(edited.data.publication).toBe("draft");
    const replay = await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: owner.sign(preview.message) });
    expect(replay.error.code).toBe("brief_changed");
    const create = await owner.call("POST", "/operations/prepare", { action: "CREATE_VAULT", campaignId: campaign.id });
    expect(create.status).toBeGreaterThanOrEqual(400);
  });

  it("expires a proposed schedule instead of signing stale timestamps", async () => {
    const { owner, campaign } = await draftCampaign();
    await owner.call("PATCH", `/campaigns/${campaign.id}`, complete(campaign.draft));
    const preview = (await owner.call("GET", `/campaigns/${campaign.id}/brief/preview`)).data;
    useClock(harness.core, () => Math.floor(Date.now() / 1000) + 3600);
    const late = await owner.call("POST", `/campaigns/${campaign.id}/brief/sign`, { brief: preview.brief, signature: owner.sign(preview.message) });
    useClock(harness.core);
    expect(late.error.code).toBe("brief_expired");
  });
});
