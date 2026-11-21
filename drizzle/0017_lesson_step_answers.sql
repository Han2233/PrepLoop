CREATE TABLE "lesson_step_answers" (
	"owner_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"response" text NOT NULL,
	CONSTRAINT "lesson_step_answers_owner_id_lesson_id_step_id_pk" PRIMARY KEY("owner_id","lesson_id","step_id")
);
--> statement-breakpoint
ALTER TABLE "lesson_step_answers" ADD CONSTRAINT "lesson_step_answers_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_owner_id" UNIQUE("owner_id","id");--> statement-breakpoint
ALTER TABLE "lesson_step_answers" ADD CONSTRAINT "lesson_step_answers_lesson_fk" FOREIGN KEY ("owner_id","lesson_id") REFERENCES "public"."lessons"("owner_id","id") ON DELETE no action ON UPDATE no action;
