ALTER TABLE "interview_settings" ADD COLUMN "lesson_practice_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD COLUMN "step_id" text;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD COLUMN "previous_attempt_id" uuid;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD COLUMN "retry_suggested" boolean DEFAULT false NOT NULL;