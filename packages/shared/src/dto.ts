// Response shapes returned by the API and consumed by the web app.
import type { Decision, Freshness, PublicationState } from "./lifecycle";
import type { Network, NetworkConfig } from "./network";
import type { SwapDirectionName, OperationAction } from "./schemas";

/**
 * Who produced a workspace's activity. `qa`: automated test runs. `staff`: campaigns the OpenCall team
 * runs so visitors have something open to try. `unclassified`: everyone else.
 */
export type Classification = "qa" | "staff" | "unclassified";
export const isClassification = (v: unknown): v is Classification => v === "qa" || v === "staff" || v === "unclassified";

export interface ApiMeta {
  requestId: string;
  network?: Network;
  asOf: string;
  slot?: number;
  freshness?: Freshness;
  nextCursor?: string | null;
}
export interface ApiSuccess<T> {
  data: T;
  meta: ApiMeta;
}
export interface ApiFailure {
  error: { code: string; message: string; retryable: boolean; requestId: string; details?: unknown };
}

export type Role = "owner" | "moderator" | "member";

export interface ConfigDto extends NetworkConfig {
  writesEnabled: boolean;
  writesPausedReason: string | null;
  appOrigin: string;
  faucetUrl: string | null;
  /** Test SOL and test collateral sent once to a newly signed-in devnet wallet, when enabled. */
  starterKit: { lamports: number; collateralRaw: number } | null;
  releaseSha: string;
}

export interface StarterKitDto {
  status: "sent" | "not_needed" | "already_claimed";
  signature: string | null;
  lamports: string;
  collateralRaw: string;
}

export interface MeDto {
  wallet: string;
  displayName: string | null;
  csrfToken: string;
  isPlatformOperator: boolean;
  memberships: { workspaceId: string; slug: string; name: string; role: Role }[];
}

export interface WorkspaceDto {
  id: string;
  slug: string;
  name: string;
  description: string;
  accent: string;
  logoUrl: string | null;
  status: "active" | "archived";
  version: number;
  createdAt: string;
  role: Role | null;
  following: boolean;
  stats: { requests: number; campaigns: number; launched: number; followers: number };
}

export interface RequestDto {
  id: string;
  workspaceId: string;
  workspaceSlug: string;
  author: string;
  status: "submitted" | "in_review" | "approved" | "declined";
  revision: number;
  question: string;
  context: string;
  category: string;
  sources: string[];
  excerpt: string;
  proposedYes: string;
  proposedNo: string;
  eventCutoff: string;
  decisionReason: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  supportCount: number;
  supported: boolean;
  following: boolean;
  createdAt: string;
  duplicates: { id: string; question: string; status: string }[];
  campaigns: { id: string; question: string; state: string }[];
  revisions?: { rev: number; question: string; createdAt: string }[];
}

export interface CommentDto {
  id: string;
  author: string;
  body: string | null;
  removed: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface VaultDto {
  address: string;
  authority: string;
  mint: string;
  yesRaw: string;
  noRaw: string;
  minTotalRaw: string;
  commitCount: number;
  commitEndTs: number;
  marketEndTs: number;
  launched: boolean;
  openingPriceBps: number | null;
}

export interface MarketDto {
  address: string;
  authority: string;
  yesMint: string;
  noMint: string;
  endTs: number;
  resolved: boolean;
  winningSide: number;
  priceYes: number | null;
  reserveYesRaw: string;
  reserveNoRaw: string;
  totalSharesBits: string;
  liquidityRaw: string;
}

export interface CampaignSummaryDto {
  id: string;
  workspaceSlug: string;
  workspaceName: string;
  workspaceAccent: string;
  workspaceLogoUrl: string | null;
  question: string;
  publication: PublicationState;
  state: Decision["state"];
  stateLabel: string;
  freshness: Freshness;
  yesRaw: string | null;
  noRaw: string | null;
  minTotalRaw: string;
  commitEndTs: number | null;
  marketEndTs: number | null;
  priceYes: number | null;
  createdAt: string;
  /** True for automated QA runs and for team-run campaigns: never counted as community use. */
  qa: boolean;
  classification: Classification;
}

export interface CampaignDto extends CampaignSummaryDto {
  network: Network;
  requestId: string;
  predecessorId: string | null;
  role: Role | null;
  isAuthority: boolean;
  brief: Record<string, unknown> | null;
  briefHash: string | null;
  briefSignature: string | null;
  briefVersion: number;
  draft: Record<string, unknown> | null;
  authority: string;
  vault: VaultDto | null;
  market: MarketDto | null;
  vaultAddress: string | null;
  marketAddress: string | null;
  creationSignature: string | null;
  launchSignature: string | null;
  decision: Decision;
  chainNow: number | null;
  lastSlot: number | null;
  lastVerifiedAt: string | null;
  quarantineReason: string | null;
  keeper: { state: string; attempts: number; lastError: string | null; runAfter: string | null } | null;
}

export interface PositionDto {
  commit: { yesRaw: string; noRaw: string; claimed: boolean; refundableRaw: string } | null;
  lp: {
    sharesBits: string;
    collateralDepositedRaw: string;
    pendingYesRaw: string;
    pendingNoRaw: string;
  } | null;
  yesRaw: string;
  noRaw: string;
  collateralRaw: string;
  solLamports: string;
  slot: number;
}

export interface QuoteDto {
  quoteId: string;
  direction: SwapDirectionName;
  amountInRaw: string;
  estimatedOutRaw: string;
  minOutRaw: string;
  feeRaw: string;
  priceImpactBps: number | null;
  priceImpactMethod: string;
  priceYes: number;
  slippageBps: number;
  slot: number;
  asOf: string;
  expiresAt: string;
}

export type OperationStatus =
  | "prepared"
  | "signed"
  | "broadcast"
  | "broadcast_unknown"
  | "confirmed"
  | "finalized"
  | "confirmed_failed"
  | "expired_unlanded"
  | "rejected"
  | "mismatch";

export interface OperationDto {
  id: string;
  action: OperationAction;
  campaignId: string | null;
  status: OperationStatus;
  signature: string | null;
  error: string | null;
  postcondition: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface PreparedDto {
  operationId: string;
  action: OperationAction;
  transaction: string;
  messageHash: string;
  summary: string[];
  feePayer: string;
  programId: string;
  mint: string;
  expected: Record<string, string>;
  blockhash: string;
  lastValidBlockHeight: number;
  expiresAt: string;
  estimatedFeeLamports: number;
  simulation: { ok: boolean; unitsConsumed: number | null };
}

export interface ChainEventDto {
  signature: string;
  slot: number;
  blockTime: string | null;
  type: string;
  actor: string;
  campaignId: string | null;
  question: string | null;
  inputRaw: string | null;
  outputRaw: string | null;
  feeDaoRaw: string | null;
  feeCreatorRaw: string | null;
  finality: string;
  status: "success" | "failed";
  qa: boolean;
  classification: Classification;
  attributed: boolean;
}

export interface NotificationDto {
  id: string;
  messageKey: string;
  title: string;
  href: string | null;
  createdAt: string;
  readAt: string | null;
}
