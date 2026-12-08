// Run in the target service environment after reviewing the program and deployment slot.
import { approveProgram, baseEnvSchema, createCore, parseEnv } from "@opencall/core";
import { isNetwork } from "@opencall/shared";
import { loadDotEnv } from "./env";

loadDotEnv();
async function main() {
  const [network, expectedSlot, approvedBy, ...reason] = process.argv.slice(2);
  if (!isNetwork(network) || !expectedSlot || !approvedBy || !reason.length) throw new Error("Usage: tsx scripts/approve-program.ts devnet|mainnet EXPECTED_SLOT OPERATOR REASON");
  const core = createCore(parseEnv(baseEnvSchema), "program-approval");
  try {
    console.log(JSON.stringify(await approveProgram(core, network, expectedSlot, approvedBy, reason.join(" "))));
  } finally {
    await core.close();
  }
}
main().catch((error) => { console.error((error as Error).message); process.exitCode = 1; });
