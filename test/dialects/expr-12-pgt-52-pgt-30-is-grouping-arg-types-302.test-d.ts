// EXPR-12, EXPR-10, PGT-52, PGT-30 (spec PR #42, #302): IS [NOT] TRUE|FALSE|UNKNOWN|NULL after a comparison binds
// looser than it, as in PostgreSQL (`id > 1 IS TRUE` is `(id > 1) IS TRUE`); `grouping()` in JOIN ON, UPDATE / DELETE
// WHERE, ON CONFLICT and window definitions (3419); argument types of the new built-ins (3646).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null, age integer not null, active boolean, created timestamptz not null, born date);
create table posts (id integer primary key, user_id integer not null);`,
	)
	.database()
type Err<S extends string> = Code<GetQueryError<typeof db, S>>

// --- EXPR-12 / EXPR-10: IS after a comparison, IN, BETWEEN, LIKE; chained IS ----------------------------------------
const _where = await db.query(`select id from users where id > 1 is true`)
expectType<typeof _where>(toBe<{ id: number }[]>())
const _notFalse = await db.query(`select id from users where name = 'a' is not false`)
expectType<typeof _notFalse>(toBe<{ id: number }[]>())
const _having = await db.query(`select name from users group by name having count(*) > 1 is true`)
expectType<typeof _having>(toBe<{ name: string }[]>())
const _isNull = await db.query(`select id from users where id > 1 is null`)
expectType<typeof _isNull>(toBe<{ id: number }[]>())
const _items = await db.query(
	`select active is true is not false as a, (id > 1 is null) as b, id between 1 and 2 is true as c, not id > 1 is true as d, name in ('a') is not unknown as e, name like 'a%' is false as f, age = 1 is not null as g from users`,
)
expectType<typeof _items>(
	toBe<{ a: boolean; b: boolean; c: boolean; d: boolean; e: boolean; f: boolean; g: boolean }[]>(),
)
// `(age > 1) is true and … or …`: IS binds tighter than AND / OR
const _mixed = await db.query(`select id from users where age > 1 is true and name like 'a' is false or id = 1 is null`)
expectType<typeof _mixed>(toBe<{ id: number }[]>())
// the operand rules stay (EXPR-12): a non-boolean operand is 5002, `IS <other>` after a comparison is 5002
expectType<Err<`select name || 'a' is true as w from users`>>(toBe<5002>())
expectType<Err<`select age > 1 is 3 as w from users`>>(toBe<5002>())
expectType<Err<`select age > 1 is not 3 as w from users`>>(toBe<5003>())

const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table f (id integer primary key, b integer, name text)`)
	.database()
const _lite = await lite.query(
	`select id > 1 is true as x, name = 'a' is not false as y from f where b > 0 is not null`,
)
expectType<typeof _lite>(toBe<{ x: number; y: number }[]>())

// --- PGT-52: grouping() where it never stands ----------------------------------------------------------------------
expectType<Err<`select u.id from users u join posts p on grouping(u.id) = 0`>>(toBe<3419>())
expectType<Err<`update users set name = 'a' where grouping(id) = 0`>>(toBe<3419>())
expectType<Err<`delete from users where grouping(id) = 0`>>(toBe<3419>())
expectType<
	Err<`insert into users (id, name, age, created) values (1, 'a', 1, now()) on conflict (id) where grouping(id) = 0 do nothing`>
>(toBe<3419>())
expectType<
	Err<`insert into users (id, name, age, created) values (1, 'a', 1, now()) on conflict (id) do update set name = 'b' where grouping(users.id) = 0`>
>(toBe<3419>())
// a subquery in the condition is its own query level with its own GROUP BY
const _subOn = await db.query(
	`select u.id from users u join posts p on p.user_id in (select id from users group by id having grouping(id) = 0)`,
)
expectType<typeof _subOn>(toBe<{ id: number }[]>())
const _upd = await db.query(`update users set name = 'grouping' where id = 1`)
expectType<typeof _upd>(toBe<[]>())

