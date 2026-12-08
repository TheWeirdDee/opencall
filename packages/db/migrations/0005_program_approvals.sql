CREATE TABLE "program_approvals" (
  "network" text PRIMARY KEY NOT NULL,
  "program_id" text NOT NULL,
  "program_owner" text NOT NULL,
  "deployment_slot" text NOT NULL,
  "approved_by" text NOT NULL,
  "reason" text NOT NULL,
  "approved_at" timestamp with time zone DEFAULT now() NOT NULL
);
