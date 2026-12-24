ALTER TABLE "users" ADD COLUMN "note" TEXT;
--> statement-breakpoint
ALTER TABLE "users" RENAME COLUMN "note" TO "bio";
--> statement-breakpoint
UPDATE "users" SET "bio" = 'none' WHERE "bio" IS NULL;
