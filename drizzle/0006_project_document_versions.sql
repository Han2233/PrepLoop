CREATE TYPE "public"."project_document_kind" AS ENUM('resume', 'job_description');--> statement-breakpoint
CREATE TABLE "project_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "project_document_kind" NOT NULL,
	"version_no" integer NOT NULL,
	"text" text NOT NULL,
	"source_asset_id" uuid,
	"source_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_documents_owner_project_id" UNIQUE("owner_id","project_id","id"),
	CONSTRAINT "project_documents_version" UNIQUE("owner_id","project_id","kind","version_no"),
	CONSTRAINT "project_documents_valid_version" CHECK ("project_documents"."version_no" > 0),
	CONSTRAINT "project_documents_source_name" CHECK (("project_documents"."source_asset_id" IS NULL) = ("project_documents"."source_name" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "current_resume_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "current_jd_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_documents" ADD CONSTRAINT "project_documents_source_fk" FOREIGN KEY ("owner_id","project_id","source_asset_id") REFERENCES "public"."media_assets"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_current_resume_fk" FOREIGN KEY ("owner_id","id","current_resume_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_current_jd_fk" FOREIGN KEY ("owner_id","id","current_jd_id") REFERENCES "public"."project_documents"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;