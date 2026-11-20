CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"qa_item_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"draft_finding_id" uuid,
	"proposal" jsonb,
	"decision" jsonb,
	"finding" jsonb,
	"validation_errors" jsonb NOT NULL,
	"verdict" text,
	"verdict_reason" text,
	"next_action" jsonb,
	CONSTRAINT "findings_owner_id" UNIQUE("owner_id","id"),
	CONSTRAINT "findings_item_id" UNIQUE("owner_id","review_id","qa_item_id","id"),
	CONSTRAINT "findings_verified_draft" UNIQUE("draft_finding_id"),
	CONSTRAINT "findings_stage" CHECK (("findings"."stage" = 'draft' and "findings"."proposal" is not null and "findings"."draft_finding_id" is null and "findings"."verdict" is null) or ("findings"."stage" = 'verified' and "findings"."draft_finding_id" is not null and "findings"."decision" is not null and "findings"."verdict" is not null))
);
--> statement-breakpoint
CREATE TABLE "learning_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"origin" text NOT NULL,
	"origin_finding_id" uuid,
	"activity" text NOT NULL,
	"instruction" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learning_tasks_origin_finding" UNIQUE("owner_id","origin_finding_id")
);
--> statement-breakpoint
CREATE TABLE "review_items" (
	"owner_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"qa_item_id" uuid NOT NULL,
	"status" text NOT NULL,
	"criteria" jsonb NOT NULL,
	"retrieval_snapshot" jsonb NOT NULL,
	"calls" jsonb NOT NULL,
	CONSTRAINT "review_items_owner_review_qa" UNIQUE("owner_id","review_id","qa_item_id")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"interview_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'generating' NOT NULL,
	"resume_id" uuid,
	"jd_id" uuid,
	"role_id" text NOT NULL,
	"role_config_version" text NOT NULL,
	"rubric_version" text NOT NULL,
	"questions_version" text NOT NULL,
	"prompt_refs" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "reviews_owner_key" UNIQUE("owner_id","idempotency_key"),
	CONSTRAINT "reviews_owner_revision_id" UNIQUE("owner_id","revision_id","id")
);
--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_item_fk" FOREIGN KEY ("owner_id","review_id","qa_item_id") REFERENCES "public"."review_items"("owner_id","review_id","qa_item_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_draft_fk" FOREIGN KEY ("owner_id","review_id","qa_item_id","draft_finding_id") REFERENCES "public"."findings"("owner_id","review_id","qa_item_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_finding_fk" FOREIGN KEY ("owner_id","origin_finding_id") REFERENCES "public"."findings"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_review_fk" FOREIGN KEY ("owner_id","revision_id","review_id") REFERENCES "public"."reviews"("owner_id","revision_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_items" ADD CONSTRAINT "review_items_qa_fk" FOREIGN KEY ("revision_id","qa_item_id") REFERENCES "public"."qa_items"("revision_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_revision_fk" FOREIGN KEY ("owner_id","interview_id","revision_id") REFERENCES "public"."transcript_revisions"("owner_id","interview_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_resume_id_document" FOREIGN KEY ("owner_id","project_id","resume_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_jd_id_document" FOREIGN KEY ("owner_id","project_id","jd_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reviews_project_time" ON "reviews" USING btree ("owner_id","project_id","completed_at");