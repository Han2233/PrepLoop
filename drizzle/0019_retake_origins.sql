ALTER TABLE "qa_items" ADD COLUMN "retake_of_qa_item_id" uuid;--> statement-breakpoint
ALTER TABLE "qa_items" ADD COLUMN "retake_of_review_id" uuid;--> statement-breakpoint
ALTER TABLE "qa_items" ADD CONSTRAINT "qa_items_original_review_item" FOREIGN KEY ("owner_id","retake_of_review_id","retake_of_qa_item_id") REFERENCES "public"."review_items"("owner_id","review_id","qa_item_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qa_items_original_review" ON "qa_items" USING btree ("owner_id","retake_of_review_id","retake_of_qa_item_id");--> statement-breakpoint
ALTER TABLE "qa_items" ADD CONSTRAINT "qa_items_retake_pair" CHECK (("qa_items"."retake_of_qa_item_id" is null) = ("qa_items"."retake_of_review_id" is null));