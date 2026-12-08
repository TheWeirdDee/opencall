import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { eq } from "drizzle-orm";
import { schema } from "@opencall/db";
import { approveProgram, createCore, isWritePaused, programApprovalProblem } from "@opencall/core";
import { startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => { harness = await startHarness(inject("databaseUrl")); });
afterAll(() => harness.close());

it("rejects an upgrade during downtime after creating a fresh process, until explicitly approved", async () => {
  await approveProgram(harness.core, "devnet", "100", "reviewer", "Reviewed fixture deployment");
  const restarted = createCore(harness.core.env, "restarted-indexer");
  restarted.protocol("devnet").verifyDeployment = async () => ({ programOwner: "fixture-loader", programDeploySlot: "101", decimals: 6 });
  try {
    expect(await isWritePaused(restarted, "devnet")).toContain("differs");
    await expect(approveProgram(restarted, "devnet", "100", "reviewer", "Reviewing old slot must fail")).rejects.toThrow("differs");
    const [baseline] = await restarted.db.select().from(schema.programApprovals).where(eq(schema.programApprovals.network, "devnet"));
    expect(baseline.deploymentSlot).toBe("100");
    await approveProgram(restarted, "devnet", "101", "reviewer", "Explicit review of fixture upgrade");
    expect(await isWritePaused(restarted, "devnet")).toBeNull();
    restarted.protocol("devnet").verifyDeployment = async () => { throw new Error("RPC unavailable"); };
    expect(await programApprovalProblem(restarted, "devnet")).toContain("could not be verified");
  } finally {
    await restarted.close();
    await approveProgram(harness.core, "devnet", "100", "test-harness", "Restore controlled fixture baseline");
  }
});

it("requires an explicit initial approval and never enables mainnet by approving a program", async () => {
  expect(await programApprovalProblem(harness.core, "mainnet")).toContain("has not been approved");
  expect(await isWritePaused(harness.core, "mainnet")).toContain("not enabled");
});
