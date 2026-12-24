// The place of a syntax error in the error text (#382): ERR-14, ERR-15, ERR-16, ERR-20 with syntax errors, which
// point at the token where the parser stopped; ERR-13's code and message stay first, and `Get*Error` keeps returning
// them without the place. The Check lines themselves (names, 2300/2200) are in err-13-14-15-16-20-place-checks.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { CheckSqlValid, GetQueryError } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
export const liteChain = sqlMigrations({ driver: sqliteDriver })
export const pgChain = sqlMigrations({ driver: mockDriver })

type ApplyText<D, S extends string> =
	D extends SqlMigrations<infer Db, infer Config>
		? CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, S, null>
		: never

type NoFrom =
	"error [dbtyper:1106]: Expected FROM after SELECT list, or the list holds a form dbtyper does not support (for example substring(x from 'a'), an array slice a[1:2])"

/** The length of `S`, up to 1000. */
type Len<S extends string, Acc extends 0[] = []> = S extends `${string}${infer R}` ? Len<R, [...Acc, 0]> : Acc["length"]
type Enumerate<N extends number, Acc extends number[] = []> = Acc["length"] extends N
	? Acc[number]
	: Enumerate<N, [...Acc, Acc["length"]]>

// ERR-14: the token where the parser stopped is marked as written (letter case kept)
expectType<CheckedSql<typeof lite, `SELECT id FRM Users`>>(toBe<`${NoFrom} (line 1, col 15): SELECT id FRM ▶Users◀`>())
expectType<CheckedSql<typeof pg, `SELECT id FRM Users`>>(toBe<`${NoFrom} (line 1, col 15): SELECT id FRM ▶Users◀`>())
// ERR-14: 24 characters each side, cut between words, `…` where text of the statement is left out
expectType<CheckedSql<typeof pg, `select id, name, id as alpha, name as beta from users wher x`>>(
	// ERR-23: the misspelled `wher` is the marked word
	toBe<"error [dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 55): …name as beta from users ▶wher◀ x">(),
)
expectType<CheckedSql<typeof lite, `select id frm users where id = 1 and name = 'abc' and id = 2`>>(
	toBe<`${NoFrom} (line 1, col 15): select id frm ▶users◀ where id = 1 and name =…`>(),
)
// ERR-14: the excerpt stays in its statement: the `;` is the statement's, the next statement is left out
expectType<ApplyText<typeof pgChain, `select id frm users; create table a (id integer);`>>(
	toBe<`${NoFrom} (statement 1, line 1, col 15): select id frm ▶users◀;`>(),
)
// ERR-14 with ERR-19: the end of the text, inside an expression
expectType<CheckedSql<typeof pg, `select id from users where id = (1 + 2) + `>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: end of text (line 1, col 42): …where id = (1 + 2) + ▶◀">(),
)
// ERR-17 (#393): with a bracket the text never closes, the error is 1008 at that bracket
expectType<CheckedSql<typeof pg, `select id from users where id = (1 + `>>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 33): …from users where id = ▶(◀1 +">(),
)

// ERR-15: lines end at `\n` (also `\r\n`), a tab is one column, both count from 1
expectType<CheckedSql<typeof lite, `\n\tselect id frm users`>>(
	toBe<`${NoFrom} (line 2, col 16): select id frm ▶users◀`>(),
)
expectType<CheckedSql<typeof pg, `\r\n\tselect id frm users`>>(
	toBe<`${NoFrom} (line 2, col 16): select id frm ▶users◀`>(),
)
expectType<CheckedSql<typeof pg, `select id\n  from users\n  where`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: end of text (line 3, col 8): …id from users where ▶◀">(),
)

// ERR-16: a script of several statements names the statement, counted from 1
type Script = `create table a (id integer);\nselect id frm users;`
expectType<ApplyText<typeof liteChain, Script>>(
	toBe<`${NoFrom} (statement 2, line 2, col 15): select id frm ▶users◀;`>(),
)
expectType<ApplyText<typeof pgChain, Script>>(toBe<`${NoFrom} (statement 2, line 2, col 15): select id frm ▶users◀;`>())
// ERR-16 with ERR-19: an error about a statement as a whole marks its first word
expectType<ApplyText<typeof pgChain, `create table a (id integer);\ncreate tabel b (id integer);`>>(
	toBe<"error [dbtyper:1933]: Unknown statement CREATE tabel; did you mean CREATE TABLE? If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped (statement 2, line 2, col 1): ▶create◀ tabel b (id integer);">(),
)

// ERR-20: a 200-character token: the text stays at most 300 characters, code and place kept
type Long200 =
	`c${"123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789_123456789"}`
type Err20 = CheckedSql<typeof pg, `select id frm ${Long200}`>
expectType<Len<Long200>>(toBe<200>())
expectType<Matches<Len<Err20>, Enumerate<301>>>(toBe<true>())
expectType<Err20>(toBe<`${NoFrom} (line 1, col 15): …▶c123456789_123456789_123456789_123456789…◀`>())

// ERR-13: `Get*Error` keeps returning the code and the message, without the place
expectType<GetQueryError<typeof pg, `select id frm users`>>(
	toBe<
		DbtyperError<
			1106,
			"Expected FROM after SELECT list, or the list holds a form dbtyper does not support (for example substring(x from 'a'), an array slice a[1:2])"
		>
	>(),
)
