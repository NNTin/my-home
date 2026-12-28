CREATE TABLE IF NOT EXISTS "diagnostics"."runs" (
	"id" text PRIMARY KEY NOT NULL,
	"home_id" text NOT NULL,
	"kind" text NOT NULL,
	"meta" jsonb NOT NULL,
	"byte_size" integer NOT NULL,
	"sha256" text NOT NULL,
	"uploaded_by" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_home_received_idx" ON "diagnostics"."runs" ("home_id", "received_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runs_expires_idx" ON "diagnostics"."runs" ("expires_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "diagnostics"."run_blobs" (
	"run_id" text PRIMARY KEY NOT NULL REFERENCES "diagnostics"."runs"("id") ON DELETE CASCADE,
	"data" bytea NOT NULL
);
