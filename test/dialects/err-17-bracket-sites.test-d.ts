// ERR-17, ERR-16 (#388, remainder of #383): a bracket that is never closed is 1008 at that bracket wherever the parser
// meets it (call arguments, IN list, row, DISTINCT ON, subqueries, subscripts: FN-59, #390); a
// closing bracket that was never opened is 1009 at it, and it does not end its statement (ERR-16: no `statement 1`).
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Unclosed<
	B extends string,
	Place extends string,
	Excerpt extends string,
> = `error [dbtyper:1008]: Closing bracket not found: ${B} (${Place}): ${Excerpt}`

// ERR-17: a function call whose `(` is never closed
expectType<CheckedSql<typeof pg, `select count(1 from users`>>(
	toBe<Unclosed<")", "line 1, col 13", "select count▶(◀1 from users">>(),
)
expectType<CheckedSql<typeof lite, `select coalesce(id, 1 from users`>>(
	toBe<Unclosed<")", "line 1, col 16", "select coalesce▶(◀id, 1 from users">>(),
)
// ERR-17: an IN list and an IN subquery
expectType<CheckedSql<typeof pg, `select id from users where id in (1, 2`>>(
	toBe<Unclosed<")", "line 1, col 34", "…from users where id in ▶(◀1, 2">>(),
)
expectType<CheckedSql<typeof lite, `select id from users where id in (select id from users`>>(
	toBe<Unclosed<")", "line 1, col 34", "…from users where id in ▶(◀select id from users">>(),
)
// ERR-17: a row constructor, plain and with ROW
expectType<CheckedSql<typeof pg, `select (id, name from users`>>(
	toBe<Unclosed<")", "line 1, col 8", "select ▶(◀id, name from users">>(),
)
expectType<CheckedSql<typeof pg, `select row(id, name from users`>>(
	toBe<Unclosed<")", "line 1, col 11", "select row▶(◀id, name from users">>(),
)
// ERR-17: DISTINCT ON
expectType<CheckedSql<typeof pg, `select distinct on (id name from users`>>(
	toBe<Unclosed<")", "line 1, col 20", "select distinct on ▶(◀id name from users">>(),
)
// ERR-17: a FROM subquery, a join group, a scalar subquery, EXISTS
expectType<CheckedSql<typeof lite, `select * from (select id from users`>>(
	toBe<Unclosed<")", "line 1, col 15", "select * from ▶(◀select id from users">>(),
)
expectType<CheckedSql<typeof lite, `select * from (users u join users v on u.id = v.id`>>(
	toBe<Unclosed<")", "line 1, col 15", "select * from ▶(◀users u join users v on…">>(),
)
expectType<CheckedSql<typeof lite, `select (select 1 from users`>>(
	toBe<Unclosed<")", "line 1, col 8", "select ▶(◀select 1 from users">>(),
)
expectType<CheckedSql<typeof lite, `select 1 from users where exists (select 1 from users`>>(
	toBe<Unclosed<")", "line 1, col 34", "…from users where exists ▶(◀select 1 from users">>(),
)
// the innermost bracket left open is the one reported
expectType<CheckedSql<typeof lite, `select count(coalesce(id, 1 from users`>>(
	toBe<Unclosed<")", "line 1, col 22", "select count(coalesce▶(◀id, 1 from users">>(),
)
// a bracket that closes later keeps the parser's own error
expectType<CheckedSql<typeof lite, `select count(1 2) from users`>>(
	toBe<"error [dbtyper:5000]: Expected `,` or `)` in argument list (line 1, col 16): select count(1 ▶2◀) from users">(), // ERR-14: where the parser stopped (#393)
)

// ERR-17, ERR-16: a closing bracket never opened is 1009 at it, and the text is still one statement
type Unmatched<
	Place extends string,
	Excerpt extends string,
> = `error [dbtyper:1009]: Unmatched closing bracket: ) (${Place}): ${Excerpt}`
expectType<CheckedSql<typeof lite, `select 1 + 2) from users`>>(
	toBe<Unmatched<"line 1, col 13", "select 1 + 2▶)◀ from users">>(),
)
expectType<CheckedSql<typeof pg, `select 1 + 2) from users`>>(
	toBe<Unmatched<"line 1, col 13", "select 1 + 2▶)◀ from users">>(),
)
// ERR-16: with more statements the number counts the `;`-split statements only
expectType<CheckedSql<typeof pg, `select 1 + 2) from users; select 2`>>(
	toBe<Unmatched<"statement 1, line 1, col 13", "select 1 + 2▶)◀ from users;">>(),
)
expectType<CheckedSql<typeof pg, `select 1; select 1 + 2) from users`>>(
	toBe<Unmatched<"statement 2, line 1, col 23", "select 1 + 2▶)◀ from users">>(),
)
expectType<CheckedSql<typeof pg, `select 1 + 2) from users; select 'abc`>>(
	toBe<"error [dbtyper:1002]: Unclosed string literal (statement 2, line 1, col 34): select ▶'◀abc">(),
)
// ERR-16: a statement whose parse stopped inside it (a name error found before WHERE) is still the only one
expectType<CheckedSql<typeof pg, `select id, ghost from users where id = 1`>>(
	toBe<"error [dbtyper:2300]: Unknown column ghost in SELECT list (line 1, col 12): select id, ▶ghost◀ from users where id = 1">(),
)
expectType<CheckedSql<typeof pg, `select id, ghost from users where id = 1; select 1`>>(
	toBe<"error [dbtyper:2300]: Unknown column ghost in SELECT list (statement 1, line 1, col 12): select id, ▶ghost◀ from users where id =…">(),
)
// ERR-16: a statement skipped past its `;` after a syntax error (#387: the error at its token, ERR-14)
expectType<CheckedSql<typeof pg, `select 1; select from from; select 2`>>(
	toBe<"error [dbtyper:1121]: Expected table name or `(` in FROM (statement 2, line 1, col 23): select from ▶from◀;">(),
)
// a subquery whose `(` closes later keeps 4901, at the token where `)` was expected (#392)
expectType<CheckedSql<typeof lite, `select (select 1 from users limit 1 2) from users`>>(
	toBe<"error [dbtyper:4901]: Expected `)` after subquery (line 1, col 37): …1 from users limit 1 ▶2◀) from users">(),
)
// an IN list whose `(` closes later keeps 4402
expectType<CheckedSql<typeof lite, `select id from users where id in (1 2)`>>(
	toBe<"error [dbtyper:4402]: Expected `,` or `)` in IN list (line 1, col 37): …users where id in (1 ▶2◀)">(), // ERR-14: where the parser stopped (#393)
)
