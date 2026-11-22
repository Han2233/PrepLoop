CREATE TABLE "deepseek_keys" (
	"owner_id" uuid PRIMARY KEY NOT NULL,
	"encrypted_key" text NOT NULL,
	"suffix" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deepseek_keys" ADD CONSTRAINT "deepseek_keys_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;