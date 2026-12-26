CREATE TABLE "lesson_practice" (
	"owner_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"enabled" boolean,
	"digest" text NOT NULL,
	"variant" jsonb,
	"request_id" uuid,
	"started_at" timestamp with time zone,
	"reason" text,
	CONSTRAINT "lesson_practice_owner_id_lesson_id_pk" PRIMARY KEY("owner_id","lesson_id")
);
--> statement-breakpoint
ALTER TABLE "interview_settings" ADD COLUMN "lesson_practice_chosen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lesson_practice" ADD CONSTRAINT "lesson_practice_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_practice" ADD CONSTRAINT "lesson_practice_lesson_fk" FOREIGN KEY ("owner_id","lesson_id") REFERENCES "public"."lessons"("owner_id","id") ON DELETE no action ON UPDATE no action;