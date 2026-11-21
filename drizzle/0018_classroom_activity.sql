CREATE TABLE "lesson_messages" (
	"owner_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"cited_passage_ids" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_messages_owner_id_lesson_id_turn_id_role_pk" PRIMARY KEY("owner_id","lesson_id","turn_id","role")
);
--> statement-breakpoint
CREATE TABLE "practice_attempts" (
	"owner_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"attempt_id" uuid NOT NULL,
	"item_index" integer NOT NULL,
	"response" text NOT NULL,
	"is_correct" boolean,
	"feedback" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "practice_attempts_owner_id_lesson_id_attempt_id_pk" PRIMARY KEY("owner_id","lesson_id","attempt_id")
);
--> statement-breakpoint
ALTER TABLE "lesson_messages" ADD CONSTRAINT "lesson_messages_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_messages" ADD CONSTRAINT "lesson_messages_lesson_fk" FOREIGN KEY ("owner_id","lesson_id") REFERENCES "public"."lessons"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "practice_attempts" ADD CONSTRAINT "practice_attempts_lesson_fk" FOREIGN KEY ("owner_id","lesson_id") REFERENCES "public"."lessons"("owner_id","id") ON DELETE no action ON UPDATE no action;