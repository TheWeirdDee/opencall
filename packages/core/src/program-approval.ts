import { eq } from "drizzle-orm";
import { schema } from "@opencall/db";
import type { Network } from "@opencall/shared";
import type { Core } from "./context";

const observedCache = new WeakMap<Core, Map<Network, { at: number; value: Awaited<ReturnType<ReturnType<Core["protocol"]>["verifyDeployment"]>> }>>();

/** The approved baseline is durable. Observing a new deployment never approves it. */
export async function programApprovalProblem(core: Core, network: Network, fresh = true): Promise<string | null> {
  const [approved] = await core.db.select().from(schema.programApprovals).where(eq(schema.programApprovals.network, network));
  if (!approved) return "The PREDICT deployment has not been approved. New transactions are paused pending operator review.";
  try {
    const protocol = core.protocol(network);
    let cache = observedCache.get(core);
    if (!cache) { cache = new Map(); observedCache.set(core, cache); }
    const cached = cache.get(network);
    const reuse = !fresh && cached && Date.now() - cached.at < 15_000;
    const observed = reuse ? cached.value : await protocol.verifyDeployment();
    if (!reuse) cache.set(network, { at: Date.now(), value: observed });
    if (approved.programId !== protocol.programId.toBase58() || approved.programOwner !== observed.programOwner || approved.deploymentSlot !== observed.programDeploySlot) {
      return "The PREDICT deployment differs from the operator-approved version. New transactions are paused pending review.";
    }
    return null;
  } catch {
    return "The PREDICT deployment could not be verified. New transactions are paused until verification succeeds.";
  }
}

/** Explicit approval only; an expected slot prevents approving a concurrent upgrade. */
export async function approveProgram(core: Core, network: Network, expectedSlot: string, approvedBy: string, reason: string) {
  if (!/^\d+$/.test(expectedSlot) || reason.trim().length < 10 || !approvedBy.trim()) throw new Error("Supply the reviewed deployment slot, operator identity and a reason of at least 10 characters.");
  const protocol = core.protocol(network);
  const observed = await protocol.verifyDeployment();
  if (observed.programDeploySlot !== expectedSlot) throw new Error("The observed deployment slot differs from the reviewed slot. No approval was changed.");
  const values = { network, programId: protocol.programId.toBase58(), programOwner: observed.programOwner, deploymentSlot: expectedSlot, approvedBy, reason, approvedAt: new Date() };
  await core.db.insert(schema.programApprovals).values(values).onConflictDoUpdate({ target: schema.programApprovals.network, set: values });
  return values;
}
