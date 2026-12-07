CREATE TABLE "starter_kits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"wallet" text NOT NULL,
	"ip_hash" text NOT NULL,
	"lamports" numeric(20, 0) NOT NULL,
	"collateral_raw" numeric(20, 0) NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"signature" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "starter_kits_network_wallet" ON "starter_kits" USING btree ("network","wallet");--> statement-breakpoint
CREATE INDEX "starter_kits_ip_created" ON "starter_kits" USING btree ("ip_hash","created_at");