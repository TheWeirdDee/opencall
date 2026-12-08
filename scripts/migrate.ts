import path from "node:path";
import { approveProgram, baseEnvSchema, createCore, parseEnv } from "@opencall/core";
import { runMigrations } from "@opencall/db";
import { loadDotEnv } from "./env";

loadDotEnv();

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await runMigrations(url, path.resolve(__dirname, "../packages/db/migrations"));
  console.log("Migrations applied.");
  // An explicit deployment setting pins the reviewed slot; observations cannot change it.
  if (process.env.DEVNET_APPROVED_PROGRAM_SLOT) {
    const core = createCore(parseEnv(baseEnvSchema), "deployment-approval");
    try {
      await approveProgram(core, "devnet", process.env.DEVNET_APPROVED_PROGRAM_SLOT, "deployment-operator", process.env.PROGRAM_APPROVAL_REASON ?? "Operator pinned the reviewed devnet program deployment slot");
      console.log("Configured devnet program approval verified and persisted.");
    } finally { await core.close(); }
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
