CREATE TABLE "interview_settings" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"main_question_count" integer NOT NULL,
	"max_follow_ups" integer NOT NULL,
	CONSTRAINT "interview_settings_main_count" CHECK ("interview_settings"."main_question_count" between 1 and 10),
	CONSTRAINT "interview_settings_follow_ups" CHECK ("interview_settings"."max_follow_ups" between 0 and 5)
);
--> statement-breakpoint
ALTER TABLE "interview_settings" ADD CONSTRAINT "interview_settings_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;