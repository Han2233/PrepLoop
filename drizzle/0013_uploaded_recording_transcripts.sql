CREATE TABLE "transcripts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"media_asset_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_task_id" text,
	"status" text NOT NULL,
	"raw_result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transcripts_interviewId_unique" UNIQUE("interview_id"),
	CONSTRAINT "transcripts_mediaAssetId_unique" UNIQUE("media_asset_id"),
	CONSTRAINT "transcripts_owner_interview_id" UNIQUE("owner_id","interview_id","id")
);
--> statement-breakpoint
ALTER TABLE "transcript_revisions" ADD COLUMN "transcript_id" uuid;--> statement-breakpoint
ALTER TABLE "utterances" ADD COLUMN "speaker_label" text;--> statement-breakpoint
ALTER TABLE "transcripts" ADD CONSTRAINT "transcripts_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcripts" ADD CONSTRAINT "transcripts_interview" FOREIGN KEY ("owner_id","interview_id") REFERENCES "public"."interviews"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcripts" ADD CONSTRAINT "transcripts_recording" FOREIGN KEY ("owner_id","project_id","media_asset_id") REFERENCES "public"."media_assets"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_revisions" ADD CONSTRAINT "revision_transcript" FOREIGN KEY ("owner_id","interview_id","transcript_id") REFERENCES "public"."transcripts"("owner_id","interview_id","id") ON DELETE no action ON UPDATE no action;