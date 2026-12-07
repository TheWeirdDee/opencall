// A throwaway PostgreSQL for one test run, with the real migrations applied.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";
import { runMigrations } from "@opencall/db";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

export default async function setup(project: TestProject) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "opencall-pg-"));
  const port = await freePort();
  const postgres = new EmbeddedPostgres({
    databaseDir: directory,
    user: "test",
    password: "test",
    port,
    persistent: false,
    onLog: () => {},
  });
  await postgres.initialise();
  await postgres.start();
  await postgres.createDatabase("opencall_test");
  const url = `postgresql://test:test@localhost:${port}/opencall_test`;
  await runMigrations(url, path.resolve(__dirname, "../../packages/db/migrations"));
  project.provide("databaseUrl", url);
  return async () => {
    await postgres.stop();
    fs.rmSync(directory, { recursive: true, force: true });
  };
}
