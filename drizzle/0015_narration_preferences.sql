ALTER TABLE "interview_settings" ADD COLUMN "voice" text DEFAULT 'longanlingxin_v3.1' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_settings" ADD COLUMN "speed" text DEFAULT 'standard' NOT NULL;--> statement-breakpoint
ALTER TABLE "interview_settings" ADD COLUMN "auto_read" boolean DEFAULT false NOT NULL;