// PostgreSQL schema. Chain is authoritative for money; these tables hold editorial state,
// operational attempts and verified projections.
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const at = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const created = () => at("created_at").notNull().defaultNow();
const updated = () => at("updated_at").notNull().defaultNow();
const net = () => text("network").notNull();
const u64 = (name: string) => numeric(name, { precision: 20, scale: 0 });
const u128 = (name: string) => numeric(name, { precision: 39, scale: 0 });
const slot = (name: string) => bigint(name, { mode: "number" });
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    network: net(),
    pubkey: text("pubkey").notNull(),
    displayName: text("display_name"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("wallets_network_pubkey").on(t.network, t.pubkey)],
);

export const authChallenges = pgTable(
  "auth_challenges",
  {
    id: id(),
    nonceHash: text("nonce_hash").notNull(),
    network: net(),
    pubkey: text("pubkey").notNull(),
    origin: text("origin").notNull(),
    message: text("message").notNull(),
    expiresAt: at("expires_at").notNull(),
    usedAt: at("used_at"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("auth_challenges_nonce").on(t.nonceHash), index("auth_challenges_expiry").on(t.expiresAt)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    csrfToken: text("csrf_token").notNull(),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id, { onDelete: "cascade" }),
    expiresAt: at("expires_at").notNull(),
    lastSeen: at("last_seen").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("sessions_token").on(t.tokenHash), index("sessions_expiry").on(t.expiresAt)],
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: id(),
    network: net(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    logoKey: text("logo_key"),
    accent: text("accent").notNull().default("#D3F36C"),
    ownerWalletId: uuid("owner_wallet_id").notNull().references(() => wallets.id),
    status: text("status").notNull().default("active"),
    classification: text("classification").notNull().default("unclassified"),
    version: integer("version").notNull().default(0),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("workspaces_network_slug").on(t.network, t.slug),
    check("workspaces_status", sql`${t.status} in ('active','archived')`),
  ],
);

/** Previous slugs keep redirecting after a safe rename. */
export const workspaceSlugAliases = pgTable(
  "workspace_slug_aliases",
  { network: net(), slug: text("slug").notNull(), workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id), createdAt: created() },
  (t) => [primaryKey({ columns: [t.network, t.slug] })],
);

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    role: text("role").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("memberships_pair").on(t.workspaceId, t.walletId),
    uniqueIndex("memberships_one_owner").on(t.workspaceId).where(sql`role = 'owner' and status = 'active'`),
    check("memberships_role", sql`${t.role} in ('owner','moderator')`),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    tokenHash: text("token_hash").notNull(),
    role: text("role").notNull().default("moderator"),
    intendedWallet: text("intended_wallet"),
    expiresAt: at("expires_at").notNull(),
    acceptedBy: uuid("accepted_by").references(() => wallets.id),
    acceptedAt: at("accepted_at"),
    revokedAt: at("revoked_at"),
    createdBy: uuid("created_by").notNull().references(() => wallets.id),
    createdAt: created(),
  },
  (t) => [uniqueIndex("invitations_token").on(t.tokenHash), index("invitations_workspace").on(t.workspaceId)],
);

export const ownershipTransfers = pgTable(
  "ownership_transfers",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    currentOwner: uuid("current_owner").notNull().references(() => wallets.id),
    intendedOwner: text("intended_owner").notNull(),
    expiresAt: at("expires_at").notNull(),
    acceptedAt: at("accepted_at"),
    revokedAt: at("revoked_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("ownership_one_pending").on(t.workspaceId).where(sql`accepted_at is null and revoked_at is null`),
  ],
);

export const requests = pgTable(
  "requests",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    authorId: uuid("author_id").notNull().references(() => wallets.id),
    status: text("status").notNull().default("submitted"),
    revision: integer("revision").notNull().default(1),
    normalizedHash: text("normalized_hash").notNull(),
    eventCutoff: at("event_cutoff").notNull(),
    decisionReason: text("decision_reason"),
    decidedBy: uuid("decided_by").references(() => wallets.id),
    decidedAt: at("decided_at"),
    hidden: boolean("hidden").notNull().default(false),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index("requests_workspace_status").on(t.workspaceId, t.status, t.createdAt),
    index("requests_duplicate").on(t.workspaceId, t.normalizedHash),
    check("requests_status", sql`${t.status} in ('submitted','in_review','approved','declined')`),
  ],
);

