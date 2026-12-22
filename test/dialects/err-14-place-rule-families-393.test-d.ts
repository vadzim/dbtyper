// #393 (ERR-14, ERR-17, ERR-20): one error of each place family of the rule in src/parser/statement-errors.ts, as the
// reviewer's probes of #393 gave them. Implementer's own cases; the Check lines are in the err-1x place tests.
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

// ERR-14: a construct's syntax error at its stop
expectType<CheckedSql<typeof pg, "select id from users where id in 1">>(
	toBe<"error [dbtyper:4401]: Expected `(` after IN (line 1, col 34): …from users where id in ▶1◀">(),
)

// 4200
expectType<CheckedSql<typeof pg, "select id from users u left items i on i.id = u.id">>(
	toBe<"error [dbtyper:4200]: Expected JOIN after LEFT (line 1, col 29): …id from users u left ▶items◀ i on i.id = u.id">(),
)

// 4105
expectType<CheckedSql<typeof pg, "create table t (id)">>(
	toBe<"error [dbtyper:4105]: Expected type name  (line 1, col 19): create table t (id▶)◀">(),
)

// 4502
expectType<CheckedSql<typeof pg, "select cast(id text) from users">>(
	toBe<"error [dbtyper:4502]: Expected AS in CAST (line 1, col 16): select cast(id ▶text◀) from users">(),
)

// 4600
expectType<CheckedSql<typeof pg, "select count(*) over x from users">>(
	toBe<"error [dbtyper:4604]: Unknown window: x (line 1, col 22): select count(*) over ▶x◀ from users">(),
)

// 3900
expectType<CheckedSql<typeof pg, "create view as select 1">>(
	toBe<"error [dbtyper:3900]: Expected view name in CREATE VIEW (line 1, col 13): create view ▶as◀ select 1">(),
)

// 4400
expectType<CheckedSql<typeof pg, "select id from users where id between 1 or 2">>(
	toBe<"error [dbtyper:4400]: Expected AND between BETWEEN bounds (line 1, col 41): …where id between 1 ▶or◀ 2">(),
)

// ERR-17: a never-closed bracket is 1008 at it
expectType<CheckedSql<typeof pg, "select cast(id as text from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 12): select cast▶(◀id as text from users">(),
)

// 4901
expectType<CheckedSql<typeof pg, "select id from users where id = all (select id from items">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 37): …users where id = all ▶(◀select id from items">(),
)

// 5006
expectType<CheckedSql<typeof pg, "select sum(id) filter (where id > 1 from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 23): select sum(id) filter ▶(◀where id > 1 from users">(),
)

// 4701
expectType<CheckedSql<typeof pg, "select array[1, 2 from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ] (line 1, col 13): select array▶[◀1, 2 from users">(),
)

// 4804
expectType<CheckedSql<typeof pg, "select id from users where id = any (array[1,2]">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 37): …users where id = any ▶(◀array[1,2]">(),
)

// 4603
expectType<CheckedSql<typeof pg, "select count(*) over (partition by id from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 22): select count(*) over ▶(◀partition by id from…">(),
)

// 1203
expectType<CheckedSql<typeof pg, "insert into users (id) values (1">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 31): …into users (id) values ▶(◀1">(),
)

// 1505
expectType<CheckedSql<typeof pg, "create table t (id integer">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 16): create table t ▶(◀id integer">(),
)

// 1808
expectType<CheckedSql<typeof pg, "create type e as enum ('a'">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 23): create type e as enum ▶(◀'a'">(),
)

// 4b
expectType<CheckedSql<typeof pg, "select id::numeric(10 from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 19): select id::numeric▶(◀10 from users">(),
)

// ok
expectType<CheckedSql<typeof pg, "select cast(id text) from users">>(
	toBe<"error [dbtyper:4502]: Expected AS in CAST (line 1, col 16): select cast(id ▶text◀) from users">(),
)

// before
expectType<CheckedSql<typeof pg, "select id from users wher (id = 1">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 27): …id from users wher ▶(◀id = 1">(),
)

// ERR-14: 2223 at the alias
expectType<CheckedSql<typeof pg, 'select id as "$schema" from users'>>(
	toBe<'error [dbtyper:2223]: "$schema" is the schema placeholder and may only name a schema (line 1, col 14): select id as ▶"$schema"◀ from users'>(),
)

// 2223b
expectType<CheckedSql<typeof pg, 'select 1 as a; select id as "$schema" from users'>>(
	toBe<'error [dbtyper:2223]: "$schema" is the schema placeholder and may only name a schema (statement 2, line 1, col 29): select id as ▶"$schema"◀ from users'>(),
)

// 2405
expectType<CheckedSql<typeof pg, "select $1 as a", [number]>>(
	toBe<"error [dbtyper:2405]: cannot infer the type of parameter $1; use CAST($1 AS …) (line 1, col 8): select ▶$1◀ as a">(),
)

// ERR-14: a value that does not fit its column, at the value
expectType<CheckedSql<typeof pg, "update users set name = 1 where id = 1">>(
	toBe<"error [dbtyper:2507]: Incompatible value type for column name (line 1, col 25): update users set name = ▶1◀ where id = 1">(),
)

// 3b
expectType<CheckedSql<typeof pg, "insert into users (id, name) values (1, 2)">>(
	toBe<"error [dbtyper:2507]: Incompatible value type for column name (line 1, col 41): …(id, name) values (1, ▶2◀)">(),
)

