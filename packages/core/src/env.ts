// Per-service configuration, validated at startup. No silent fallback to mock behaviour.
import { z } from "zod";
import { NETWORKS, isNetwork, type Network } from "@opencall/shared";

const flag = z
  .enum(["true", "false"])
  .default("false")
  .transform((v) => v === "true");
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

export const baseEnvSchema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_ORIGIN: z.url().default("http://localhost:3000"),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "ENCRYPTION_KEY must be 64 hex characters"),
  DEVNET_RPC_PRIMARY: optional,
  DEVNET_RPC_SECONDARY: optional,
  DEVNET_COLLATERAL_MINT: optional,
  /** Display symbol when DEVNET_COLLATERAL_MINT is a test token, for example tUSDC. */
  DEVNET_COLLATERAL_SYMBOL: optional,
  MAINNET_RPC_PRIMARY: optional,
  MAINNET_RPC_SECONDARY: optional,
  MAINNET_COLLATERAL_MINT: optional,
  MAINNET_WRITES_ENABLED: flag,
  /** Networks the keeper and indexer serve, comma-separated. Mainnet writes stay gated separately. */
  WORKER_NETWORKS: z
    .string()
    .default("devnet")
    .transform((v) => [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))])
    .refine((list) => list.length > 0 && list.every(isNetwork), "WORKER_NETWORKS must list devnet and/or mainnet")
    .transform((list) => list as Network[]),
  LOG_LEVEL: z.string().default("info"),
  RELEASE_SHA: optional,
  RAILWAY_GIT_COMMIT_SHA: optional,
});
export type BaseEnv = z.infer<typeof baseEnvSchema>;

export function parseEnv<T extends z.ZodType>(schema: T, source: NodeJS.ProcessEnv = process.env): z.infer<T> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}

export function rpcUrls(env: BaseEnv, network: Network): string[] {
  const configured =
    network === "devnet"
      ? [env.DEVNET_RPC_PRIMARY, env.DEVNET_RPC_SECONDARY]
      : [env.MAINNET_RPC_PRIMARY, env.MAINNET_RPC_SECONDARY];
  const urls = configured.filter((u): u is string => !!u);
  // The public cluster endpoint is a rate-limited fallback.
  if (!urls.length) urls.push(network === "devnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com");
  return urls;
}

export function collateralMint(env: BaseEnv, network: Network): string {
  return (network === "devnet" ? env.DEVNET_COLLATERAL_MINT : env.MAINNET_COLLATERAL_MINT) ?? NETWORKS[network].collateralMint;
}
