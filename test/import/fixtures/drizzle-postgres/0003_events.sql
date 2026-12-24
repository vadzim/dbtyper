CREATE TABLE "events" (
    "id" INTEGER NOT NULL,
    "at" TIMESTAMPTZ NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events_archive" (
    "note" TEXT
) INHERITS ("events");
