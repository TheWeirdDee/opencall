// Background-worker paths that only fail under bad network conditions: lost broadcast responses,
// expired blockhashes, competing keepers and unreachable webhook receivers. The database is real;
// only the Solana connection is substituted.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { ComputeBudgetProgram, Keypair, Transaction, type Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { memoInstruction } from "@opencall/pm-amm";
import { schema } from "@opencall/db";
import {
  attachOperation,
  backoffSecs,
  claimJob,
  deliverWebhook,
  encrypt,
  openSignedTx,
  reconcileOperation,
  scheduleLaunchJobs,
  sealSignedTx,
  type OperationRow,
} from "@opencall/core";
import { Actor, communityWithRequest, slug, startHarness, type Harness } from "../support/api";

let harness: Harness;
beforeAll(async () => {
  harness = await startHarness(inject("databaseUrl"));
});
afterAll(() => harness.close());
afterEach(() => vi.restoreAllMocks());

/** Answer chain reads from fixed values instead of a cluster. */
function chain(answers: { status?: unknown; height?: number; landed?: Transaction }) {
  const protocol = harness.core.protocol("devnet");
  const connection = {
    getSignatureStatuses: async () => ({ value: [answers.status ?? null] }),
    getBlockHeight: async () => answers.height ?? 100,
    getTransaction: async () =>
      answers.landed ? { transaction: { message: answers.landed.compileMessage(), signatures: answers.landed.signatures.map((s) => bs58.encode(s.signature!)) } } : null,
  } as unknown as Connection;
  vi.spyOn(protocol, "call").mockImplementation(async (fn) => fn(connection, protocol.client));
  const sent: Buffer[] = [];
  vi.spyOn(protocol.connection, "sendRawTransaction").mockImplementation(async (raw) => {
    sent.push(Buffer.from(raw as Uint8Array));
    return "sig";
  });
  return sent;
}

async function operation(fields: Partial<OperationRow>): Promise<OperationRow> {
  const [row] = await harness.core.db
    .insert(schema.txOperations)
    .values({
      network: "devnet",
      actor: `actor-${randomUUID()}`,
      action: "COMMIT",
      idempotencyKey: randomUUID(),
      requestHash: "hash",
      expected: {},
      preparedTx: "",
      messageHash: "message",
      blockhash: "blockhash",
      lastValidHeight: 200,
      status: "broadcast",
      signature: `sig-${randomUUID()}`,
      ...fields,
    })
    .returning();
  return row;
}

