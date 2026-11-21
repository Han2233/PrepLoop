CREATE TABLE "answer_clips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"asset_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_task_id" text,
	"status" text NOT NULL,
	"transcript" text,
	"raw_result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_clips_assetId_unique" UNIQUE("asset_id"),
	CONSTRAINT "answer_clips_positive_seq" CHECK ("answer_clips"."seq" > 0)
);
--> statement-breakpoint
ALTER TABLE "answer_clips" ADD CONSTRAINT "answer_clips_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_clips" ADD CONSTRAINT "answer_clips_media_fk" FOREIGN KEY ("owner_id","project_id","asset_id") REFERENCES "public"."media_assets"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_clips" ADD CONSTRAINT "answer_clips_interview_fk" FOREIGN KEY ("owner_id","interview_id") REFERENCES "public"."interviews"("owner_id","id") ON DELETE no action ON UPDATE no action;