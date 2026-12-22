// Check FN-59 (verification/functions.md): PostgreSQL `select tags[1 as t from items` -> dbtyper:1008 (ERR-17).
// Skipped until #390: the code still reports 4700 "Expected `]` after array subscript" for a `[` never closed anywhere.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

export const db = sqlMigrations({ driver: mockDriver }).apply(`create table items (tags text[] not null);`).database()
type Err<S extends string> = GetQueryError<typeof db, S>

expectType<Err<"select tags[1 as t from items">>(toBe<DbtyperError<1008, "Closing bracket not found: ]">>())
