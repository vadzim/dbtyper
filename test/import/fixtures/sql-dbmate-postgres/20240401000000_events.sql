-- migrate:up
CREATE TABLE "events" (
    "id" INTEGER NOT NULL,
    "at" TIMESTAMPTZ NOT NULL
);
CREATE TABLE "events_archive" (
    "note" TEXT
) INHERITS ("events");

-- migrate:down
-- nothing: down migrations are not converted
