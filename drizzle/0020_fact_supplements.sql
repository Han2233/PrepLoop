ALTER TABLE "reviews" ADD CONSTRAINT "reviews_owner_project_id" UNIQUE("owner_id","project_id","id");--> statement-breakpoint
CREATE TABLE "fact_supplements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"qa_item_id" uuid NOT NULL,
	"finding_id" uuid NOT NULL,
	"skill_id" text,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"analysis" jsonb
);
--> statement-breakpoint
ALTER TABLE "fact_supplements" ADD CONSTRAINT "fact_supplements_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_supplements" ADD CONSTRAINT "supplement_source_finding" FOREIGN KEY ("owner_id","review_id","qa_item_id","finding_id") REFERENCES "public"."findings"("owner_id","review_id","qa_item_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fact_supplements" ADD CONSTRAINT "supplement_project_review" FOREIGN KEY ("owner_id","project_id","review_id") REFERENCES "public"."reviews"("owner_id","project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplements_question_history" ON "fact_supplements" USING btree ("owner_id","project_id","qa_item_id","created_at");
