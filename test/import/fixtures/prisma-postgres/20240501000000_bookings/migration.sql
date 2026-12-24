-- CreateTable
CREATE TABLE "bookings" (
    "id" INTEGER NOT NULL,
    "during" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);
