import { createCore } from "@opencall/core";
import { buildApp } from "./app";
import { loadApiConfig } from "./config";

async function main() {
  const config = loadApiConfig();
  const core = createCore(config.env, "api");
  const app = await buildApp(core, config);

  // Startup protocol check: log loudly, but keep serving reads if the RPC is briefly down.
  core
    .protocol("devnet")
    .verifyDeployment()
    .then((deployment) => core.log.info({ deployment }, "devnet deployment verified"))
    .catch((error) => core.log.error({ err: (error as Error).message }, "devnet deployment check failed"));

  const close = async () => {
    await app.close();
    await core.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void close());
  process.on("SIGTERM", () => void close());

  await app.listen({ port: config.env.PORT ?? config.env.API_PORT, host: config.env.API_HOST });
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exit(1);
});
