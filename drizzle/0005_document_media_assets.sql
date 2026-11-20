ALTER TYPE "public"."media_asset_kind" ADD VALUE 'document';--> statement-breakpoint
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_project_id" UNIQUE("owner_id","project_id","id");