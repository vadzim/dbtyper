// #385 (ERR-Q10 A, sub-issue of #362): an error found after parsing that is about an expression points at the token
// the message names, else at the expression's first token (ERR-14), in the text of ERR-13. The Check lines themselves
// are in err-13-14-15-16-20-place-checks.test-d.ts; these are the implementer's own cases, a sample of each range.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text, tags text[], ok boolean);`
export const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer not null, name text);`)
	.database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

/** `true` when error text `T` has the code `C`, the place `P` and the excerpt `X`. */
type At<
	T,
	C extends number,
	P extends string,
	X extends string,
> = T extends `error [dbtyper:${C}]: ${string} (${P}): ${X}` ? true : false

// ERR-13, ERR-14: types and compatibility (25xx-29xx), at the expression's first token
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where name = 1`>,
		2500,
		"line 1, col 28",
		"…id from users where ▶name◀ = 1"
	>
>(toBe<true>())
expectType<
	CheckedSql<typeof pg, `select id + 'x' from users`> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users u join users v on u.name = v.id`>,
		2500,
		"line 1, col 40",
		"…users u join users v on ▶u.name◀ = v.id"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id between 'a' and 2`>,
		2503,
		"line 1, col 28",
		"…id from users where ▶id◀ between 'a' and 2"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id in (1, 'a')`>,
		2504,
		"line 1, col 28",
		"…id from users where ▶id◀ in (1, 'a')"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select case when ok then 1 else 'a' end from users`>,
		2502,
		"line 1, col 8",
		"select ▶case◀ when ok then 1 else 'a'…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select case id when 'a' then 1 end from users`>,
		2513,
		"line 1, col 8",
		"select ▶case◀ id when 'a' then 1 end…"
	>
>(toBe<true>())
expectType<
	At<CheckedSql<typeof pg, `select id from users where name`>, 2600, "line 1, col 28", "…id from users where ▶name◀">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select case when id then 1 end from users`>,
		2601,
		"line 1, col 8",
		"select ▶case◀ when id then 1 end from…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where not name`>,
		2602,
		"line 1, col 28",
		"…id from users where ▶not◀ name"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id = 1 and name`>,
		2604,
		"line 1, col 28",
		"…id from users where ▶id◀ = 1 and name"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where exists (select 1) and id || 2 = 'x'`>,
		2800,
		"line 1, col 50",
		"…exists (select 1) and ▶id◀ || 2 = 'x'"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id = -'a'`>,
		2900,
		"line 1, col 33",
		"…from users where id = ▶-◀'a'"
	>
>(toBe<true>())
// an operand's error is placed at that operand, inside a longer expression
expectType<
	CheckedSql<
		typeof pg,
		`select id from users where name = 'a' and (id + 1) * 'x' > 2`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`select cast(name as integer) + 'a' from users`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`select id::text + 1 from users`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`select tags[1] + 'x' from users`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`select id from users order by id + 'a'`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users group by id having name = 1`>,
		2500,
		"line 1, col 41",
		"…group by id having ▶name◀ = 1"
	>
>(toBe<true>())

// ERR-13, ERR-14: arrays and subqueries (30xx, 31xx)
expectType<
	At<CheckedSql<typeof pg, `select array[] from users`>, 3000, "line 1, col 8", "select ▶array◀[] from users">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id = any(5)`>,
		3001,
		"line 1, col 28",
		"…id from users where ▶id◀ = any(5)"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select (select id, name) + 1 from users`>,
		3100,
		"line 1, col 8",
		"select ▶(◀select id, name) + 1…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id in (select id, name from users)`>,
		3101,
		"line 1, col 28",
		"…id from users where ▶id◀ in (select id, name…"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select array(select id, name from users) from users`>,
		3104,
		"line 1, col 8",
		"select ▶array◀(select id, name from…"
	>
>(toBe<true>())

// ERR-13, ERR-14: an empty IN list (33xx) at the `)` where the parser stopped; an aggregate where it is not allowed
// (34xx) at the aggregate's name
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id in ()`>,
		3303,
		"line 1, col 35",
		"…from users where id in (▶)◀"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users where id > 1 and max(id) > 1`>,
		3420,
		"line 1, col 39",
		"…users where id > 1 and ▶max◀(id) > 1"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select id from users u join users v on count(*) > 1`>,
		3420,
		"line 1, col 40",
		"…users u join users v on ▶count◀(*) > 1"
	>
>(toBe<true>())

// ERR-13, ERR-14: functions (36xx), at the function's name
expectType<At<CheckedSql<typeof pg, `select now(1) from users`>, 3604, "line 1, col 8", "select ▶now◀(1) from users">>(
	toBe<true>(),
)
expectType<
	At<CheckedSql<typeof pg, `select coalesce() from users`>, 3607, "line 1, col 8", "select ▶coalesce◀() from users">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select array_length(tags) from users`>,
		3613,
		"line 1, col 8",
		"select ▶array_length◀(tags) from users"
	>
>(toBe<true>())
expectType<
	At<CheckedSql<typeof pg, `select ghostfn(id) from users`>, 3619, "line 1, col 8", "select ▶ghostfn◀(id) from users">
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select row_number() from users`>,
		3620,
		"line 1, col 8",
		"select ▶row_number◀() from users"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof pg, `select lag() over () from users`>,
		3605,
		"line 1, col 8",
		"select ▶lag◀() over () from users"
	>
>(toBe<true>())

// SQLite, and the place in a later line and statement (ERR-15, ERR-16)
expectType<
	At<
		CheckedSql<typeof lite, `select id from users where id = 1 and ghostfn(id) = 'a'`>,
		3619,
		"line 1, col 39",
		"…users where id = 1 and ▶ghostfn◀(id) = 'a'"
	>
>(toBe<true>())
expectType<
	At<
		CheckedSql<typeof lite, `select id from users where max(id) > 1`>,
		3420,
		"line 1, col 28",
		"…id from users where ▶max◀(id) > 1"
	>
>(toBe<true>())
expectType<
	CheckedSql<
		typeof pg,
		`select 1;\nselect id\n  from users where id + 'x' = 1`
	> extends "error [dbtyper:2501]: Incompatible types in arithmetic"
		? true
		: false // ERR-Q20 A: 2501 has no place (ERR-19)
>(toBe<true>())
// a GROUP BY key and the same expression written again still compare equal in the text parsed for the place
expectType<
	At<
		CheckedSql<typeof pg, `select -id as a, count(*) as c from users group by -id having -id = 'a'`>,
		2500,
		"line 1, col 63",
		"…group by -id having ▶-◀id = 'a'"
	>
>(toBe<true>())
