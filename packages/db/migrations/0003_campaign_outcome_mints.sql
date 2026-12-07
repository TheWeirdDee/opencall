ALTER TABLE "campaigns" ADD COLUMN "yes_mint" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "no_mint" text;--> statement-breakpoint
CREATE INDEX "campaigns_yes_mint" ON "campaigns" USING btree ("network","yes_mint");--> statement-breakpoint
CREATE INDEX "campaigns_no_mint" ON "campaigns" USING btree ("network","no_mint");