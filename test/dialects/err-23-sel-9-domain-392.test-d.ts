// ERR-23 over the rest of its domain (#392, by the implementer): an implicit alias or a misspelled clause keyword in
// DELETE, UPDATE and INSERT … SELECT, inside a subquery or a CTE body, after a set operator, after FOR and NULLS, and
// SQLite's DML target alias. SEL-9: of several tables one edit away, the first declared is suggested (spec b281976).
import { sqlMigrations, type CheckedSql, type GetQueryError } from "../../src/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Has<T, S extends string> = T extends `${string}${S}${string}` ? true : false

// ERR-23: an implicit alias of a DML target, one edit away from WHERE (was 1105 at `id`)
expectType<CheckedSql<typeof pg, `delete from users wher id = 1`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 19): delete from users ▶wher◀ id = 1">(),
)
// ERR-23: SQLite reads it as an alias without AS (was 1309)
expectType<
	Has<
		CheckedSql<typeof lite, `delete from users wher id = 1`>,
		"dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 19)"
	>
>(toBe<true>())
expectType<Has<CheckedSql<typeof lite, `delete from users zzzz where id = 1`>, "dbtyper:1309">>(toBe<true>())
// ERR-23: at the end of an UPDATE assignment (was 1305 with no suggestion); a word near no keyword keeps 1305
expectType<
	Has<
		CheckedSql<typeof pg, `update users set name = 'a' wher id = 1`>,
		"Unexpected token at: wher; did you mean WHERE? (line 1, col 29)"
	>
>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `update users set name = 'a' zzzz id = 1`>, "dbtyper:1305">>(toBe<true>())
// ERR-23: the SELECT of an INSERT
expectType<
	Has<
		CheckedSql<typeof pg, `insert into users (id) select id from users wher id = 1`>,
		"did you mean WHERE? (line 1, col 45)"
	>
>(toBe<true>())
// DML-6: a trailing word near no keyword stays 1105
expectType<Has<CheckedSql<typeof pg, `update users set name = 'a' where id = 1 zzzz`>, "dbtyper:1105">>(toBe<true>())
// RUN-61: GetQueryError returns the same code and message as the error text
expectType<GetQueryError<typeof pg, `delete from users wher id = 1`>>(
	toBe<DbtyperError<1007, "Unexpected token at: wher; did you mean WHERE?">>(),
)
// ERR-23: the second statement of a text
expectType<
	Has<
		CheckedSql<typeof pg, `select id from users; delete from users wher id = 1`>,
		"wher; did you mean WHERE? (statement 2, line 1, col 41)"
	>
>(toBe<true>())

// ERR-23: inside a derived table, an IN subquery and a CTE body (was 4901 at col 1)
expectType<CheckedSql<typeof pg, `select id from (select id from users wher id = 1) t`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: wher; did you mean WHERE? (line 1, col 38): …(select id from users ▶wher◀ id = 1) t">(),
)
expectType<
	Has<
		CheckedSql<typeof lite, `select id from users where id in (select id from users wher id = 1)`>,
		"wher; did you mean WHERE? (line 1, col 56)"
	>
>(toBe<true>())
expectType<
	Has<
		CheckedSql<typeof pg, `with c as (select id from users wher id = 1) select * from c`>,
		"wher; did you mean WHERE? (line 1, col 33)"
	>
>(toBe<true>())
// ERR-13: with no word to name, 4901 is placed at the token where `)` was expected
expectType<CheckedSql<typeof pg, `select (select 1 from users limit 1 2) from users`>>(
	toBe<"error [dbtyper:4901]: Expected `)` after subquery (line 1, col 37): …1 from users limit 1 ▶2◀) from users">(),
)

// ERR-23: after a set operator (was 3412 at col 1); a word near no keyword keeps 3412, placed at it
expectType<CheckedSql<typeof pg, `select id from users union selct id from users`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: selct; did you mean SELECT? (line 1, col 28): …id from users union ▶selct◀ id from users">(),
)
expectType<
	Has<
		CheckedSql<typeof lite, `select id from users union zzzzz id from users`>,
		"dbtyper:3412]: Expected SELECT after UNION, INTERSECT or EXCEPT (line 1, col 28)"
	>
>(toBe<true>())
// ERR-23: FROM after a SELECT list (was 1106); `frm` has 3 letters, too short to suggest (ERR-Q12 B), so 1106 stays
expectType<Has<CheckedSql<typeof pg, `select 1 fron users`>, "fron; did you mean FROM? (line 1, col 10)">>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `select 1 frm users`>, "dbtyper:1106">>(toBe<true>())
// ERR-23: after FOR and NULLS (were 1126, 1127)
expectType<
	Has<CheckedSql<typeof pg, `select id from users for updat`>, "updat; did you mean UPDATE? (line 1, col 26)">
>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `select id from users order by id nulls frst`>, "frst; did you mean FIRST?">>(
	toBe<true>(),
)
expectType<Has<CheckedSql<typeof lite, `select id from users order by id nulls zzzz`>, "dbtyper:1127">>(toBe<true>())

// SEL-9: of several tables one edit away (`usere`: users, usera), the first declared is suggested
const both = `create table users (id integer); create table usera (id integer);`
const swapped = `create table usera (id integer); create table users (id integer);`
export const pgBoth = sqlMigrations({ driver: mockDriver }).apply(both).database()
export const liteSwapped = sqlMigrations({ driver: sqliteDriver }).apply(swapped).database()
export const pgSwapped = sqlMigrations({ driver: mockDriver }).apply(swapped).database()
export const pgRedeclared = sqlMigrations({ driver: mockDriver })
	.apply(swapped)
	.apply(`drop table usera; create table usera (id integer); alter table users add column name text;`)
	.database()
expectType<Has<CheckedSql<typeof pgBoth, `select * from usere`>, "did you mean users?">>(toBe<true>())
expectType<Has<CheckedSql<typeof pgSwapped, `select * from usere`>, "did you mean usera?">>(toBe<true>())
expectType<Has<CheckedSql<typeof liteSwapped, `delete from usere`>, "did you mean usera?">>(toBe<true>())
expectType<Has<CheckedSql<typeof pgSwapped, `select * from public.usere`>, "did you mean public.usera?">>(toBe<true>())
// SEL-9: a dropped table declared again counts from then; a table altered in place keeps its place
expectType<Has<CheckedSql<typeof pgRedeclared, `select * from usere`>, "did you mean users?">>(toBe<true>())
