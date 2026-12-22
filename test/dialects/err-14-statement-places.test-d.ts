// #391 (ERR-Q10 A, remainder of #385, sub-issue of #362): the errors still placed at their statement's first word now
// point at the token they are about (ERR-14), in the text of ERR-13: a select item, the second query of a set
// operation, a WITH / USING / window name, the first of several aggregate calls, the name a DDL statement writes. The
// Check lines themselves are in err-13-14-15-16-20-place-checks.test-d.ts; these are the implementer's own cases.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text, tags text[], ok boolean); create table posts (id integer not null, user_id integer references users(id), title text); create view v as select id from users;`
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
export const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer not null, name text);`)
	.database()

/** `true` when error text `T` has the code `C`, the place `P` and the excerpt `X`. */
type At<
	T,
	C extends number,
	P extends string,
	X extends string,
> = T extends `error [dbtyper:${C}]: ${string} (${P}): ${X}` ? true : false

// ERR-13, ERR-14: Select list and set operations (3402, 3403, 3408, 3409, 3410): at the item or the second query
expectType<At<CheckedSql<typeof pg, `select id, 1 from users`>, 3402, "line 1, col 12", "select id, ▶1◀ from users">>(
	toBe<true>(),
)
expectType<At<CheckedSql<typeof pg, `select id, id from users`>, 3410, "line 1, col 12", "select id, ▶id◀ from users">>(
	toBe<true>(),
)
expectType<
	At<
		CheckedSql<typeof pg, `select id from users union select id, name from users`>,
		3408,
		"line 1, col 28",
		"…id from users union ▶select◀ id, name from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users union select name from users`>,
		3409,
		"line 1, col 28",
		"…id from users union ▶select◀ name from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id, count(*) from users`>,
		3403,
		"line 1, col 8",
		"select ▶id◀, count(*) from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users union all select id, name from users`>,
		3408,
		"line 1, col 32",
		"…id from users union all ▶select◀ id, name from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `insert into users (id) values (1) returning id, id`>,
		3410,
		"line 1, col 49",
		"…(1) returning id, ▶id◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id, name from users group by name`>,
		3403,
		"line 1, col 8",
		"select ▶id◀, name from users group…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `select id from users union select id, name from users`>,
		3408,
		"line 1, col 28",
		"…id from users union ▶select◀ id, name from users"
	>
>(toBe<true>())

// ERR-13, ERR-14: Names in clauses (3210 WITH, 3411 USING, 4604 window) and two aggregate calls (3420): at the name or the first call
expectType<
	At<
		CheckedSql<typeof pg, `select u.id from users u join posts p using (name)`>,
		3411,
		"line 1, col 46",
		"…u join posts p using (▶name◀)"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `with a as (select 1 as x), a as (select 2 as x) select x from a`>,
		3210,
		"line 1, col 28",
		"…a as (select 1 as x), ▶a◀ as (select 2 as x)…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select sum(id) over w from users`>,
		4604,
		"line 1, col 21",
		"select sum(id) over ▶w◀ from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where count(id) > 1 and sum(id) > 2`>,
		3420,
		"line 1, col 28",
		"…id from users where ▶count◀(id) > 1 and sum(id) > 2"
	>
>(toBe<true>())

// ERR-13, ERR-14: DDL catalog errors (32xx, 35xx, 39xx): at the name the statement writes
expectType<
	At<
		CheckedSql<typeof pg, `create table users (id integer)`>,
		3202,
		"line 1, col 14",
		"create table ▶users◀ (id integer)"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop table ghost`>, 3204, "line 1, col 12", "drop table ▶ghost◀">>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users add column name text`>,
		3208,
		"line 1, col 30",
		"…table users add column ▶name◀ text"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users drop column ghost`>,
		3209,
		"line 1, col 31",
		"…table users drop column ▶ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users drop column id`>,
		3213,
		"line 1, col 31",
		"…table users drop column ▶id◀"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop table users`>, 3214, "line 1, col 12", "drop table ▶users◀">>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users rename column ghost to x`>,
		3209,
		"line 1, col 33",
		"…users rename column ▶ghost◀ to x"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create view w (a, b) as select id from users`>,
		3910,
		"line 1, col 13",
		"create view ▶w◀ (a, b) as select id…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create view w (a, a) as select id, name from users`>,
		3410, // CORE-11, #441 (was 3911)
		"line 1, col 19",
		"create view w (a, ▶a◀) as select id, name…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create type mood as enum ('a'); create type mood as enum ('b')`>,
		3205,
		"statement 2, line 1, col 45",
		"create type ▶mood◀ as enum ('b')"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop type ghost`>, 3206, "line 1, col 11", "drop type ▶ghost◀">>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `create schema public`>, 3200, "line 1, col 15", "create schema ▶public◀">>(
	toBe<true>(),
)
expectType<At<CheckedSql<typeof pg, `drop schema ghost`>, 3201, "line 1, col 13", "drop schema ▶ghost◀">>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create view users as select 1 as x`>,
		3211,
		"line 1, col 13",
		"create view ▶users◀ as select 1 as x"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table ghost add column x integer`>,
		3203,
		"line 1, col 13",
		"alter table ▶ghost◀ add column x integer"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table only ghost add column x integer`>,
		3203,
		"line 1, col 13",
		"alter table ▶only ghost◀ add column x integer"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter type ghost add value 'x'`>,
		3207,
		"line 1, col 12",
		"alter type ▶ghost◀ add value 'x'"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create table posts (id integer, id text)`>,
		3202,
		"line 1, col 14",
		"create table ▶posts◀ (id integer, id text)"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users rename column id to name`>,
		3208,
		"line 1, col 39",
		"…rename column id to ▶name◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users alter column ghost set not null`>,
		3209,
		"line 1, col 32",
		"…users alter column ▶ghost◀ set not null"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `alter table users rename to posts`>,
		3211,
		"line 1, col 29",
		"…table users rename to ▶posts◀"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop view ghost`>, 3511, "line 1, col 11", "drop view ▶ghost◀">>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop table v`>, 3502, "line 1, col 12", "drop table ▶v◀">>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `drop table public.ghost`>, 3204, "line 1, col 12", "drop table ▶public.ghost◀">>(
	toBe<true>(),
)
// the window named inside `OVER (…)` too
expectType<
	At<
		CheckedSql<typeof pg, `select sum(id) over (w order by id) from users`>,
		4604,
		"line 1, col 22",
		"select sum(id) over (▶w◀ order by id) from users"
	>
>(toBe<true>())
