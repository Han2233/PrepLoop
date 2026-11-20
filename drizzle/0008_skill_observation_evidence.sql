ALTER TABLE "skill_observations" ADD COLUMN "verdict" text;--> statement-breakpoint
ALTER TABLE "skill_observations" ADD COLUMN "issue_type" text;--> statement-breakpoint
ALTER TABLE "skill_observations" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "skill_observations" ADD COLUMN "answer_evidence" jsonb;