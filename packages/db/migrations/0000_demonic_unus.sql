CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid,
	"network" text NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"details" jsonb,
	"reason" text,
	"request_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auth_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nonce_hash" text NOT NULL,
	"network" text NOT NULL,
	"pubkey" text NOT NULL,
	"origin" text NOT NULL,
	"message" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "briefs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"schema_version" integer NOT NULL,
	"canonical_bytes" text NOT NULL,
	"hash" text NOT NULL,
	"authority_pubkey" text NOT NULL,
	"signed_message" text NOT NULL,
	"signature" text NOT NULL,
	"risk_version" text NOT NULL,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"predecessor_id" uuid,
	"network" text NOT NULL,
	"program" text NOT NULL,
	"collateral_mint" text NOT NULL,
	"draft" jsonb NOT NULL,
	"question" text NOT NULL,
	"publication" text DEFAULT 'draft' NOT NULL,
	"lifecycle" text DEFAULT 'draft' NOT NULL,
	"authority" text NOT NULL,
	"vault_id" numeric(20, 0),
	"vault_pda" text,
	"market_pda" text,
	"creation_signature" text,
	"launch_signature" text,
	"commit_end_ts" bigint,
	"market_end_ts" bigint,
	"min_total_raw" numeric(20, 0) NOT NULL,
	"last_slot" bigint,
	"last_verified_at" timestamp with time zone,
	"chain_freshness" text DEFAULT 'unavailable' NOT NULL,
	"quarantine_reason" text,
	"launch_blocked_reason" text,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_by" uuid NOT NULL,
	"published_at" timestamp with time zone,
	"launched_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chain_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"signature" text NOT NULL,
	"instruction_index" integer NOT NULL,
	"event_type" text NOT NULL,
	"campaign_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"detail" text,
	"input_raw" numeric(20, 0),
	"output_raw" numeric(20, 0),
	"collateral_raw" numeric(20, 0),
	"fee_dao_raw" numeric(20, 0),
	"fee_creator_raw" numeric(20, 0),
	"mint" text NOT NULL,
	"provenance" text NOT NULL,
	"attributed" boolean DEFAULT false NOT NULL,
	"slot" bigint NOT NULL,
	"block_time" timestamp with time zone,
	"finality" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chain_transactions" (
	"network" text NOT NULL,
	"signature" text NOT NULL,
	"slot" bigint NOT NULL,
	"block_time" timestamp with time zone,
	"status" text NOT NULL,
	"err" jsonb,
	"fee_lamports" bigint,
	"finality" text NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chain_transactions_network_signature_pk" PRIMARY KEY("network","signature")
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"moderation_state" text DEFAULT 'visible' NOT NULL,
	"parent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "follows" (
	"wallet_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"network" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follows_wallet_id_target_type_target_id_pk" PRIMARY KEY("wallet_id","target_type","target_id")
);
--> statement-breakpoint
CREATE TABLE "index_cursors" (
	"network" text NOT NULL,
	"scope_address" text NOT NULL,
	"campaign_id" uuid NOT NULL,
	"cursor_signature" text,
	"high_water_slot" bigint,
	"last_success" timestamp with time zone,
	"gap_status" text DEFAULT 'none' NOT NULL,
	CONSTRAINT "index_cursors_network_scope_address_pk" PRIMARY KEY("network","scope_address")
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"role" text DEFAULT 'moderator' NOT NULL,
	"intended_wallet" text,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by" uuid,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"attempt_no" integer NOT NULL,
	"signature" text,
	"blockhash" text,
	"expiry_height" bigint,
	"state" text NOT NULL,
	"error" text,
	"timing" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"campaign_id" uuid,
	"type" text NOT NULL,
	"logical_key" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"lease_owner" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "market_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"slot" bigint NOT NULL,
	"block_time" bigint NOT NULL,
	"reserve_yes_bits" numeric(39, 0) NOT NULL,
	"reserve_no_bits" numeric(39, 0) NOT NULL,
	"total_shares_bits" numeric(39, 0) NOT NULL,
	"resolved" boolean NOT NULL,
	"winning_side" integer NOT NULL,
	"authority" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"role" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_role" CHECK ("memberships"."role" in ('owner','moderator'))
);
--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"wallet_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "notification_preferences_wallet_id_event_type_pk" PRIMARY KEY("wallet_id","event_type")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_key" text NOT NULL,
	"wallet_id" uuid NOT NULL,
	"network" text NOT NULL,
	"message_key" text NOT NULL,
	"data" jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "objects" (
	"key" text PRIMARY KEY NOT NULL,
	"content_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_key" text NOT NULL,
	"network" text NOT NULL,
	"event_type" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"state" text DEFAULT 'ready' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ownership_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"current_owner" uuid NOT NULL,
	"intended_owner" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pilot_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"cohort" text NOT NULL,
	"pseudonym" text NOT NULL,
	"workspace_id" uuid,
	"role" text NOT NULL,
	"tasks" jsonb NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"feedback_summary" text DEFAULT '' NOT NULL,
	"classification" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "position_snapshots" (
	"campaign_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"slot" bigint NOT NULL,
	"data" jsonb NOT NULL,
	"verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "position_snapshots_campaign_id_wallet_id_pk" PRIMARY KEY("campaign_id","wallet_id")
);
--> statement-breakpoint
CREATE TABLE "price_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"slot" bigint NOT NULL,
	"price_bps" integer NOT NULL,
	"method" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publication_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"brief_hash" text NOT NULL,
	"vault_pda" text NOT NULL,
	"creation_signature" text NOT NULL,
	"canonical_bytes" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"campaign_id" uuid NOT NULL,
	"wallet" text,
	"direction" text NOT NULL,
	"amount_in_raw" numeric(20, 0) NOT NULL,
	"estimated_out_raw" numeric(20, 0) NOT NULL,
	"min_out_raw" numeric(20, 0) NOT NULL,
	"reserve_fingerprint" text NOT NULL,
	"slot" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"reporter_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"rev" integer NOT NULL,
	"question" text NOT NULL,
	"context" text NOT NULL,
	"category" text NOT NULL,
	"sources" jsonb NOT NULL,
	"excerpt" text DEFAULT '' NOT NULL,
	"proposed_yes" text NOT NULL,
	"proposed_no" text NOT NULL,
	"event_cutoff" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "request_supports" (
	"request_id" uuid NOT NULL,
	"wallet_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_supports_request_id_wallet_id_pk" PRIMARY KEY("request_id","wallet_id")
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"normalized_hash" text NOT NULL,
	"event_cutoff" timestamp with time zone NOT NULL,
	"decision_reason" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requests_status" CHECK ("requests"."status" in ('submitted','in_review','approved','declined'))
);
--> statement-breakpoint
CREATE TABLE "resolution_evidence" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"source_url" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"body" text NOT NULL,
	"content_hash" text NOT NULL,
	"proposed_side" text NOT NULL,
	"moderation_state" text DEFAULT 'pending' NOT NULL,
	"parent_id" uuid,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resolution_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"authority" text NOT NULL,
	"evidence_ids" jsonb NOT NULL,
	"side" text NOT NULL,
	"rationale" text NOT NULL,
	"brief_hash" text NOT NULL,
	"signed_message" text NOT NULL,
	"signature" text NOT NULL,
	"operation_id" uuid,
	"resulting_signature" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_health" (
	"network" text NOT NULL,
	"service" text NOT NULL,
	"last_ok" timestamp with time zone,
	"last_error" text,
	"detail" jsonb,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_health_network_service_pk" PRIMARY KEY("network","service")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"csrf_token" text NOT NULL,
	"wallet_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tx_operations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"campaign_id" uuid,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"expected" jsonb NOT NULL,
	"pre_state" jsonb,
	"postcondition" jsonb,
	"prepared_tx" text NOT NULL,
	"message_hash" text NOT NULL,
	"status" text DEFAULT 'prepared' NOT NULL,
	"signature" text,
	"signed_tx" "bytea",
	"blockhash" text NOT NULL,
	"last_valid_height" bigint NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"key" text PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vault_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"slot" bigint NOT NULL,
	"block_time" bigint NOT NULL,
	"yes_raw" numeric(20, 0) NOT NULL,
	"no_raw" numeric(20, 0) NOT NULL,
	"min_total_raw" numeric(20, 0) NOT NULL,
	"commit_count" integer NOT NULL,
	"commit_end_ts" bigint NOT NULL,
	"market_end_ts" bigint NOT NULL,
	"launched" boolean NOT NULL,
	"opening_price_bps" integer NOT NULL,
	"linked_market" text,
	"data" jsonb NOT NULL,
	"commitment_level" text DEFAULT 'confirmed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"pubkey" text NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt" timestamp with time zone DEFAULT now() NOT NULL,
	"response_code" integer,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_endpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"type" text NOT NULL,
	"encrypted_url" text NOT NULL,
	"encrypted_secret" text,
	"masked_url" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_slug_aliases" (
	"network" text NOT NULL,
	"slug" text NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_slug_aliases_network_slug_pk" PRIMARY KEY("network","slug")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"logo_key" text,
	"accent" text DEFAULT '#D3F36C' NOT NULL,
	"owner_wallet_id" uuid NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"classification" text DEFAULT 'unclassified' NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_status" CHECK ("workspaces"."status" in ('active','archived'))
);
--> statement-breakpoint
CREATE TABLE "write_policies" (
	"network" text PRIMARY KEY NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"reason" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "briefs" ADD CONSTRAINT "briefs_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_wallets_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chain_events" ADD CONSTRAINT "chain_events_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_wallets_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follows" ADD CONSTRAINT "follows_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "index_cursors" ADD CONSTRAINT "index_cursors_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_wallets_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_wallets_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_attempts" ADD CONSTRAINT "job_attempts_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_snapshots" ADD CONSTRAINT "market_snapshots_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_current_owner_wallets_id_fk" FOREIGN KEY ("current_owner") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pilot_sessions" ADD CONSTRAINT "pilot_sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_snapshots" ADD CONSTRAINT "position_snapshots_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "position_snapshots" ADD CONSTRAINT "position_snapshots_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_samples" ADD CONSTRAINT "price_samples_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publication_receipts" ADD CONSTRAINT "publication_receipts_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_id_wallets_id_fk" FOREIGN KEY ("reporter_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_revisions" ADD CONSTRAINT "request_revisions_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_supports" ADD CONSTRAINT "request_supports_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_supports" ADD CONSTRAINT "request_supports_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_author_id_wallets_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requests" ADD CONSTRAINT "requests_decided_by_wallets_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_evidence" ADD CONSTRAINT "resolution_evidence_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_evidence" ADD CONSTRAINT "resolution_evidence_author_id_wallets_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_evidence" ADD CONSTRAINT "resolution_evidence_reviewed_by_wallets_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resolution_intents" ADD CONSTRAINT "resolution_intents_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_wallet_id_wallets_id_fk" FOREIGN KEY ("wallet_id") REFERENCES "public"."wallets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tx_operations" ADD CONSTRAINT "tx_operations_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_created_by_wallets_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vault_snapshots" ADD CONSTRAINT "vault_snapshots_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_created_by_wallets_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_slug_aliases" ADD CONSTRAINT "workspace_slug_aliases_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_wallet_id_wallets_id_fk" FOREIGN KEY ("owner_wallet_id") REFERENCES "public"."wallets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_workspace" ON "audit_events" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_challenges_nonce" ON "auth_challenges" USING btree ("nonce_hash");--> statement-breakpoint
CREATE INDEX "auth_challenges_expiry" ON "auth_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "briefs_version" ON "briefs" USING btree ("campaign_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_vault" ON "campaigns" USING btree ("network","program","vault_pda");--> statement-breakpoint
CREATE UNIQUE INDEX "campaigns_market" ON "campaigns" USING btree ("network","program","market_pda");--> statement-breakpoint
CREATE INDEX "campaigns_status" ON "campaigns" USING btree ("network","lifecycle","commit_end_ts");--> statement-breakpoint
CREATE INDEX "campaigns_workspace" ON "campaigns" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "chain_events_unique" ON "chain_events" USING btree ("network","signature","instruction_index");--> statement-breakpoint
CREATE INDEX "chain_events_campaign" ON "chain_events" USING btree ("campaign_id","event_type","block_time");--> statement-breakpoint
CREATE INDEX "chain_events_actor" ON "chain_events" USING btree ("network","actor","block_time");--> statement-breakpoint
CREATE INDEX "comments_request" ON "comments" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "follows_target" ON "follows" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_token" ON "invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "invitations_workspace" ON "invitations" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_attempts_no" ON "job_attempts" USING btree ("job_id","attempt_no");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_logical" ON "jobs" USING btree ("logical_key");--> statement-breakpoint
CREATE INDEX "jobs_runnable" ON "jobs" USING btree ("type","state","run_after");--> statement-breakpoint
CREATE UNIQUE INDEX "market_snapshots_slot" ON "market_snapshots" USING btree ("campaign_id","slot");--> statement-breakpoint
CREATE INDEX "market_snapshots_latest" ON "market_snapshots" USING btree ("campaign_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_pair" ON "memberships" USING btree ("workspace_id","wallet_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_one_owner" ON "memberships" USING btree ("workspace_id") WHERE role = 'owner' and status = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_once" ON "notifications" USING btree ("event_key","wallet_id");--> statement-breakpoint
CREATE INDEX "notifications_wallet" ON "notifications" USING btree ("wallet_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_key" ON "outbox" USING btree ("event_key");--> statement-breakpoint
CREATE INDEX "outbox_ready" ON "outbox" USING btree ("state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ownership_one_pending" ON "ownership_transfers" USING btree ("workspace_id") WHERE accepted_at is null and revoked_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "price_samples_slot" ON "price_samples" USING btree ("campaign_id","slot");--> statement-breakpoint
CREATE INDEX "price_samples_time" ON "price_samples" USING btree ("campaign_id","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "publication_receipts_campaign" ON "publication_receipts" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "quotes_expiry" ON "quotes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reports_once" ON "reports" USING btree ("target_type","target_id","reporter_id");--> statement-breakpoint
CREATE UNIQUE INDEX "request_revisions_rev" ON "request_revisions" USING btree ("request_id","rev");--> statement-breakpoint
CREATE INDEX "requests_workspace_status" ON "requests" USING btree ("workspace_id","status","created_at");--> statement-breakpoint
CREATE INDEX "requests_duplicate" ON "requests" USING btree ("workspace_id","normalized_hash");--> statement-breakpoint
CREATE INDEX "evidence_campaign" ON "resolution_evidence" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "resolution_intents_campaign" ON "resolution_intents" USING btree ("campaign_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "sessions_expiry" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tx_operations_idem" ON "tx_operations" USING btree ("network","actor","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "tx_operations_signature" ON "tx_operations" USING btree ("network","signature") WHERE signature is not null;--> statement-breakpoint
CREATE INDEX "tx_operations_actor" ON "tx_operations" USING btree ("network","actor","created_at");--> statement-breakpoint
CREATE INDEX "tx_operations_open" ON "tx_operations" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "vault_snapshots_slot" ON "vault_snapshots" USING btree ("campaign_id","slot","commitment_level");--> statement-breakpoint
CREATE INDEX "vault_snapshots_latest" ON "vault_snapshots" USING btree ("campaign_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_network_pubkey" ON "wallets" USING btree ("network","pubkey");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_deliveries_once" ON "webhook_deliveries" USING btree ("endpoint_id","event_key");--> statement-breakpoint
CREATE INDEX "webhook_deliveries_retry" ON "webhook_deliveries" USING btree ("state","next_attempt");--> statement-breakpoint
CREATE INDEX "webhooks_workspace" ON "webhook_endpoints" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_network_slug" ON "workspaces" USING btree ("network","slug");