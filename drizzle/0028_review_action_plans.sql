CREATE TABLE "action_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"route_version" text,
	"route" jsonb,
	"items" jsonb NOT NULL,
	"prompt_ref" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "action_plans_owner_review_prompt" UNIQUE("owner_id","review_id","prompt_ref"),
	CONSTRAINT "action_plans_route" CHECK (("action_plans"."route_version" is null) = ("action_plans"."route" is null))
);
--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD COLUMN "resolved_by_review_id" uuid;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_plans" ADD CONSTRAINT "action_plans_review_fk" FOREIGN KEY ("owner_id","project_id","review_id") REFERENCES "public"."reviews"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_resolved_review_fk" FOREIGN KEY ("owner_id","project_id","resolved_by_review_id") REFERENCES "public"."reviews"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_tasks" ADD CONSTRAINT "learning_tasks_resolution" CHECK (("learning_tasks"."status" = 'resolved') = ("learning_tasks"."resolved_by_review_id" is not null and "learning_tasks"."resolved_at" is not null));