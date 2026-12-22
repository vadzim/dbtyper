// ERR-14 (#393): errors found after parsing that name a token but had no node to place them, which fell back to the
// statement's first word, now point at the token they name.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

export const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text, tags text[], ok boolean, j jsonb);`)
	.database()

// 3649
expectType<CheckedSql<typeof pg, `delete from information_schema.tables`>>(
	toBe<"error [dbtyper:3649]: information_schema is built in and read-only (line 1, col 13): delete from ▶information_schema.tables◀">(),
)
// 3660
expectType<CheckedSql<typeof pg, `create table c (h halfvec(2))`>>(
	toBe<"error [dbtyper:3660]: halfvec comes from the pgvector extension; add CREATE EXTENSION vector to an earlier migration (line 1, col 19): create table c (h ▶halfvec◀(2))">(),
)
// 3640
expectType<CheckedSql<typeof pg, `select abs(n => 1) as x`>>(
	toBe<"error [dbtyper:3640]: `n` is no parameter name dbtyper knows for abs(); pass the argument by position (line 1, col 12): select abs(▶n◀ => 1) as x">(),
)
// 3418
expectType<CheckedSql<typeof pg, `select distinct name from users for update`>>(
	toBe<"error [dbtyper:3418]: FOR UPDATE is not allowed with DISTINCT (line 1, col 33): …name from users ▶for update◀">(),
)
// 3410
expectType<CheckedSql<typeof pg, `select *, id from users`>>(
	toBe<"error [dbtyper:3410]: Duplicate output column `id`; use AS to give one of them an alias (line 1, col 11): select *, ▶id◀ from users">(),
)
// 2200
expectType<CheckedSql<typeof pg, `delete from users using (select id from ghost) d`>>(
	toBe<"error [dbtyper:2200]: Unknown table ghost in DELETE USING (line 1, col 41): …using (select id from ▶ghost◀) d">(),
)