// 3c
expectType<CheckedSql<typeof lite, "insert into items (id, kind) values ('a', 'b')">>(
	toBe<"error [dbtyper:2510]: column `id` is INTEGER (line 1, col 38): …(id, kind) values (▶'a'◀, 'b')">(),
)

// 3d
expectType<CheckedSql<typeof pg, "create table d (id integer default 'x')">>(
	toBe<"error [dbtyper:2507]: Incompatible value type for column id (line 1, col 36): …d (id integer default ▶'x'◀)">(),
)

// 3e
expectType<CheckedSql<typeof pg, "insert into users (id, name) values (1, 'a'), (2, 3)">>(
	toBe<"error [dbtyper:2507]: Incompatible value type for column name (line 1, col 51): …values (1, 'a'), (2, ▶3◀)">(),
)

// 2515
expectType<CheckedSql<typeof pg, "update users set ok = 'maybe' where id = 1">>(
	toBe<"error [dbtyper:2515]: 'maybe' is not a boolean value; use true or false (line 1, col 23): update users set ok = ▶'maybe'◀ where id = 1">(),
)

// 2700
expectType<CheckedSql<typeof pg, "insert into users (id, name) values (null, 'a')">>(
	toBe<"error [dbtyper:2700]: NULL not allowed for NOT NULL column id (line 1, col 38): …(id, name) values (▶null◀, 'a')">(),
)

// 2515w
expectType<CheckedSql<typeof pg, "select id from users where ok = 'maybe'">>(
	toBe<"error [dbtyper:2515]: 'maybe' is not a boolean value; use true or false (line 1, col 33): …from users where ok = ▶'maybe'◀">(),
)

// ERR-20: a long name of many words is cut
expectType<
	CheckedSql<
		typeof pg,
		'select "ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab" from users'
	>
>(
	toBe<'error [dbtyper:2300]: Unknown column ab ab ab ab ab ab ab ab ab ab ab ab ab a… in SELECT list; double quotes are identifiers; use single quotes for strings (line 1, col 8): …▶"ab ab ab ab ab ab ab ab ab ab ab ab ab …◀…'>(),
)

// 8b
expectType<
	CheckedSql<
		typeof pg,
		"select 'ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab ab', 1 from users"
	>
>(
	toBe<"error [dbtyper:3402]: Scalar expression in SELECT requires AS alias (line 1, col 8): …▶'ab ab ab ab ab ab ab ab ab ab ab ab ab …◀…">(),
)

// 8c
expectType<
	CheckedSql<
		typeof pg,
		"select xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx from users"
	>
>(
	toBe<"error [dbtyper:2300]: Unknown column xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx… in SELECT list (line 1, col 8): …▶xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx…◀…">(),
)

// ERR-14: no left context from the statement before
expectType<
	CheckedSql<
		typeof pg,
		"select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 1 as a; select 'abc from users"
	>
>(toBe<"error [dbtyper:1002]: Unclosed string literal (line 1, col 2858): select ▶'◀abc from users">())

// 17
expectType<CheckedSql<typeof pg, "select 'abc from users">>(
	toBe<"error [dbtyper:1002]: Unclosed string literal (line 1, col 8): select ▶'◀abc from users">(),
)

// 4a
expectType<CheckedSql<typeof pg, "select (select from users) as x">>(
	toBe<"error [dbtyper:3100]: Scalar subquery must project exactly one column (line 1, col 9): select (▶select◀ from users) as x">(),
)

// 4b
expectType<CheckedSql<typeof pg, "select id::numeric(10 from users">>(
	toBe<"error [dbtyper:1008]: Closing bracket not found: ) (line 1, col 19): select id::numeric▶(◀10 from users">(),
)

// 4c
expectType<CheckedSql<typeof pg, "select id from users where id in (select from items)">>(
	toBe<"error [dbtyper:3101]: IN subquery must project exactly one column (line 1, col 28): …id from users where ▶id◀ in (select from items)">(),
)

// ERR-14: 1108 at the word read for BY
expectType<CheckedSql<typeof pg, "select id from users order id desc limit 1">>(
	toBe<"error [dbtyper:1108]: Expected BY after ORDER (line 1, col 28): …id from users order ▶id◀ desc limit 1">(),
)

// 9b
expectType<CheckedSql<typeof pg, "select id from users where id = 1 order id">>(
	toBe<"error [dbtyper:1108]: Expected BY after ORDER (line 1, col 41): …where id = 1 order ▶id◀">(),
)

// ERR-14: 1007 names the token it marks
expectType<CheckedSql<typeof pg, "select count(*) filter (id > 1) as c from users">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: id (line 1, col 25): select count(*) filter (▶id◀ > 1) as c from users">(),
)

// 10b
expectType<CheckedSql<typeof pg, "select extract(year id) from users">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: id (line 1, col 21): select extract(year ▶id◀) from users">(),
)

// 10c
expectType<CheckedSql<typeof pg, "select distinct on id name from users">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: id (line 1, col 20): select distinct on ▶id◀ name from users">(),
)

// ERR-14: 1007 names the token it marks
expectType<CheckedSql<typeof pg, "select $1 from users">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: $1; the parameters argument is missing (line 1, col 8): select ▶$1◀ from users">(),
)
