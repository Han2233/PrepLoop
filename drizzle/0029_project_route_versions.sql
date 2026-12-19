CREATE TABLE "project_route_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"role_config_version" text NOT NULL,
	"intake_snapshot" jsonb NOT NULL,
	"material_topics" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_versions_project_version" UNIQUE("owner_id","project_id","role_config_version")
);
--> statement-breakpoint
ALTER TABLE "project_route_versions" ADD CONSTRAINT "project_route_versions_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_route_versions" ADD CONSTRAINT "route_versions_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;