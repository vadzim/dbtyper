-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');
--> statement-breakpoint
-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
--> statement-breakpoint
-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");
