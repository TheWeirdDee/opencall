// Versioned market brief: the promised rules an authority signs before a vault is created.
// The signature anchors the rules; the program does not enforce them.
import { z } from "zod";
import { canonicalize, sha256Hex, type Json } from "./canonical";
import { NETWORKS, type Network } from "./network";

export const BRIEF_SCHEMA_VERSION = 1;
export const RISK_VERSION = "2026-12-07";

/** Protocol limits verified in the pinned program source. */
export const LIMITS = {
  minCommitSecs: 60,
  maxCommitSecs: 7 * 86_400,
  minMarketSecs: 300,
  maxMarketSecs: 30 * 86_400,
  minCommitRaw: 1_000_000n,
  launchHeadroomSecs: 300,
  nameMaxBytes: 64,
} as const;

/** Application safety margin between commitment close and trading end. */
export const MIN_TRADING_WINDOW_SECS = 600;
/** Allowed difference between planned and fetched chain timestamps. */
export const TIMING_TOLERANCE_SECS = 300;

export function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

const httpsUrl = z
  .string()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    } catch {
      return false;
    }
  }, "Use a full https:// URL.");

export const briefSchema = z
  .object({
    schemaVersion: z.literal(BRIEF_SCHEMA_VERSION),
    network: z.enum(["devnet", "mainnet"]),
    genesisHash: z.string(),
    program: z.string(),
    collateralMint: z.string(),
    communityId: z.uuid(),
    requestId: z.uuid(),
    requestRevision: z.number().int().positive(),
    campaignId: z.uuid(),
    question: z.string().min(10).max(240),
    onChainName: z
      .string()
      .min(1)
      .refine((v) => utf8Length(v) <= LIMITS.nameMaxBytes, "The on-chain name must be 64 bytes or fewer."),
    yesCondition: z.string().min(10).max(1000),
    noCondition: z.string().min(10).max(1000),
    eventCutoff: z.iso.datetime(),
    plannedCommitEnd: z.iso.datetime(),
    plannedTradingEnd: z.iso.datetime(),
    displayTimeZone: z.string().min(1).max(64),
    sources: z.array(httpsUrl).min(1).max(5),
    sourcePolicy: z.string().min(10).max(1000),
    postponementRule: z.string().min(10).max(1000),
    authority: z.string().min(32).max(44),
    minTotalRaw: z.string().regex(/^[1-9]\d{0,19}$/),
    commitDurationSecs: z.number().int().min(LIMITS.minCommitSecs).max(LIMITS.maxCommitSecs),
    marketDurationSecs: z.number().int().min(LIMITS.minMarketSecs).max(LIMITS.maxMarketSecs),
    timingToleranceSecs: z.number().int().min(0).max(3600),
    riskVersion: z.string(),
    owner: z.string().min(32).max(44),
  })
  .strict();

export type Brief = z.infer<typeof briefSchema>;

export function briefCanonical(brief: Brief): string {
  return canonicalize(brief as unknown as Json);
}

export function briefHash(brief: Brief): string {
  return sha256Hex(briefCanonical(brief));
}

/** Check that a brief matches the network configuration it claims. */
export function assertBriefNetwork(brief: Brief, network: Network, collateralMint: string): void {
  const config = NETWORKS[network];
  if (
    brief.network !== network ||
    brief.genesisHash !== config.genesisHash ||
    brief.program !== config.programId ||
    brief.collateralMint !== collateralMint
  ) {
    throw new Error("The brief does not match this network configuration.");
  }
}

export function briefSigningMessage(input: {
  network: Network;
  origin: string;
  campaignId: string;
  hash: string;
}): string {
  return [
    "OpenCall market brief",
    "Message version: 1",
    `Network: ${input.network}`,
    `Origin: ${input.origin}`,
    `Campaign: ${input.campaignId}`,
    `Brief SHA-256: ${input.hash}`,
    "Signing this publishes these rules. It does not move funds.",
  ].join("\n");
}

/** Memo placed in the same transaction as vault creation. */
export function briefMemo(campaignId: string, hash: string): string {
  return `opencall:brief:v1:${campaignId}:${hash}`;
}

export interface PublicationReceipt {
  version: 1;
  network: Network;
  campaignId: string;
  briefHash: string;
  vault: string;
  creationSignature: string;
  commitEndTs: number;
  marketEndTs: number;
  minTotalRaw: string;
  authority: string;
  collateralMint: string;
  binding: "memo-in-creation-transaction";
}

export function receiptCanonical(receipt: PublicationReceipt): string {
  return canonicalize(receipt as unknown as Json);
}

export function resolutionMessage(input: {
  network: Network;
  origin: string;
  campaignId: string;
  market: string;
  side: "yes" | "no";
  briefHash: string;
  rationaleHash: string;
  evidenceIds: string[];
}): string {
  return [
    "OpenCall resolution intent",
    "Message version: 1",
    `Network: ${input.network}`,
    `Origin: ${input.origin}`,
    `Campaign: ${input.campaignId}`,
    `Market: ${input.market}`,
    `Outcome: ${input.side.toUpperCase()}`,
    `Brief SHA-256: ${input.briefHash}`,
    `Rationale SHA-256: ${input.rationaleHash}`,
    `Evidence: ${[...input.evidenceIds].sort().join(",") || "none"}`,
  ].join("\n");
}

export function authMessage(input: {
  origin: string;
  network: Network;
  wallet: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  return [
    "OpenCall sign-in",
    "Sign this message to verify your wallet. It does not move funds.",
    "",
    `Origin: ${input.origin}`,
    `Network: ${input.network}`,
    `Genesis: ${NETWORKS[input.network].genesisHash}`,
    `Wallet: ${input.wallet}`,
    `Nonce: ${input.nonce}`,
    `Issued At: ${input.issuedAt}`,
    `Expires At: ${input.expiresAt}`,
  ].join("\n");
}
