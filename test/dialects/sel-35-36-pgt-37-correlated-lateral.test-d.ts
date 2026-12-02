// Integration Test: SEL-19, SEL-23, SEL-35, SEL-36, PGT-37 Checks (verification/select.md, verification/postgres.md
// @ dbtyper-spec 25f8801, design/correlated-subqueries): correlated select-list subqueries, LATERAL
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : never
const ddl = `create table users (id integer not null, name text not null);
	create table orders (id integer not null, user_id integer not null, total integer not null);
	create table accounts (id integer primary key, name text not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const sl = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

// SEL-35: a scalar select-list subquery sees the FROM items of its SELECT; nullable (CORE-4)
const _sel35 = await pg.query(`select u.id, (select count(*) from orders o where o.user_id = u.id) as n from users u`)
expectType<typeof _sel35>(toBe<{ id: number; n: string | null }[]>())
const _sel35sqlite = await sl.query(
	`select u.id, (select count(*) from orders o where o.user_id = u.id) as n from users u`,
)
expectType<typeof _sel35sqlite>(toBe<{ id: number; n: number | null }[]>())
// SEL-35 with SEL-24: an unqualified name binds at the innermost level that has it (`id` is orders.id)
const _sel35b = await pg.query(`select u.id, (select max(total) from orders where user_id = id) as m from users u`)
expectType<typeof _sel35b>(toBe<{ id: number; m: number | null }[]>())
// SEL-35: inside an expression, SQLite text key, without FROM, nested in a WHERE subquery
const _sel35c = await pg.query(
	`select coalesce((select max(o.total) from orders o where o.user_id = u.id), 0) as m from users u`,
)
expectType<typeof _sel35c>(toBe<{ m: number }[]>())
const _sel35d = await sl.query(`select (select count(*) from orders o where o.user_id = u.id) from users u`)
expectType<typeof _sel35d>(toBe<{ "(select count(*) from orders o where o.user_id = u.id)": number | null }[]>())
const _sel35e = await pg.query(`select (select count(*) from orders) as n`)
expectType<typeof _sel35e>(toBe<{ n: string | null }[]>())
const _sel35f = await pg.query(
	`select u.id from users u where exists (select (select 1 from orders o2 where o2.id = o.id and o2.user_id = u.id) from orders o where o.user_id = u.id)`,
)
expectType<typeof _sel35f>(toBe<{ id: number }[]>())
// SEL-35: a CTE read inside a correlated select-list subquery
const _sel35g = await pg.query(
	`with c as (select user_id from orders) select u.id, (select count(*) from c where c.user_id = u.id) as n from users u`,
)
expectType<typeof _sel35g>(toBe<{ id: number; n: string | null }[]>())
// SEL-35: parameters inside a correlated subquery are typed (CORE-6)
const _sel35h = await pg.query(
	`select u.id, (select count(*) from orders o where o.user_id = u.id and o.total > $1) as n from users u`,
	[1],
)
expectType<typeof _sel35h>(toBe<{ id: number; n: string | null }[]>())
const _sel35i = await sl.query(
	`select u.id, (select count(*) from orders o where o.user_id = u.id and o.total > ?) as n from users u`,
	[1],
)
expectType<typeof _sel35i>(toBe<{ id: number; n: number | null }[]>())
// SEL-35: `a IS DISTINCT FROM b` in the list does not end it
const _sel35j = await pg.query(
	`select u.id is distinct from (select max(o.user_id) from orders o where o.user_id = u.id) as d from users u`,
)
expectType<typeof _sel35j>(toBe<{ d: boolean }[]>())
// SEL-35: errors inside the subquery are reported
const q35a = `select (select o.nope from orders o where o.user_id = u.id) as n from users u` as const
// @ts-expect-error
await pg.query(q35a)
expectType<GetQueryError<typeof pg, typeof q35a>>(toBe<DbtyperError<2307, "Unknown qualified column o.nope">>())
const q35b = `select (select o.id, o.total from orders o where o.user_id = u.id) as n from users u` as const
// @ts-expect-error
await pg.query(q35b)
expectType<Code<GetQueryError<typeof pg, typeof q35b>>>(toBe<3100>())

// SEL-23: EXISTS, IN and ANY in the select list see the outer FROM items; EXISTS is not nullable
const _sel23 = await pg.query(`select u.id, exists (select 1 from orders o where o.user_id = u.id) as e from users u`)
expectType<typeof _sel23>(toBe<{ id: number; e: boolean }[]>())
const _sel23b = await pg.query(
	`select u.id in (select o.user_id from orders o where o.total = u.id) as i, u.id = any(select o.user_id from orders o where o.total = u.id) as a from users u`,
)
expectType<typeof _sel23b>(toBe<{ i: boolean; a: boolean }[]>())

// SEL-36: in a grouped query an outer column inside a select-list subquery must be grouped
const q36 =
	`select u.name, (select count(*) from orders o where o.user_id = u.id) as n from users u group by u.name` as const
// @ts-expect-error
await pg.query(q36)
expectType<Code<GetQueryError<typeof pg, typeof q36>>>(toBe<3403>())
const q36b =
	`select u.name, exists (select 1 from orders o where o.user_id = u.id) as e from users u group by u.name` as const
// @ts-expect-error
await pg.query(q36b)
expectType<Code<GetQueryError<typeof pg, typeof q36b>>>(toBe<3403>())
const _sel36 = await pg.query(
	`select u.name, (select count(*) from orders o where o.user_id = u.id) as n from users u group by u.name, u.id`,
)
expectType<typeof _sel36>(toBe<{ name: string; n: string | null }[]>())
// SEL-36: the 3403 of a subquery names the column and says why
expectType<GetQueryError<typeof pg, typeof q36>>(
	toBe<
		DbtyperError<
			3403,
			"Grouped SELECT requires column to appear in GROUP BY or inside an aggregate: u.id is read by a subquery in the SELECT list; an aggregate inside the subquery does not count, so add the column to GROUP BY or aggregate it outside the subquery"
		>
	>(),
)
// SEL-36, SEL-Q7: an aggregate of only outer columns inside the subquery is 3403 (PostgreSQL: the outer query's)
const q36e = `select u.name, (select max(u.id) from orders o) as m from users u group by u.name` as const
// @ts-expect-error
await pg.query(q36e)
expectType<GetQueryError<typeof pg, typeof q36e>>(
	toBe<
		DbtyperError<
			3403,
			"Grouped SELECT requires column to appear in GROUP BY or inside an aggregate: u.id is read by a subquery in the SELECT list; an aggregate inside the subquery does not count, so add the column to GROUP BY or aggregate it outside the subquery"
		>
	>(),
)
// SEL-36: the plain 3403 is unchanged
const q36f = `select u.id from users u group by u.name` as const
// @ts-expect-error
await pg.query(q36f)
expectType<GetQueryError<typeof pg, typeof q36f>>(
	toBe<DbtyperError<3403, "Grouped SELECT requires column to appear in GROUP BY or inside an aggregate">>(),
)
// SEL-36 with SEL-27: grouping by the primary key groups every column of the table
const _sel36b = await pg.query(
	`select a.name, (select count(*) from orders o where o.user_id = a.id) as n from accounts a group by a.id`,
)
expectType<typeof _sel36b>(toBe<{ name: string; n: string | null }[]>())
// SEL-36: the subquery's own columns are free; SQLite has no GROUP BY rule (SQLT-28)
const _sel36c = await pg.query(
	`select u.id, (select max(o.total) from orders o where o.user_id = u.id) as m, count(*) as c from users u group by u.id`,
)
expectType<typeof _sel36c>(toBe<{ id: number; m: number | null; c: string }[]>())
const _sel36d = await sl.query(
	`select u.name, (select count(*) from orders o where o.user_id = u.id) as n from users u group by u.name`,
)
expectType<typeof _sel36d>(toBe<{ name: string; n: number | null }[]>())

// SEL-19: a plain derived table cannot see the FROM items before it; the message says why and what to use
const q19 = `select u.id from users u join (select u.id from users) t on u.id = t.id;` as const
// @ts-expect-error
await pg.query(q19)
expectType<GetQueryError<typeof pg, typeof q19>>(
	toBe<
		DbtyperError<
			2307,
			"Unknown qualified column u.id. A derived table cannot see outer columns; use JOIN LATERAL or a JOIN"
		>
	>(),
)
// @ts-expect-error
await sl.query(q19)
expectType<GetQueryError<typeof sl, typeof q19>>(
	toBe<
		DbtyperError<
			2307,
			"Unknown qualified column u.id. A derived table cannot see outer columns; use a JOIN or a subquery in the select list"
		>
	>(),
)

// SEL-19: a derived table inside a select-list subquery that names an enclosing query's column gets the hint too
const q19b = `select (select t.x from (select u.id as x) t) as r from users u` as const
// @ts-expect-error
await pg.query(q19b)
expectType<GetQueryError<typeof pg, typeof q19b>>(
	toBe<
		DbtyperError<
			2307,
			"Unknown qualified column u.id. A derived table cannot see outer columns; use JOIN LATERAL or a JOIN"
		>
	>(),
)
// @ts-expect-error
await sl.query(q19b)
expectType<GetQueryError<typeof sl, typeof q19b>>(
	toBe<
		DbtyperError<
			2307,
			"Unknown qualified column u.id. A derived table cannot see outer columns; use a JOIN or a subquery in the select list"
		>
	>(),
)

// PGT-37: [CROSS|LEFT] JOIN LATERAL sees the FROM items before it
const _pgt37 = await pg.query(
	`select u.id, t.total from users u cross join lateral (select sum(o.total) as total from orders o where o.user_id = u.id) t`,
)
expectType<typeof _pgt37>(toBe<{ id: number; total: string | null }[]>())
const _pgt37b = await pg.query(
	`select u.id, t.n from users u cross join lateral (select count(*) as n from orders o where o.user_id = u.id) t`,
)
expectType<typeof _pgt37b>(toBe<{ id: number; n: string }[]>())
const _pgt37c = await pg.query(
	`select u.id, t.total from users u left join lateral (select o.total from orders o where o.user_id = u.id order by o.total desc limit 1) t on true`,
)
expectType<typeof _pgt37c>(toBe<{ id: number; total: number | null }[]>())
const _pgt37d = await pg.query(
	`select u.id, t.total from users u join lateral (select o.total from orders o where o.user_id = u.id) t on t.total > 0`,
)
expectType<typeof _pgt37d>(toBe<{ id: number; total: number }[]>())
// PGT-37: only the items before it
const q37a =
	`select 1 as x from users u cross join lateral (select o2.id from orders o where o.id = o2.id) t join orders o2 on true` as const
// @ts-expect-error
await pg.query(q37a)
expectType<Code<GetQueryError<typeof pg, typeof q37a>>>(toBe<2307>())
// PGT-37: a plain derived table is still 2307 (SEL-19)
const q37b = `select u.id from users u join (select o.total from orders o where o.user_id = u.id) t on true` as const
// @ts-expect-error
await pg.query(q37b)
expectType<Code<GetQueryError<typeof pg, typeof q37b>>>(toBe<2307>())
// PGT-37: SQLite keeps 1900 (SQLT-53)
const q37c =
	`select u.id from users u cross join lateral (select o.total from orders o where o.user_id = u.id) t` as const
// @ts-expect-error
await sl.query(q37c)
expectType<GetQueryError<typeof sl, typeof q37c>>(
	toBe<DbtyperError<1900, "LATERAL is PostgreSQL-only; this database is SQLite. Use a correlated subquery">>(),
)
// PGT-37 not yet: comma-LATERAL and LATERAL function calls are compile errors
const q37d = `select u.id from users u, lateral (select o.total from orders o where o.user_id = u.id) t` as const
// @ts-expect-error
await pg.query(q37d)
expectType<Code<GetQueryError<typeof pg, typeof q37d>>>(toBe<1115>())
const q37e = `select u.id from users u cross join lateral generate_series(1, u.id) g` as const
// @ts-expect-error
await pg.query(q37e)
expectType<Code<GetQueryError<typeof pg, typeof q37e>>>(toBe<1121>())
// PGT-37: a LATERAL subquery also sees the enclosing queries' FROM items (SEL-24 levels)
const _pgt37f = await pg.query(
	`select (select t.x from users u2 cross join lateral (select u.id + u2.id as x) t limit 1) as r from users u`,
)
expectType<typeof _pgt37f>(toBe<{ r: number | null }[]>())
const _pgt37g = await pg.query(
	`select u.id, t.x from users u cross join lateral (select s.y as x from orders o cross join lateral (select u.id + o.id as y) s) t`,
)
expectType<typeof _pgt37g>(toBe<{ id: number; x: number }[]>())
const _pgt37h = await pg.query(
	`select u.id from users u where exists (select 1 from orders o left join lateral (select o2.total from orders o2 where o2.user_id = u.id and o2.id = o.id) t on true)`,
)
expectType<typeof _pgt37h>(toBe<{ id: number }[]>())
// PGT-37: an enclosing level's name does not leak into a plain derived table at that level
const q37g = `select (select t.x from users u2 join (select u.id as x) t on true limit 1) as r from users u` as const
// @ts-expect-error
await pg.query(q37g)
expectType<Code<GetQueryError<typeof pg, typeof q37g>>>(toBe<2307>())
// PGT-37: RIGHT and FULL JOIN LATERAL are a compile error, as in PostgreSQL
const q37h =
	`select u.id from users u right join lateral (select o.id from orders o where o.user_id = u.id) t on true` as const
// @ts-expect-error
await pg.query(q37h)
expectType<GetQueryError<typeof pg, typeof q37h>>(
	toBe<
		DbtyperError<
			1125,
			"RIGHT JOIN LATERAL is not allowed: a LATERAL item can only be joined with [INNER | CROSS | LEFT] JOIN"
		>
	>(),
)
const q37i =
	`select u.id from users u full outer join lateral (select o.id from orders o where o.user_id = u.id) t on true` as const
// @ts-expect-error
await pg.query(q37i)
expectType<Code<GetQueryError<typeof pg, typeof q37i>>>(toBe<1125>())
const q37j =
	`select u.id from users u natural full join lateral (select o.id from orders o where o.user_id = u.id) t` as const
// @ts-expect-error
await pg.query(q37j)
expectType<Code<GetQueryError<typeof pg, typeof q37j>>>(toBe<1125>())
