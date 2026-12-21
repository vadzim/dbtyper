// Check FN-59 (verification/functions.md): PostgreSQL `tags[1]` is the element type, nullable; a missing `]` is dbtyper:4700.
// Also product/postgres.md: a bare alias `glob` is dbtyper:1901 (PGT-38); `as glob` works.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table items (tags text[] not null); create table users (id integer primary key, name text not null);`,
	)
	.database()
type Err<S extends string> = GetQueryError<typeof db, S>

// FN-59
const _t = await db.query("select tags[1] as t from items")
expectType<typeof _t>(toBe<{ t: string | null }[]>())
expectType<Err<"select tags[1 as t from items">>(toBe<DbtyperError<4700, "Expected `]` after array subscript">>())
// PGT-38 non-goal: a bare alias `glob` reads as the GLOB operator
type Is1901<E> = E extends DbtyperError<1901, `${string}GLOB${string}`> ? true : false
expectType<Is1901<Err<"select name glob from users">>>(toBe<true>())
const _as = await db.query("select name as glob from users")
expectType<typeof _as>(toBe<{ glob: string }[]>())
