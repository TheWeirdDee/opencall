import { defineConfig } from "vitest/config";

const project = (name: string, extra: Record<string, unknown> = {}) => ({
  test: {
    name,
    include: [`tests/${name}/**/*.test.ts`],
    environment: "node",
    // The SDK ships ESM that imports a CommonJS dependency by name; let Vite handle the interop.
    server: { deps: { inline: ["@pm-amm/sdk"] } },
    ...extra,
  },
});

export default defineConfig({
  test: {
    projects: [
      project("unit"),
      project("db", { globalSetup: "tests/support/postgres.ts", fileParallelism: false, testTimeout: 30_000 }),
      project("security", { globalSetup: "tests/support/postgres.ts", fileParallelism: false, testTimeout: 30_000 }),
      project("devnet", { fileParallelism: false, testTimeout: 240_000, hookTimeout: 240_000 }),
    ],
  },
});