export const requestRevisions = pgTable(
  "request_revisions",
  {
    id: id(),
    requestId: uuid("request_id").notNull().references(() => requests.id),
    rev: integer("rev").notNull(),
    question: text("question").notNull(),
    context: text("context").notNull(),
    category: text("category").notNull(),
    sources: jsonb("sources").$type<string[]>().notNull(),
    excerpt: text("excerpt").notNull().default(""),
    proposedYes: text("proposed_yes").notNull(),
    proposedNo: text("proposed_no").notNull(),
    eventCutoff: at("event_cutoff").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("request_revisions_rev").on(t.requestId, t.rev)],
);

export const requestSupports = pgTable(
  "request_supports",
  {
    requestId: uuid("request_id").notNull().references(() => requests.id),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.requestId, t.walletId] })],
);

export const follows = pgTable(
  "follows",
  {
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    network: net(),
    createdAt: created(),
  },
  (t) => [
    primaryKey({ columns: [t.walletId, t.targetType, t.targetId] }),
    index("follows_target").on(t.targetType, t.targetId),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    requestId: uuid("request_id").notNull().references(() => requests.id),
    authorId: uuid("author_id").notNull().references(() => wallets.id),
    body: text("body").notNull(),
    revision: integer("revision").notNull().default(1),
    moderationState: text("moderation_state").notNull().default("visible"),
    parentId: uuid("parent_id"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index("comments_request").on(t.requestId, t.createdAt)],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    network: net(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reporterId: uuid("reporter_id").notNull().references(() => wallets.id),
    reason: text("reason").notNull(),
    resolvedAt: at("resolved_at"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("reports_once").on(t.targetType, t.targetId, t.reporterId)],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    requestId: uuid("request_id").notNull().references(() => requests.id),
    predecessorId: uuid("predecessor_id"),
    network: net(),
    program: text("program").notNull(),
    collateralMint: text("collateral_mint").notNull(),
    draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
    question: text("question").notNull(),
    publication: text("publication").notNull().default("draft"),
    lifecycle: text("lifecycle").notNull().default("draft"),
    authority: text("authority").notNull(),
    vaultId: u64("vault_id"),
    vaultPda: text("vault_pda"),
    marketPda: text("market_pda"),
    /** Outcome token mints, recorded from the market account so holdings can be found by mint. */
    yesMint: text("yes_mint"),
    noMint: text("no_mint"),
    creationSignature: text("creation_signature"),
    launchSignature: text("launch_signature"),
    commitEndTs: bigint("commit_end_ts", { mode: "number" }),
    marketEndTs: bigint("market_end_ts", { mode: "number" }),
    minTotalRaw: u64("min_total_raw").notNull(),
    lastSlot: slot("last_slot"),
    lastVerifiedAt: at("last_verified_at"),
    chainFreshness: text("chain_freshness").notNull().default("unavailable"),
    quarantineReason: text("quarantine_reason"),
    launchBlockedReason: text("launch_blocked_reason"),
    hidden: boolean("hidden").notNull().default(false),
    createdBy: uuid("created_by").notNull().references(() => wallets.id),
    publishedAt: at("published_at"),
    launchedAt: at("launched_at"),
    resolvedAt: at("resolved_at"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("campaigns_vault").on(t.network, t.program, t.vaultPda),
    uniqueIndex("campaigns_market").on(t.network, t.program, t.marketPda),
    index("campaigns_status").on(t.network, t.lifecycle, t.commitEndTs),
    index("campaigns_workspace").on(t.workspaceId, t.createdAt),
    index("campaigns_yes_mint").on(t.network, t.yesMint),
    index("campaigns_no_mint").on(t.network, t.noMint),
  ],
);

export const briefs = pgTable(
  "briefs",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    version: integer("version").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    canonicalBytes: text("canonical_bytes").notNull(),
    hash: text("hash").notNull(),
    authorityPubkey: text("authority_pubkey").notNull(),
    signedMessage: text("signed_message").notNull(),
    signature: text("signature").notNull(),
    riskVersion: text("risk_version").notNull(),
    signedAt: at("signed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("briefs_version").on(t.campaignId, t.version)],
);

export const publicationReceipts = pgTable(
  "publication_receipts",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    briefHash: text("brief_hash").notNull(),
    vaultPda: text("vault_pda").notNull(),
    creationSignature: text("creation_signature").notNull(),
    canonicalBytes: text("canonical_bytes").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("publication_receipts_campaign").on(t.campaignId)],
);

export const vaultSnapshots = pgTable(
  "vault_snapshots",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    slot: slot("slot").notNull(),
    blockTime: bigint("block_time", { mode: "number" }).notNull(),
    yesRaw: u64("yes_raw").notNull(),
    noRaw: u64("no_raw").notNull(),
    minTotalRaw: u64("min_total_raw").notNull(),
    commitCount: integer("commit_count").notNull(),
    commitEndTs: bigint("commit_end_ts", { mode: "number" }).notNull(),
    marketEndTs: bigint("market_end_ts", { mode: "number" }).notNull(),
    launched: boolean("launched").notNull(),
    openingPriceBps: integer("opening_price_bps").notNull(),
    linkedMarket: text("linked_market"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    commitmentLevel: text("commitment_level").notNull().default("confirmed"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("vault_snapshots_slot").on(t.campaignId, t.slot, t.commitmentLevel), index("vault_snapshots_latest").on(t.campaignId, t.slot)],
);

export const marketSnapshots = pgTable(
  "market_snapshots",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    slot: slot("slot").notNull(),
    blockTime: bigint("block_time", { mode: "number" }).notNull(),
    reserveYesBits: u128("reserve_yes_bits").notNull(),
    reserveNoBits: u128("reserve_no_bits").notNull(),
    totalSharesBits: u128("total_shares_bits").notNull(),
    resolved: boolean("resolved").notNull(),
    winningSide: integer("winning_side").notNull(),
    authority: text("authority").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("market_snapshots_slot").on(t.campaignId, t.slot), index("market_snapshots_latest").on(t.campaignId, t.slot)],
);

export const positionSnapshots = pgTable(
  "position_snapshots",
  {
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    slot: slot("slot").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    verifiedAt: at("verified_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.walletId] })],
);

export const priceSamples = pgTable(
  "price_samples",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    observedAt: at("observed_at").notNull(),
    slot: slot("slot").notNull(),
    priceBps: integer("price_bps").notNull(),
    method: text("method").notNull(),
  },
  (t) => [uniqueIndex("price_samples_slot").on(t.campaignId, t.slot), index("price_samples_time").on(t.campaignId, t.observedAt)],
);

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    network: net(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    wallet: text("wallet"),
    direction: text("direction").notNull(),
    amountInRaw: u64("amount_in_raw").notNull(),
    estimatedOutRaw: u64("estimated_out_raw").notNull(),
    minOutRaw: u64("min_out_raw").notNull(),
    reserveFingerprint: text("reserve_fingerprint").notNull(),
    slot: slot("slot").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: created(),
  },
  (t) => [index("quotes_expiry").on(t.expiresAt)],
);

export const txOperations = pgTable(
  "tx_operations",
  {
    id: id(),
    network: net(),
    campaignId: uuid("campaign_id").references(() => campaigns.id),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    expected: jsonb("expected").$type<Record<string, string>>().notNull(),
    preState: jsonb("pre_state").$type<Record<string, unknown>>(),
    postcondition: jsonb("postcondition").$type<Record<string, unknown>>(),
    preparedTx: text("prepared_tx").notNull(),
    messageHash: text("message_hash").notNull(),
    status: text("status").notNull().default("prepared"),
    signature: text("signature"),
    signedTx: bytea("signed_tx"),
    blockhash: text("blockhash").notNull(),
    lastValidHeight: bigint("last_valid_height", { mode: "number" }).notNull(),
    error: text("error"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    uniqueIndex("tx_operations_idem").on(t.network, t.actor, t.idempotencyKey),
    uniqueIndex("tx_operations_signature").on(t.network, t.signature).where(sql`signature is not null`),
    index("tx_operations_actor").on(t.network, t.actor, t.createdAt),
    index("tx_operations_open").on(t.status),
  ],
);

export const chainTransactions = pgTable(
  "chain_transactions",
  {
    network: net(),
    signature: text("signature").notNull(),
    slot: slot("slot").notNull(),
    blockTime: at("block_time"),
    status: text("status").notNull(),
    err: jsonb("err"),
    feeLamports: bigint("fee_lamports", { mode: "number" }),
    finality: text("finality").notNull(),
    observedAt: at("observed_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.network, t.signature] })],
);

export const chainEvents = pgTable(
  "chain_events",
  {
    id: id(),
    network: net(),
    signature: text("signature").notNull(),
    instructionIndex: integer("instruction_index").notNull(),
    eventType: text("event_type").notNull(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    actor: text("actor").notNull(),
    detail: text("detail"),
    inputRaw: u64("input_raw"),
    outputRaw: u64("output_raw"),
    collateralRaw: u64("collateral_raw"),
    feeDaoRaw: u64("fee_dao_raw"),
    feeCreatorRaw: u64("fee_creator_raw"),
    mint: text("mint").notNull(),
    provenance: text("provenance").notNull(),
    attributed: boolean("attributed").notNull().default(false),
    slot: slot("slot").notNull(),
    blockTime: at("block_time"),
    finality: text("finality").notNull(),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("chain_events_unique").on(t.network, t.signature, t.instructionIndex),
    index("chain_events_campaign").on(t.campaignId, t.eventType, t.blockTime),
    index("chain_events_actor").on(t.network, t.actor, t.blockTime),
  ],
);

export const indexCursors = pgTable(
  "index_cursors",
  {
    network: net(),
    scopeAddress: text("scope_address").notNull(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    cursorSignature: text("cursor_signature"),
    highWaterSlot: slot("high_water_slot"),
    lastSuccess: at("last_success"),
    gapStatus: text("gap_status").notNull().default("none"),
  },
  (t) => [primaryKey({ columns: [t.network, t.scopeAddress] })],
);

export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    network: net(),
    campaignId: uuid("campaign_id").references(() => campaigns.id),
    type: text("type").notNull(),
    logicalKey: text("logical_key").notNull(),
    state: text("state").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    runAfter: at("run_after").notNull().defaultNow(),
    leaseUntil: at("lease_until"),
    leaseOwner: text("lease_owner"),
    lastError: text("last_error"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("jobs_logical").on(t.logicalKey), index("jobs_runnable").on(t.type, t.state, t.runAfter)],
);

export const jobAttempts = pgTable(
  "job_attempts",
  {
    id: id(),
    jobId: uuid("job_id").notNull().references(() => jobs.id),
    attemptNo: integer("attempt_no").notNull(),
    signature: text("signature"),
    blockhash: text("blockhash"),
    expiryHeight: bigint("expiry_height", { mode: "number" }),
    state: text("state").notNull(),
    error: text("error"),
    timing: jsonb("timing").$type<Record<string, number>>(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("job_attempts_no").on(t.jobId, t.attemptNo)],
);

export const resolutionEvidence = pgTable(
  "resolution_evidence",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    authorId: uuid("author_id").notNull().references(() => wallets.id),
    sourceUrl: text("source_url").notNull(),
    observedAt: at("observed_at").notNull(),
    body: text("body").notNull(),
    contentHash: text("content_hash").notNull(),
    proposedSide: text("proposed_side").notNull(),
    moderationState: text("moderation_state").notNull().default("pending"),
    parentId: uuid("parent_id"),
    reviewedBy: uuid("reviewed_by").references(() => wallets.id),
    reviewedAt: at("reviewed_at"),
    createdAt: created(),
  },
  (t) => [index("evidence_campaign").on(t.campaignId, t.createdAt)],
);

export const resolutionIntents = pgTable(
  "resolution_intents",
  {
    id: id(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
    authority: text("authority").notNull(),
    evidenceIds: jsonb("evidence_ids").$type<string[]>().notNull(),
    side: text("side").notNull(),
    rationale: text("rationale").notNull(),
    briefHash: text("brief_hash").notNull(),
    signedMessage: text("signed_message").notNull(),
    signature: text("signature").notNull(),
    operationId: uuid("operation_id"),
    resultingSignature: text("resulting_signature"),
    createdAt: created(),
  },
  (t) => [index("resolution_intents_campaign").on(t.campaignId)],
);

export const outbox = pgTable(
  "outbox",
  {
    id: id(),
    eventKey: text("event_key").notNull(),
    network: net(),
    eventType: text("event_type").notNull(),
    aggregateId: uuid("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    state: text("state").notNull().default("ready"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("outbox_key").on(t.eventKey), index("outbox_ready").on(t.state, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    eventKey: text("event_key").notNull(),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    network: net(),
    messageKey: text("message_key").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull(),
    readAt: at("read_at"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("notifications_once").on(t.eventKey, t.walletId), index("notifications_wallet").on(t.walletId, t.createdAt)],
);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    eventType: text("event_type").notNull(),
    enabled: boolean("enabled").notNull(),
  },
  (t) => [primaryKey({ columns: [t.walletId, t.eventType] })],
);

export const webhookEndpoints = pgTable(
  "webhook_endpoints",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    type: text("type").notNull(),
    encryptedUrl: text("encrypted_url").notNull(),
    encryptedSecret: text("encrypted_secret"),
    maskedUrl: text("masked_url").notNull(),
    active: boolean("active").notNull().default(true),
    createdBy: uuid("created_by").notNull().references(() => wallets.id),
    createdAt: created(),
  },
  (t) => [index("webhooks_workspace").on(t.workspaceId)],
);

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: id(),
    endpointId: uuid("endpoint_id").notNull().references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    eventKey: text("event_key").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    state: text("state").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttempt: at("next_attempt").notNull().defaultNow(),
    responseCode: integer("response_code"),
    lastError: text("last_error"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex("webhook_deliveries_once").on(t.endpointId, t.eventKey), index("webhook_deliveries_retry").on(t.state, t.nextAttempt)],
);

export const uploads = pgTable("uploads", {
  key: text("key").primaryKey(),
  workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  createdBy: uuid("created_by").notNull().references(() => wallets.id),
  createdAt: created(),
});

/** Object storage fallback for deployments without an S3-compatible bucket. */
export const objects = pgTable("objects", {
  key: text("key").primaryKey(),
  contentType: text("content_type").notNull(),
  bytes: bytea("bytes").notNull(),
  createdAt: created(),
});

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    workspaceId: uuid("workspace_id"),
    network: net(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>(),
    reason: text("reason"),
    requestId: text("request_id"),
    createdAt: created(),
  },
  (t) => [index("audit_workspace").on(t.workspaceId, t.createdAt)],
);

export const pilotSessions = pgTable("pilot_sessions", {
  id: id(),
  network: net(),
  cohort: text("cohort").notNull(),
  pseudonym: text("pseudonym").notNull(),
  workspaceId: uuid("workspace_id").references(() => workspaces.id),
  role: text("role").notNull(),
  tasks: jsonb("tasks").$type<unknown[]>().notNull(),
  consentAt: at("consent_at").notNull(),
  feedbackSummary: text("feedback_summary").notNull().default(""),
  classification: text("classification").notNull(),
  createdAt: created(),
});

export const writePolicies = pgTable("write_policies", {
  network: text("network").primaryKey(),
  paused: boolean("paused").notNull().default(false),
  reason: text("reason"),
  updatedBy: text("updated_by"),
  updatedAt: updated(),
});

export const serviceHealth = pgTable(
  "service_health",
  {
    network: net(),
    service: text("service").notNull(),
    lastOk: at("last_ok"),
    lastError: text("last_error"),
    detail: jsonb("detail").$type<Record<string, unknown>>(),
    checkedAt: at("checked_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.network, t.service] })],
);

/** Devnet starter kits: test SOL and test collateral sent once per wallet. */
export const starterKits = pgTable(
  "starter_kits",
  {
    id: id(),
    network: net(),
    wallet: text("wallet").notNull(),
    ipHash: text("ip_hash").notNull(),
    lamports: u64("lamports").notNull(),
    collateralRaw: u64("collateral_raw").notNull(),
    status: text("status").notNull().default("pending"),
    /** Saved before broadcast, so a retry can check whether an earlier send landed. */
    signature: text("signature"),
    /** The signed transaction cannot land after this block height. */
    lastValidBlockHeight: u64("last_valid_block_height"),
    error: text("error"),
    createdAt: created(),
  },
  (t) => [uniqueIndex("starter_kits_network_wallet").on(t.network, t.wallet), index("starter_kits_ip_created").on(t.ipHash, t.createdAt)],
);
