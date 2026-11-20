CREATE TABLE "llm_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"eval_run_id" text,
	"invocation_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"provider" text NOT NULL,
	"purpose" text NOT NULL,
	"requested_model" text NOT NULL,
	"response_model" text,
	"system_fingerprint" text,
	"params" jsonb NOT NULL,
	"prompt_ref" text NOT NULL,
	"cache_hit_input_tokens" integer,
	"cache_miss_input_tokens" integer,
	"output_tokens" integer,
	"reasoning_tokens" integer,
	"cost_usd" numeric(18, 9),
	"pricing_period" text,
	"price_version" text,
	"latency_ms" integer NOT NULL,
	"called_at" timestamp with time zone NOT NULL,
	"finish_reason" text,
	"status" text NOT NULL,
	"error_code" text,
	"provider_status" integer,
	"related_type" text,
	"related_id" text,
	CONSTRAINT "llm_calls_invocation_attempt" UNIQUE("invocation_id","attempt"),
	CONSTRAINT "llm_calls_one_scope" CHECK (num_nonnulls("llm_calls"."owner_id", "llm_calls"."eval_run_id") = 1),
	CONSTRAINT "llm_calls_positive_attempt" CHECK ("llm_calls"."attempt" > 0)
);
--> statement-breakpoint
ALTER TABLE "llm_calls" ADD CONSTRAINT "llm_calls_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "llm_calls_owner_time_idx" ON "llm_calls" USING btree ("owner_id","called_at");--> statement-breakpoint
CREATE INDEX "llm_calls_run_time_idx" ON "llm_calls" USING btree ("eval_run_id","called_at");