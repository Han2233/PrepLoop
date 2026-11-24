CREATE TABLE "lesson_progress" (
	"owner_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_progress_owner_id_lesson_id_pk" PRIMARY KEY("owner_id","lesson_id")
);
--> statement-breakpoint
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_lesson_fk" FOREIGN KEY ("owner_id","lesson_id") REFERENCES "public"."lessons"("owner_id","id") ON DELETE no action ON UPDATE no action;