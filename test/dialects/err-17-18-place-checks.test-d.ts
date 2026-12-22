// Check lines of ERR-17 and ERR-18 (#362, spec errors.md "Where the error is"): lexer and other-dialect errors point at
// where the construct starts. Written test-first by the #362 parent agent, not by the implementer (METHOD §6.5): never
// weaken these; a wrong one is a SPEC-Q.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

// Check ERR-17: an unclosed string points at its opening quote
type Err17 = "error [dbtyper:1002]: Unclosed string literal (line 1, col 8): select ▶'◀abc from users"
expectType<CheckedSql<typeof lite, `select 'abc from users`>>(toBe<Err17>())
expectType<CheckedSql<typeof pg, `select 'abc from users`>>(toBe<Err17>())
// Check ERR-17: an unclosed bracket (1005 or 1008) points at that `(`
type Err17Paren<S> = S extends `error [dbtyper:${1005 | 1008}]: ${string} (line 1, col 8): select ▶(◀1 + 2 from users`
	? true
	: false
expectType<Err17Paren<CheckedSql<typeof lite, `select (1 + 2 from users`>>>(toBe<true>())
expectType<Err17Paren<CheckedSql<typeof pg, `select (1 + 2 from users`>>>(toBe<true>())

// Check ERR-18: an other-dialect construct is marked as a whole phrase at its first token
expectType<
	CheckedSql<
		typeof lite,
		`select id::text from users`
	> extends `error [dbtyper:1900]: ${string} (line 1, col 10): select id▶::◀text from users`
		? true
		: false
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`insert or replace into users (id) values (1)`
	> extends `error [dbtyper:1901]: ${string} (line 1, col 1): ▶insert or replace◀ into users (id) values${string}`
		? true
		: false
>(toBe<true>())
