CREATE TABLE "interviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"source" text NOT NULL,
	"status" text NOT NULL,
	"state" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"resume_id" uuid,
	"jd_id" uuid,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "interviews_owner_id" UNIQUE("owner_id","id")
);
--> statement-breakpoint
CREATE TABLE "qa_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"parent_qa_item_id" uuid,
	"follow_up_index" integer NOT NULL,
	"skill_ids" text[] NOT NULL,
	"question_template_id" text,
	"question_utterance_ids" uuid[] NOT NULL,
	"answer_utterance_ids" uuid[] NOT NULL,
	CONSTRAINT "qa_items_sequence" UNIQUE("revision_id","seq"),
	CONSTRAINT "qa_items_revision_id" UNIQUE("revision_id","id")
);
--> statement-breakpoint
CREATE TABLE "transcript_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"kind" text NOT NULL,
	"confirmed_for_review_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transcript_revisions_number" UNIQUE("interview_id","revision_no"),
	CONSTRAINT "transcript_revisions_owner_interview_id" UNIQUE("owner_id","interview_id","id")
);
--> statement-breakpoint
CREATE TABLE "utterances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"speaker_role" text NOT NULL,
	"text" text NOT NULL,
	"timing_precision" text NOT NULL,
	"start_ms" integer,
	"end_ms" integer,
	CONSTRAINT "utterances_sequence" UNIQUE("revision_id","seq")
);
--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_owner_id_project_id_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_resume_id_document" FOREIGN KEY ("owner_id","project_id","resume_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_jd_id_document" FOREIGN KEY ("owner_id","project_id","jd_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_items" ADD CONSTRAINT "qa_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_items" ADD CONSTRAINT "qa_items_revision" FOREIGN KEY ("owner_id","interview_id","revision_id") REFERENCES "public"."transcript_revisions"("owner_id","interview_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qa_items" ADD CONSTRAINT "qa_items_parent" FOREIGN KEY ("revision_id","parent_qa_item_id") REFERENCES "public"."qa_items"("revision_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_revisions" ADD CONSTRAINT "transcript_revisions_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_revisions" ADD CONSTRAINT "transcript_revisions_owner_id_interview_id_interviews_owner_id_id_fk" FOREIGN KEY ("owner_id","interview_id") REFERENCES "public"."interviews"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "utterances" ADD CONSTRAINT "utterances_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "utterances" ADD CONSTRAINT "utterances_revision" FOREIGN KEY ("owner_id","interview_id","revision_id") REFERENCES "public"."transcript_revisions"("owner_id","interview_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interviews_project_time" ON "interviews" USING btree ("owner_id","project_id","started_at");