ALTER TABLE "projects" ADD COLUMN "intake_goal" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "intake_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "role_label" text;