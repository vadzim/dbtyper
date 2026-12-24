// #384 (ERR-Q10 A, sub-issue of #362): an error about a name the SQL writes points at that name as written, in every
// clause and statement that resolves it, with the qualifier kept. The Check lines themselves are in
// err-13-14-15-16-20-place-checks.test-d.ts; these are the implementer's own cases.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

/** `true` when error text `T` has the place `P` and the excerpt `X`. */
type At<T, P extends string, X extends string> = T extends `error [dbtyper:${number}]: ${string} (${P}): ${X}`
	? true
	: false

// columns, in every clause (2300, 2306, 2307)
expectType<
	At<
		CheckedSql<typeof pg, `select id from users order by ghost`>,
		"line 1, col 31",
		"…id from users order by ▶ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users group by id having ghost > 1`>,
		"line 1, col 41",
		"…group by id having ▶ghost◀ > 1"
	>
>(toBe<true>())
expectType<
	At<CheckedSql<typeof pg, `select count(ghost) from users`>, "line 1, col 14", "select count(▶ghost◀) from users">
>(toBe<true>())
expectType<
	At<CheckedSql<typeof pg, `update users set name = ghost`>, "line 1, col 25", "update users set name = ▶ghost◀">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `insert into users (id) values (1) returning ghost`>,
		"line 1, col 45",
		"…values (1) returning ▶ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select public.users.ghost from users`>,
		"line 1, col 8",
		"select ▶public.users.ghost◀ from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `select id from users where users . ghost = 2`>,
		"line 1, col 28",
		"…id from users where ▶users . ghost◀ = 2"
	>
>(toBe<true>())
// the name is the last token of the text
expectType<
	At<
		CheckedSql<typeof lite, `select id from users order by ghost`>,
		"line 1, col 31",
		"…id from users order by ▶ghost◀"
	>
>(toBe<true>())
// a hint written into the message keeps the place (ERR-25, 3414, SEL-19)
expectType<At<CheckedSql<typeof pg, `select "ghost" from users`>, "line 1, col 8", 'select ▶"ghost"◀ from users'>>(
	toBe<true>(),
)
expectType<
	At<
		CheckedSql<typeof pg, `select id from users union select id from users order by ghost`>,
		"line 1, col 58",
		"…id from users order by ▶ghost◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select * from users u join (select u.id from users) t on true`>,
		"line 1, col 36",
		"…users u join (select ▶u.id◀ from users) t on true"
	>
>(toBe<true>())

// the column names of a write (2300)
expectType<
	At<
		CheckedSql<typeof lite, `update users set ghost = 1 where id = 2`>,
		"line 1, col 18",
		"update users set ▶ghost◀ = 1 where id = 2"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `insert into users (ghost) values (1)`>,
		"line 1, col 20",
		"insert into users (▶ghost◀) values (1)"
	>
>(toBe<true>())

// tables and schemas (2200, 2207, 2214, 2308)
expectType<At<CheckedSql<typeof pg, `select * from ghost`>, "line 1, col 15", "select * from ▶ghost◀">>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `select * from public.ghost`>, "line 1, col 15", "select * from ▶public.ghost◀">>(
	toBe<true>(),
)
expectType<At<CheckedSql<typeof pg, `select * from nope.users`>, "line 1, col 15", "select * from ▶nope.users◀">>(
	toBe<true>(),
)
expectType<
	At<
		CheckedSql<typeof pg, `select * from users u join ghost g on g.id = u.id`>,
		"line 1, col 28",
		"…* from users u join ▶ghost◀ g on g.id = u.id"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `update ghost set id = 1`>, "line 1, col 8", "update ▶ghost◀ set id = 1">>(
	toBe<true>(),
)
expectType<
	At<
		CheckedSql<typeof pg, `delete from public.ghost where id = 1`>,
		"line 1, col 13",
		"delete from ▶public.ghost◀ where id = 1"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `insert into ghost (id) values (1)`>,
		"line 1, col 13",
		"insert into ▶ghost◀ (id) values (1)"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `select ghost.* from users`>, "line 1, col 8", "select ▶ghost.*◀ from users">>(
	toBe<true>(),
)
expectType<
	At<CheckedSql<typeof pg, `create table nope.t (id int)`>, "line 1, col 14", "create table ▶nope◀.t (id int)">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `create type nope.t as enum ('a')`>,
		"line 1, col 13",
		"create type ▶nope◀.t as enum ('a')"
	>
>(toBe<true>())
expectType<At<CheckedSql<typeof pg, `create domain nope.d as int`>, "line 1, col 15", "create domain ▶nope◀.d as int">>(
	toBe<true>(),
)

// a statement that stops at the name is still one statement (no `statement 1`), its excerpt up to its end
expectType<
	At<
		CheckedSql<typeof pg, `insert into users (ghost) values (1); select 1`>,
		"statement 1, line 1, col 20",
		"insert into users (▶ghost◀) values (1);"
	>
>(toBe<true>())

// a valid grouped query still matches its keys (the places of names are not part of a tree, SEL-28)
expectType<CheckedSql<typeof pg, `select lower(name) from users group by lower(name)`>>(
	toBe<`select lower(name) from users group by lower(name)`>(),
)