// --- PGT-52: grouping() in a window definition (PARTITION BY / ORDER BY by the select-list rule; frame never) --------
const _over = await db.query(
	`select name, count(*) over (partition by grouping(name) order by grouping(name)) as c from users group by name`,
)
expectType<typeof _over>(toBe<{ name: string; c: string }[]>())
const _win = await db.query(
	`select name, count(*) over w as c from users group by name window w as (partition by grouping(name))`,
)
expectType<typeof _win>(toBe<{ name: string; c: string }[]>())
expectType<Err<`select name, count(*) over (partition by grouping(id)) as c from users group by name`>>(toBe<3419>())
expectType<Err<`select name, count(*) over (order by grouping(id)) as c from users group by name`>>(toBe<3419>())
expectType<Err<`select name, count(*) over w as c from users group by name window w as (order by grouping(id))`>>(
	toBe<3419>(),
)
expectType<Err<`select id, count(*) over (partition by grouping(id)) as c from users`>>(toBe<3419>())
expectType<Err<`select id from users window w as (partition by grouping(id))`>>(toBe<3419>())
expectType<
	Err<`select name, count(*) over (order by name rows between grouping(name) preceding and current row) as c from users group by name`>
>(toBe<3419>())

// --- PGT-30 / PGT-52: argument types of the built-ins (3646) --------------------------------------------------------
const _args = await db.query(
	`select to_tsvector('english'::regconfig, name) as v, to_tsvector('english', name) as v2, pg_size_pretty(pg_database_size(current_database())) as s, extract(year from now()) as y, extract(epoch from now() - created) as e, extract(year from '2020-01-01') as z, extract(day from born) as d, pg_size_pretty(null) as n, pg_database_size(1) as o, starts_with(name, 'a') as w from users`,
)
expectType<typeof _args>(
	toBe<
		{
			v: string
			v2: string
			s: string
			y: string
			e: string
			z: string
			d: string | null
			n: string | null
			o: string
			w: boolean
		}[]
	>(),
)
// an aggregate in a call's argument makes the query an aggregate query (CORE-30, #368), so it cannot sit beside a bare column
const _sumArg = await db.query(`select pg_size_pretty(sum(age)) as t from users`)
expectType<typeof _sumArg>(toBe<{ t: string | null }[]>())
expectType<GetQueryError<typeof db, `select pg_size_pretty(name) as x from users`>>(
	toBe<{
		__sql_parser_error_code__: 3646
		__sql_parser_error__: "pg_size_pretty() argument 1 must be a number (bigint or numeric), got text"
	}>(),
)
expectType<Err<`select to_tsvector(42, name) as x from users`>>(toBe<3646>())
expectType<Err<`select to_tsquery(name, 'a') as x from users`>>(toBe<3646>())
expectType<Err<`select extract(year from name) as x from users`>>(toBe<3646>())
expectType<Err<`select extract(year from age) as x from users`>>(toBe<3646>())
expectType<Err<`select pg_size_pretty('1') as x`>>(toBe<3646>())
expectType<Err<`select starts_with(id, 'a') as x from users`>>(toBe<3646>())
expectType<Err<`select hashtext(active) as x from users`>>(toBe<3646>())
expectType<Err<`select pg_notify('ch', age) as x from users`>>(toBe<3646>())
expectType<Err<`select pg_database_size(active) as x from users`>>(toBe<3646>())
// a row without argument kinds stays open (FN-Q5 B)
const _lower = await db.query(`select lower(age) as l from users`)
expectType<typeof _lower>(toBe<{ l: string }[]>())
const _ilike = await db.query(`select name ilike 'a%' is true as i, name not like 'a%' is not true as n from users`)
expectType<typeof _ilike>(toBe<{ i: boolean; n: boolean }[]>())
// regex operators and quantified comparisons are comparisons too (review of #302)
const _regex = await db.query(
	`select id from users where name ~ 'a' is true and name ~* 'a' is not false and name !~ 'a' is not null and name !~* 'a' is not true`,
)
expectType<typeof _regex>(toBe<{ id: number }[]>())
const _quant = await db.query(
	`select id from users where id = any (select user_id from posts) is true and id = all (array[1, 2]) is not false and id < some (select user_id from posts) is not null`,
)
expectType<typeof _quant>(toBe<{ id: number }[]>())
const _glob = await lite.query(`select id from f where name glob 'a*' is not true`)
expectType<typeof _glob>(toBe<{ id: number }[]>())
