--liquibase formatted sql

--changeset vadzim:1-init
-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

--changeset vadzim:2-posts
-- CreateTable
CREATE TABLE "posts" (
    "id" SERIAL NOT NULL,
    "author_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "posts_author_id_title_key" ON "posts"("author_id", "title");

-- AddForeignKey
ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

--changeset vadzim:3-bio
ALTER TABLE "users" ADD COLUMN "note" TEXT;
ALTER TABLE "users" RENAME COLUMN "note" TO "bio";
UPDATE "users" SET "bio" = 'none' WHERE "bio" IS NULL;

--changeset vadzim:4-events
CREATE TABLE "events" (
    "id" INTEGER NOT NULL,
    "at" TIMESTAMPTZ NOT NULL
);
CREATE TABLE "events_archive" (
    "note" TEXT
) INHERITS ("events");
