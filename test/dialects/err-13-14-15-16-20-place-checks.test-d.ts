// Check lines of ERR-13, ERR-14, ERR-15, ERR-16 and ERR-20 (#362, spec errors.md "Where the error is"): the place of a
// resolution error (2300 unknown column, 2200 unknown table) in the error text. Written test-first by the #362 parent
// agent, not by the implementer (METHOD §6.5): never weaken these; a wrong one is a SPEC-Q.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { CheckSqlValid } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
export const liteChain = sqlMigrations({ driver: sqliteDriver })
export const pgChain = sqlMigrations({ driver: mockDriver })

/** The error text `apply(S)` reports on chain `D` (the same check `apply` runs), or `S` when it is valid. */
type ApplyText<D, S extends string> =
	D extends SqlMigrations<infer Db, infer Config>
		? CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, S, null>
		: never

/** The length of `S`, up to 1000. */
type Len<S extends string, Acc extends 0[] = []> = S extends `${string}${infer R}` ? Len<R, [...Acc, 0]> : Acc["length"]
/** `true` when `N` is 0 to 300. */
type AtMost300<N extends number> = N extends Enumerate<301> ? true : false
type Enumerate<N extends number, Acc extends number[] = []> = Acc["length"] extends N
	? Acc[number]
	: Enumerate<N, [...Acc, Acc["length"]]>

// Check ERR-13: the exact text, place after the message, excerpt with the marked token
type Err13 = "error [dbtyper:2300]: Unknown column ghost in WHERE (line 3, col 9): …id from users where ▶ghost◀ = 1"
expectType<CheckedSql<typeof lite, `select id\n  from users\n  where ghost = 1`>>(toBe<Err13>())
expectType<CheckedSql<typeof pg, `select id\n  from users\n  where ghost = 1`>>(toBe<Err13>())

// Check ERR-14: the marked token as written, qualifier kept
type Err14Lite = CheckedSql<typeof lite, `select users.nope from users`>
expectType<
	Err14Lite extends `error [dbtyper:${number}]: ${string} (line 1, col 8): select ▶users.nope◀ from users`
		? true
		: false
>(toBe<true>())
type Err14Pg = CheckedSql<typeof pg, `select users.nope from users`>
expectType<
	Err14Pg extends `error [dbtyper:${number}]: ${string} (line 1, col 8): select ▶users.nope◀ from users`
		? true
		: false
>(toBe<true>())
// Check ERR-14: a long left side is cut between words and starts with `…`
type Err14Long = CheckedSql<
	typeof lite,
	`select id from users where name = 'a very long string value here' and ghost = 1`
>
expectType<
	Err14Long extends `error [dbtyper:2300]: Unknown column ghost in WHERE (line 1, col ${number}): …${string}▶ghost◀ = 1`
		? true
		: false
>(toBe<true>())
// cut only between words: the excerpt does not start inside a word (after `…` comes a whole word of the SQL)
expectType<
	Err14Long extends `${string}): …${"here' and" | "value here' and" | "string value here' and"} ▶ghost◀ = 1`
		? true
		: false
>(toBe<true>())

// Check ERR-15: line and column count from the first character, a tab is one column, `\r\n` is one line end
expectType<
	CheckedSql<typeof lite, `\n\tselect ghost from users`> extends `${string} (line 2, col 9): ${string}` ? true : false
>(toBe<true>())
expectType<
	CheckedSql<typeof lite, `\r\n\tselect ghost from users`> extends `${string} (line 2, col 9): ${string}`
		? true
		: false
>(toBe<true>())
expectType<
	CheckedSql<typeof pg, `\r\n\tselect ghost from users`> extends `${string} (line 2, col 9): ${string}` ? true : false
>(toBe<true>())
// ERR-15 (ERR-Q9 A): single-line SQL gets `line 1` too
expectType<
	CheckedSql<typeof pg, `select ghost from users`> extends `${string} (line 1, col 8): ${string}` ? true : false
>(toBe<true>())

// Check ERR-16: a script of several statements names the statement
type Err16 =
	"error [dbtyper:2200]: Unknown table ghost in INSERT INTO (statement 2, line 2, col 13): insert into ▶ghost◀ (id) values (1);"
expectType<ApplyText<typeof liteChain, "create table a (id integer);\ninsert into ghost (id) values (1);">>(
	toBe<Err16>(),
)
expectType<ApplyText<typeof pgChain, "create table a (id integer);\ninsert into ghost (id) values (1);">>(toBe<Err16>())

// Check ERR-20: a 200-character unknown column: the text stays at most 300 characters, code and place kept
type Long200 =
	`c${"123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789"}`
type Err20 = CheckedSql<typeof lite, `select ${Long200} from users`>
expectType<Len<Long200>>(toBe<200>())
expectType<AtMost300<Len<Err20>>>(toBe<true>())
expectType<Err20 extends `error [dbtyper:2300]: ${string} (line 1, col 8): ${string}` ? true : false>(toBe<true>())
