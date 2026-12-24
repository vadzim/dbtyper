-- migrate:up
ALTER TABLE "users" ADD COLUMN "note" TEXT;
ALTER TABLE "users" RENAME COLUMN "note" TO "bio";
UPDATE "users" SET "bio" = 'none' WHERE "bio" IS NULL;

-- migrate:down
-- nothing: down migrations are not converted
