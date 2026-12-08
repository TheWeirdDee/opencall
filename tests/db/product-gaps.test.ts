import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, inject, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { Keypair, type Connection } from "@solana/web3.js";
import { schema } from "@opencall/db";
import { workspaceAnalytics } from "@opencall/core";
import { Actor, communityWithRequest, slug, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => { harness = await startHarness(inject("databaseUrl")); });
afterAll(() => harness.close());

it("marks explicitly requested QA workspaces without classifying ordinary users as organic", async () => {
  const owner = await new Actor(harness).signIn();
  const created = await owner.call("POST", "/workspaces", { name: "QA", slug: slug(), qa: true });
  expect(created.status).toBe(200);
  const [row] = await harness.core.db.select().from(schema.workspaces).where(eq(schema.workspaces.id, created.data.id));
  expect(row.classification).toBe("qa");
  const analytics = await workspaceAnalytics(harness.core, row.id, {});
  expect(analytics.operators).toEqual({ total: 0, withTwoOrMoreCampaigns: 0, qa: true, classification: "qa" });
});

it("discovers transferred outcome holdings with no actor history and paginates every campaign", async () => {
  const { owner, member, workspace, request } = await communityWithRequest(harness);
  const draft = await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id });
  const [template] = await harness.core.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, draft.data.id));
  const mint = Keypair.generate().publicKey;
  const ids = [template.id, randomUUID(), randomUUID()];
  await harness.core.db.update(schema.campaigns).set({ publication: "published", yesMint: mint.toBase58() }).where(eq(schema.campaigns.id, template.id));
  for (const id of ids.slice(1)) await harness.core.db.insert(schema.campaigns).values({ ...template, id, publication: "published", yesMint: mint.toBase58() });
  const data = Buffer.alloc(165);
  mint.toBuffer().copy(data, 0);
  data.writeBigUInt64LE(100_000n, 64);
  const protocol = harness.core.protocol("devnet");
  const call = vi.spyOn(protocol, "call").mockImplementation(async (fn) => fn({
    getTokenAccountsByOwner: async () => ({ value: [{ account: { data } }] }),
  } as unknown as Connection, protocol.client));
  try {
    const seen: string[] = [];
    let cursor = "";
    for (let n = 0; n < 4; n++) {
      const page = await member.call("GET", `/portfolio?limit=1${cursor ? `&cursor=${cursor}` : ""}`);
      expect(page.status).toBe(200);
      expect(page.data.holdingsComplete).toBe(true);
      seen.push(...page.data.positions.map((p: { campaign: { id: string } }) => p.campaign.id));
      cursor = page.meta.nextCursor;
      if (!cursor) break;
    }
    expect(seen.sort()).toEqual(ids.sort());
  } finally { call.mockRestore(); }
});

it("reports partial fees and counts repeat publishing wallets rather than all campaigns as one operator", async () => {
  const { owner, member, workspace, request } = await communityWithRequest(harness);
  const draft = await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id });
  const [template] = await harness.core.db.select().from(schema.campaigns).where(eq(schema.campaigns.id, draft.data.id));
  const [second] = await harness.core.db.select().from(schema.wallets).where(eq(schema.wallets.pubkey, member.wallet));
  await harness.core.db.update(schema.campaigns).set({ publication: "published" }).where(eq(schema.campaigns.id, template.id));
  await harness.core.db.insert(schema.campaigns).values([
    { ...template, id: randomUUID(), publication: "published" },
    { ...template, id: randomUUID(), publication: "published", createdBy: second.id },
  ]);
  for (const [index, fee] of ["20", null].entries()) {
    await harness.core.db.insert(schema.chainEvents).values({
      network: "devnet", signature: randomUUID(), instructionIndex: index, eventType: "swap", campaignId: template.id,
      actor: owner.wallet, slot: 1, finality: "finalized", mint: template.collateralMint, provenance: "isolated test fixture",
      collateralRaw: "1000", feeDaoRaw: fee, feeCreatorRaw: fee,
    });
  }
  const result = await workspaceAnalytics(harness.core, workspace.id, {});
  expect(result.activity).toMatchObject({ feeDaoRaw: "20", feeCreatorRaw: "20", unknownFeeTrades: 1, feesComplete: false });
  expect(result.operators).toEqual({ total: 2, withTwoOrMoreCampaigns: 1, qa: false, classification: "unclassified" });
});