describe("operation reconciliation", () => {
  it("marks a transaction that failed on-chain as failed and drops its signed bytes", async () => {
    chain({ status: { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" } });
    const row = await operation({ signedTx: sealSignedTx(harness.core, Buffer.from("tx")) });
    const result = await reconcileOperation(harness.core, row);
    expect(result.status).toBe("confirmed_failed");
    expect(result.signedTx).toBeNull();
  });

  it("declares a transaction dead only after its blockhash expired and history has no trace of it", async () => {
    const sent = chain({ status: null, height: 201 });
    const row = await operation({ lastValidHeight: 200 });
    const result = await reconcileOperation(harness.core, row);
    expect(result.status).toBe("expired_unlanded");
    expect(sent).toHaveLength(0);
  });

  it("keeps an unknown broadcast open and re-sends the identical encrypted bytes while it can still land", async () => {
    const sent = chain({ status: null, height: 150 });
    const raw = Buffer.from("exact signed transaction bytes");
    const row = await operation({ status: "broadcast_unknown", signedTx: sealSignedTx(harness.core, raw) });
    const result = await reconcileOperation(harness.core, row);
    expect(result.status).toBe("broadcast_unknown");
    expect(sent).toEqual([raw]);
  });

  it("waits on a processed signature instead of settling or re-signing", async () => {
    const sent = chain({ status: { err: null, confirmationStatus: "processed" }, height: 150 });
    const row = await operation({});
    expect((await reconcileOperation(harness.core, row)).status).toBe("broadcast");
    expect(sent).toHaveLength(0);
  });

  it("stores signed bytes encrypted and refuses to rebroadcast bytes it cannot authenticate", () => {
    const raw = Buffer.from("signed bytes");
    const sealed = sealSignedTx(harness.core, raw);
    expect(sealed.includes(raw)).toBe(false);
    expect(openSignedTx(harness.core, sealed)).toEqual(raw);
    expect(openSignedTx(harness.core, raw)).toBeNull();
  });
});

describe("a transaction the wallet sent itself", () => {
  // MetaMask signs and sends on its own and may add a priority fee or a newer blockhash first.
  const actor = Keypair.generate();
  const blockhash = (n: number) => bs58.encode(Buffer.alloc(32, n));
  const build = (memo: string, extra: Transaction["instructions"] = [], hash = blockhash(1)) =>
    new Transaction({ feePayer: actor.publicKey, blockhash: hash, lastValidBlockHeight: 200 }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ...extra,
      memoInstruction(actor.publicKey, memo),
    );
  const prepared = () =>
    operation({
      actor: actor.publicKey.toBase58(),
      status: "prepared",
      signature: null,
      preparedTx: build("opencall:commit").serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    });
  const send = (tx: Transaction) => {
    tx.sign(actor);
    return bs58.encode(tx.signature!);
  };

  it("is accepted when only the priority fee and blockhash changed", async () => {
    const landed = build("opencall:commit", [ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 5000 })], blockhash(2));
    const signature = send(landed);
    chain({ landed, status: { err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" } });
    const result = await attachOperation(harness.core, await prepared(), signature);
    expect(result.signature).toBe(signature);
    expect(result.status).toBe("confirmed_failed");
  });

  it("is refused when it does something other than what was prepared", async () => {
    const landed = build("opencall:something-else");
    const signature = send(landed);
    chain({ landed });
    await expect(attachOperation(harness.core, await prepared(), signature)).rejects.toMatchObject({ code: "signature_mismatch" });
  });
});

describe("launch jobs", () => {
  async function closedCampaign() {
    const { owner, workspace, request } = await communityWithRequest(harness);
    const draft = await owner.call("POST", `/workspaces/${workspace.id}/campaigns`, { requestId: request.id });
    await harness.core.db
      .update(schema.campaigns)
      .set({ publication: "published", lifecycle: "eligible", commitEndTs: Math.floor(Date.now() / 1000) - 10 })
      .where(eq(schema.campaigns.id, draft.data.id));
    return draft.data.id as string;
  }

  it("creates one job per campaign however often the scheduler runs", async () => {
    const id = await closedCampaign();
    await scheduleLaunchJobs(harness.core, "devnet");
    await scheduleLaunchJobs(harness.core, "devnet");
    const jobs = await harness.core.db.select().from(schema.jobs).where(eq(schema.jobs.campaignId, id));
    expect(jobs).toHaveLength(1);
    expect(jobs[0].logicalKey).toBe(`launch:${id}`);
  });

  it("leases a job to exactly one of several competing keepers until the lease expires", async () => {
    await harness.core.db.update(schema.jobs).set({ state: "done" });
    const id = await closedCampaign();
    await scheduleLaunchJobs(harness.core, "devnet");
    const claims = await Promise.all(["a", "b", "c", "d"].map((owner) => claimJob(harness.core, "devnet", "launch", owner)));
    const winners = claims.filter((job) => job?.campaignId === id);
    expect(winners).toHaveLength(1);
    expect(await claimJob(harness.core, "devnet", "launch", "late")).toBeNull();

    await harness.core.db.update(schema.jobs).set({ leaseUntil: new Date(Date.now() - 1000) }).where(eq(schema.jobs.id, winners[0]!.id));
    const reclaimed = await claimJob(harness.core, "devnet", "launch", "after-crash");
    expect(reclaimed?.id).toBe(winners[0]!.id);
    expect(reclaimed?.leaseOwner).toBe("after-crash");
  });

  it("backs off 5, 15, 30, 60 then 120 seconds and stays capped", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(backoffSecs)).toEqual([5, 15, 30, 60, 120, 120, 120]);
  });
});

describe("webhook delivery", () => {
  it("retries a failing receiver after 1, 5 and 30 minutes, then dead-letters it, never marking it delivered", async () => {
    const owner = await new Actor(harness).signIn();
    const workspace = (await owner.call("POST", "/workspaces", { name: "Hooks", slug: slug() })).data;
    const [wallet] = await harness.core.db.select().from(schema.wallets).where(eq(schema.wallets.pubkey, owner.wallet));
    const [endpoint] = await harness.core.db
      .insert(schema.webhookEndpoints)
      .values({
        workspaceId: workspace.id,
        type: "generic",
        encryptedUrl: encrypt(harness.core.env, "https://hooks.example.org/opencall"),
        encryptedSecret: encrypt(harness.core.env, "secret"),
        maskedUrl: "https://hooks.example.org/…",
        createdBy: wallet.id,
      })
      .returning();
    const [delivery] = await harness.core.db
      .insert(schema.webhookDeliveries)
      .values({ endpointId: endpoint.id, eventKey: `test:${randomUUID()}`, payload: { network: "devnet", title: "t", url: "u" } })
      .returning();
    // The receiver's name resolves to a private address, so every attempt is refused before connecting.
    const privateResolver = async () => [{ address: "10.0.0.7", family: 4 }];

    const waits: number[] = [];
    let state = delivery.state;
    for (let attempt = 0; attempt < 4; attempt++) {
      const before = Date.now();
      const updated = await deliverWebhook(harness.core, delivery.id, privateResolver);
      state = updated.state;
      expect(updated.lastError).toMatch(/non-public/);
      if (state === "queued") waits.push(Math.round((updated.nextAttempt.getTime() - before) / 1000));
    }
    expect(waits.map((w) => Math.round(w / 60))).toEqual([1, 5, 30]);
    expect(state).toBe("dead");
  });
});

describe("workspace classification", () => {
  it("lets only a platform operator relabel a workspace, with a reason, and reports it publicly", async () => {
    const ops = new Actor(harness);
    const opsHarness = await startHarness(inject("databaseUrl"), { OPS_WALLET_ALLOWLIST: ops.wallet });
    try {
      (ops as unknown as { harness: Harness }).harness = opsHarness;
      await ops.signIn();
      const owner = await new Actor(harness).signIn();
      const workspace = (await owner.call("POST", "/workspaces", { name: "Team", slug: slug() })).data;

      const denied = await owner.call("POST", `/ops/workspaces/${workspace.id}/classification`, { classification: "staff", reason: "Team-run demo" });
      expect(denied.status).toBe(403);
      const noReason = await ops.call("POST", `/ops/workspaces/${workspace.id}/classification`, { classification: "staff", reason: "" });
      expect(noReason.status).toBe(400);
      const done = await ops.call("POST", `/ops/workspaces/${workspace.id}/classification`, { classification: "staff", reason: "Team-run demo" });
      expect(done.status).toBe(200);

      const [row] = await harness.core.db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspace.id));
      expect(row.classification).toBe("staff");
      const [entry] = await harness.core.db.select().from(schema.auditEvents).where(eq(schema.auditEvents.entityId, workspace.id));
      expect(entry).toBeTruthy();
      const stats = await owner.call("GET", "/stats");
      expect(stats.data).toHaveProperty("staffTransactions");
      expect(stats.data).toHaveProperty("communityTransactions");
    } finally {
      await opsHarness.close();
    }
  });
});
