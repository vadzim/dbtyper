// #394 (ERR-11, ERR-23): a syntax error inside a closed bracket is that error, not 1008 of the bracket
// (BracketErrorOr scans inside its own bracket only).
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

export const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer not null, name text, tags text[], ok boolean, j jsonb); create table items (id integer not null, kind text);`,
	)
	.database()
export const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table users (id integer not null, name text, ok boolean); create table items (id integer not null, kind text);`,
	)
	.database()

// ERR-11, ERR-23: a keyword typo in a nested subquery is 1007 with its hint, not 1008
expectType<CheckedSql<typeof pg, "select id from (select id from (select id from users wher id=1) t) s">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 54): …(select id from users ▶wher◀ id=1) t) s">(),
)

// 394b
expectType<CheckedSql<typeof pg, "select id from (select id from (select id from users zzzz id=1) t) s">>(
	toBe<"error [dbtyper:4901]: Expected `)` after subquery (line 1, col 59): …id from users zzzz ▶id◀=1) t) s">(),
)

// 394c
expectType<
	CheckedSql<typeof pg, "select id from users where id in (select id from (select id from users wher id=1) t)">
>(
	toBe<"error [dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 72): …(select id from users ▶wher◀ id=1) t)">(),
)
