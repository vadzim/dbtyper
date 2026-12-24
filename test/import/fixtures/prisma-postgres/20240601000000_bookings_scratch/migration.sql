-- CreateIndex
CREATE INDEX "bookings_during_idx" ON "bookings" ("during");

-- A temporary scratch table with an exclusion constraint: dbtyper does not type EXCLUDE,
-- this is the untyped migration of IMP-8. The table lives in pg_temp, so the typed chain and
-- information_schema.tables (public) still agree (IMP-17).
CREATE TEMP TABLE "bookings_scratch" (
    "during" TSTZRANGE NOT NULL,
    EXCLUDE USING gist ("during" WITH &&)
);
