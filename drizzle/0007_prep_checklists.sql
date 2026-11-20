CREATE TABLE "prep_checklists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"resume_id" uuid NOT NULL,
	"jd_id" uuid NOT NULL,
	"role_config_version" text NOT NULL,
	"prompt_version" text NOT NULL,
	"items" jsonb NOT NULL,
	"llm_call_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prep_checklists_versions" UNIQUE("owner_id","project_id","resume_id","jd_id","role_config_version","prompt_version")
);
--> statement-breakpoint
CREATE TABLE "skill_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"kind" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" uuid NOT NULL,
	"summary" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_observations_source_skill" UNIQUE("owner_id","project_id","skill_id","kind","source_type","source_id")
);
--> statement-breakpoint
ALTER TABLE "prep_checklists" ADD CONSTRAINT "prep_checklists_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prep_checklists" ADD CONSTRAINT "prep_checklists_llm_call_id_llm_calls_id_fk" FOREIGN KEY ("llm_call_id") REFERENCES "public"."llm_calls"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prep_checklists" ADD CONSTRAINT "prep_checklists_resume_fk" FOREIGN KEY ("owner_id","project_id","resume_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prep_checklists" ADD CONSTRAINT "prep_checklists_jd_fk" FOREIGN KEY ("owner_id","project_id","jd_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_observations" ADD CONSTRAINT "skill_observations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_observations" ADD CONSTRAINT "skill_observations_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prep_checklists_owner_project_time" ON "prep_checklists" USING btree ("owner_id","project_id","created_at");