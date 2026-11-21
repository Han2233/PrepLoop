CREATE TABLE "lessons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"skill_id" text NOT NULL,
	"learning_task_id" uuid,
	"source" jsonb NOT NULL,
	"role_config_version" text NOT NULL,
	"content" jsonb NOT NULL,
	"retrieval" jsonb NOT NULL,
	"prompt_ref" text NOT NULL,
	"model" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lessons_owner_key" UNIQUE("owner_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_project_fk" FOREIGN KEY ("owner_id","project_id") REFERENCES "public"."projects"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_owner_project_id" UNIQUE("owner_id","project_id","id");--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_task_fk" FOREIGN KEY ("owner_id","project_id","learning_task_id") REFERENCES "public"."learning_tasks"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;
