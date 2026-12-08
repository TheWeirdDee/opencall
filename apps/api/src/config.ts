import { z } from "zod";
import { baseEnvSchema, parseEnv } from "@opencall/core";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

export const apiEnvSchema = baseEnvSchema.extend({
  PORT: z.coerce.number().int().optional(),
  API_PORT: z.coerce.number().int().default(4000),
  API_HOST: z.string().default("0.0.0.0"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  OPS_WALLET_ALLOWLIST: z.string().default(""),
  // Railway's edge rewrites X-Forwarded-For to "client, edge" and connects from a private address,
  // so two hops are trusted there.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  // Shared with the web app. Its /api/v1 proxy forwards each visitor's address under this secret;
  // without it every browser request would appear to come from the web host.
  WEB_PROXY_SECRET: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .refine((v) => v === undefined || v.length >= 32, "WEB_PROXY_SECRET must be at least 32 characters"),
  STORAGE_ENDPOINT: optional,
  STORAGE_BUCKET: optional,
  STORAGE_ACCESS_KEY: optional,
  STORAGE_SECRET_KEY: optional,
  STORAGE_REGION: optional,
  // Devnet starter kits. The key must be the mint authority of DEVNET_COLLATERAL_MINT.
  DEVNET_FAUCET_KEYPAIR_SECRET: optional,
  STARTER_KIT_LAMPORTS: z.coerce.number().int().min(0).max(1_000_000_000).default(50_000_000),
  STARTER_KIT_COLLATERAL_RAW: z.coerce.number().int().min(0).max(10_000_000_000).default(100_000_000),
  STARTER_KIT_DAILY_LIMIT: z.coerce.number().int().min(0).default(500),
  STARTER_KIT_PER_IP_DAILY: z.coerce.number().int().min(1).default(5),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export interface ApiConfig {
  env: ApiEnv;
  origin: string;
  secureCookies: boolean;
  opsWallets: string[];
}

export function loadApiConfig(source: NodeJS.ProcessEnv = process.env): ApiConfig {
  const env = parseEnv(apiEnvSchema, source);
  const origin = env.APP_ORIGIN.replace(/\/$/, "");
  return {
    env,
    origin,
    secureCookies: origin.startsWith("https://"),
    opsWallets: env.OPS_WALLET_ALLOWLIST.split(",").map((w) => w.trim()).filter(Boolean),
  };
}
