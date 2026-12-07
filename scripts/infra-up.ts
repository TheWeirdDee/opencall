// Start local PostgreSQL (and MinIO when Docker is available). Without Docker, a bundled
// PostgreSQL runs in this terminal until it is stopped with Ctrl+C.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadDotEnv } from "./env";

loadDotEnv();

const url = new URL(process.env.DATABASE_URL ?? "postgresql://opencall:opencall@localhost:5432/opencall");
const root = path.resolve(__dirname, "..");

function hasDocker(): boolean {
  return spawnSync("docker", ["compose", "version"], { stdio: "ignore" }).status === 0;
}

async function embedded() {
  const { default: EmbeddedPostgres } = await import("embedded-postgres");
  const databaseDir = path.join(root, ".data", "postgres");
  const postgres = new EmbeddedPostgres({
    databaseDir,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    port: Number(url.port || 5432),
    persistent: true,
    onLog: () => {},
  });
  if (!fs.existsSync(path.join(databaseDir, "PG_VERSION"))) await postgres.initialise();
  await postgres.start();
  const database = url.pathname.slice(1);
  const client = postgres.getPgClient();
  await client.connect();
  const found = await client.query("select 1 from pg_database where datname = $1", [database]);
  if (!found.rowCount) await postgres.createDatabase(database);
  await client.end();
  console.log(`PostgreSQL is listening on port ${url.port || 5432}. Logos are stored in the database.`);
  console.log("Keep this terminal open. Press Ctrl+C to stop.");
  const stop = async () => {
    await postgres.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
  setInterval(() => {}, 60_000);
}

if (hasDocker()) {
  const result = spawnSync("docker", ["compose", "up", "-d", "--wait"], { cwd: root, stdio: "inherit" });
  process.exit(result.status ?? 1);
} else {
  embedded().catch((error) => {
    console.error(`Could not start PostgreSQL: ${error?.message ?? error}`);
    process.exit(1);
  });
}
