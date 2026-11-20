CREATE TYPE "public"."job_status" AS ENUM('queued', 'running', 'awaiting_user', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"type" text NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"step" text DEFAULT 'start' NOT NULL,
	"payload" jsonb NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_by" text,
	"claim_token" uuid,
	"heartbeat_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_type_idempotency_key" UNIQUE("type","idempotency_key"),
	CONSTRAINT "jobs_attempt_budget" CHECK ("jobs"."max_attempts" > 0 AND "jobs"."attempts" BETWEEN 0 AND "jobs"."max_attempts" AND ("jobs"."status" <> 'queued' OR "jobs"."attempts" < "jobs"."max_attempts")),
	CONSTRAINT "jobs_json_objects" CHECK (jsonb_typeof("jobs"."payload") = 'object' AND jsonb_typeof("jobs"."state") = 'object'),
	CONSTRAINT "jobs_lease_fields" CHECK (
    ("jobs"."locked_by" IS NOT NULL) = ("jobs"."status" = 'running') AND
    ("jobs"."heartbeat_at" IS NOT NULL) = ("jobs"."status" = 'running') AND
    ("jobs"."claim_token" IS NOT NULL) = ("jobs"."status" IN ('running', 'awaiting_user'))
  )
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobs_owner_id_idx" ON "jobs" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "jobs_queued_due_idx" ON "jobs" USING btree ("type","run_after","id") WHERE "jobs"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "jobs_running_heartbeat_idx" ON "jobs" USING btree ("type","heartbeat_at") WHERE "jobs"."status" = 'running';