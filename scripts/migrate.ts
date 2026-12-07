import path from "node:path";
import { runMigrations } from "@opencall/db";
import { loadDotEnv } from "./env";

loadDotEnv();

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  await runMigrations(url, path.resolve(__dirname, "../packages/db/migrations"));
  console.log("Migrations applied.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
