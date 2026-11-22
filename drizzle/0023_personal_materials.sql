CREATE TABLE "personal_material_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"focus" text NOT NULL,
	"family" text NOT NULL,
	"keywords" text[] NOT NULL,
	"quote" text NOT NULL,
	"offset" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	CONSTRAINT "personal_material_items_excerpt" UNIQUE("owner_id","material_id","offset","kind","focus")
);
--> statement-breakpoint
CREATE TABLE "personal_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"digest" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"project_id" uuid,
	"job_id" uuid,
	"ready_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personal_materials_owner_id_id" UNIQUE("owner_id","id"),
	CONSTRAINT "personal_materials_owner_digest" UNIQUE("owner_id","digest")
);
--> statement-breakpoint
ALTER TABLE "personal_material_items" ADD CONSTRAINT "personal_material_items_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_material_items" ADD CONSTRAINT "personal_material_items_owner_id_material_id_personal_materials_owner_id_id_fk" FOREIGN KEY ("owner_id","material_id") REFERENCES "public"."personal_materials"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_materials" ADD CONSTRAINT "personal_materials_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_materials" ADD CONSTRAINT "personal_materials_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_materials" ADD CONSTRAINT "personal_materials_owner_id_project_id_projects_owner_id_id_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "personal_material_items_owner_family" ON "personal_material_items" USING btree ("owner_id","family");