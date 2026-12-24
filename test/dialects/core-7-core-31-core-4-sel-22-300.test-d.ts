// #300: CORE-7 (CORE-Q10 A) a bare parameter in the select list directly under `INSERT INTO t (cols) SELECT` takes the
// target column's type; CORE-4 / CORE-31 (CORE-Q11 A) an ungrouped aggregate scalar subquery returns one row, so it is
// nullable only through its item; SEL-22 as before.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const tables = `create table users (id integer primary key, name text not null);
create table orders (id integer primary key, user_id integer not null, total integer not null);`
const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(tables)
	.apply(`create table posts (id serial primary key, user_id integer not null, title text);`)
	.database()
const lt = sqlMigrations({ driver: sqliteDriver })
	.apply(tables)
	.apply(`create table posts (id integer primary key, user_id integer not null, title text);`)
	.database()

// CORE-7: the parameter of an INSERT … SELECT item takes its column's type, `| null` for a nullable column
expectType<
	QueryParamTypes<
		typeof pg,
		`insert into posts (user_id, title) select :uid, :title from users where id = 1`,
		{ uid: 1; title: "x" }
	>
>(toBe<{ uid: number; title: string | null }>())
expectType<
	QueryParamTypes<
		typeof lt,
		`insert into posts (user_id, title) select :uid, :title from users where id = 1`,
		{ uid: 1; title: "x" }
	>
>(toBe<{ uid: number | bigint; title: string | null }>())
expectType<QueryParamTypes<typeof pg, `insert into posts (user_id, title) select $1, $2 from users`, [1, "x"]>>(
	toBe<[number, string | null]>(),
)
expectType<
	QueryParamTypes<
		typeof pg,
		`insert into posts (title, user_id) select :t as x, :u as y from users where name = :n`,
		{ t: "a"; u: 1; n: "n" }
	>
>(toBe<{ n: string; t: string | null; u: number }>())
await pg.query(`insert into posts (user_id, title) select :uid, :title from users where id = 1 returning id`, {
	uid: 1,
	title: null,
})
// not inside a derived table, a CTE or a set operation: still 2405
expectType<
	Code<GetQueryError<typeof pg, `insert into posts (user_id) select x from (select :uid as x) d`, { uid: 1 }>>
>(toBe<2405>())
expectType<
	Code<GetQueryError<typeof pg, `with c as (select :a as a) insert into posts (user_id) select a from c`, { a: 1 }>>
>(toBe<2405>())
expectType<Code<GetQueryError<typeof pg, `insert into posts (user_id) select :a union select 1`, { a: 1 }>>>(
	toBe<2405>(),
)
expectType<Code<GetQueryError<typeof pg, `select :p from users`, { p: 1 }>>>(toBe<2405>())
expectType<
	Code<GetQueryError<typeof lt, `insert into posts (user_id) select x from (select :uid as x) d`, { uid: 1 }>>
>(toBe<2405>())
expectType<Code<GetQueryError<typeof lt, `select :p from users`, { p: 1 }>>>(toBe<2405>())
// a value of another type than the column's
expectType<Code<GetQueryError<typeof pg, `insert into posts (user_id) select :a`, { a: "x" }>>>(toBe<2509>())

// CORE-31 / CORE-4: PostgreSQL
const _p1 = await pg.query(
	`select id, (select count(*) from posts) as n, (select max(id) from posts) as m, (select coalesce(max(id), 0) from posts) as c from users`,
)
expectType<typeof _p1>(toBe<{ id: number; n: string; m: number | null; c: number }[]>())
const _p2 = await pg.query(
	`select (select count(*) from posts having count(*) > 1) as h, (select count(*) from posts group by user_id limit 1) as g, (select count(*) from posts limit 1) as l, (select count(*) from posts offset 1) as o, (select count(*) from posts union select 1) as u from users`,
)
expectType<typeof _p2>(
	toBe<{ h: string | null; g: string | null; l: string | null; o: string | null; u: string | null }[]>(),
)
// an aggregate ORDER BY (FN-54), WITHIN GROUP (PGT-51) and FILTER count as an aggregate call
const _p3 = await pg.query(
	`select (select count(id order by id) from posts) as a, (select coalesce(percentile_cont(0.5) within group (order by id), 0) from posts) as p, (select count(id) filter (where id > 1) from posts) as f, (select count(*) over () from posts) as w, (select id from posts) as plain from users`,
)
expectType<typeof _p3>(toBe<{ a: string; p: number; f: string; w: string | null; plain: number | null }[]>())
const _p4 = await pg.query(`select 1 as x from users where (select count(*) from posts) > 0`)
expectType<typeof _p4>(toBe<{ x: number }[]>())
// CORE-4: no aggregate, so it may return no row
const _p5 = await pg.query(`select (select id from users) as s from users`)
expectType<typeof _p5>(toBe<{ s: number | null }[]>())
const _p6 = await pg.query(`select exists (select 1 from users) as x from users`)
expectType<typeof _p6>(toBe<{ x: boolean }[]>())

// CORE-31: SQLite
const _s1 = await lt.query(
	`select id, (select count(*) from posts) as n, (select max(id) from posts) as m, (select coalesce(max(id), 0) from posts) as c from users`,
)
expectType<typeof _s1>(toBe<{ id: number; n: number; m: number | null; c: number }[]>())
const _s2 = await lt.query(
	`select (select count(*) from posts having count(*) > 1) as h, (select count(*) from posts group by user_id limit 1) as g from users`,
)
expectType<typeof _s2>(toBe<{ h: number | null; g: number | null }[]>())
const _s3 = await lt.query(`select (select count(id) filter (where id > 1) from posts) as f from users`)
expectType<typeof _s3>(toBe<{ f: number }[]>())
const _s4 = await lt.query(`select (select id from users) as s from users`)
expectType<typeof _s4>(toBe<{ s: number | null }[]>())

// SEL-22 (Check updated). SPEC-Q SEL-22: the Check says 2504, the registry gives an IN subquery 2505 (2504 is the IN list)
const _q1 = await pg.query(`select id, (select max(total) from orders) as n from users`)
expectType<typeof _q1>(toBe<{ id: number; n: number | null }[]>())
const _q2 = await lt.query(`select id, (select max(total) from orders) as n from users`)
expectType<typeof _q2>(toBe<{ id: number; n: number | null }[]>())
expectType<Code<GetQueryError<typeof pg, `select (select id, name from users) as x from users`>>>(toBe<3100>())
expectType<Code<GetQueryError<typeof lt, `select (select id, name from users) as x from users`>>>(toBe<3100>())
expectType<Code<GetQueryError<typeof pg, `select id from users where name in (select user_id from posts)`>>>(
	toBe<2505>(),
)
