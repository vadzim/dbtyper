// #304: a CTE is visible in every subquery of its statement (SEL-20, SEL-22, SEL-23), both dialects: a WHERE EXISTS
// subquery (the issue's query, already typed on 718de6f) and a derived table (SEL-19), which did not see the CTEs
// (2200), also when the derived table sits inside an EXISTS subquery. A derived table still sees no outer FROM item.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
const tables = `create table t (id integer not null, x integer not null); create table u (id integer, t_id integer);`
const pg = sqlMigrations({ driver: mockDriver }).apply(tables).database()
const lite = sqlMigrations({ driver: sqliteDriver }).apply(tables).database()

// SEL-20, SEL-22: EXISTS over a CTE, with and without FROM in the CTE, correlated or not
const _p1 = await pg.query(`with c as (select 1 as x) select id from t where exists (select 1 from c)`)
expectType<typeof _p1>(toBe<Array<{ id: number }>>())
const _l1 = await lite.query(`with c as (select 1 as x) select id from t where exists (select 1 from c)`)
expectType<typeof _l1>(toBe<Array<{ id: number }>>())
const _p2 = await pg.query(
	`with c as (select 1 as x) select id from t where not exists (select 1 from c where c.x = t.x)`,
)
expectType<typeof _p2>(toBe<Array<{ id: number }>>())
const _l2 = await lite.query(`with c as (select id from t) select id from t where exists (select 1 from c)`)
expectType<typeof _l2>(toBe<Array<{ id: number }>>())

// SEL-19, SEL-20: a derived table reads a CTE of its statement
const _p3 = await pg.query(`with c as (select 1 as x) select x from (select x from c) s`)
expectType<typeof _p3>(toBe<Array<{ x: number }>>())
const _l3 = await lite.query(`with c as (select 1 as x) select x from (select x from c) s`)
expectType<typeof _l3>(toBe<Array<{ x: number }>>())
const _p4 = await pg.query(
	`with c as (select 1 as x) select id from (select id from t where exists (select 1 from c)) s`,
)
expectType<typeof _p4>(toBe<Array<{ id: number }>>())
const _l4 = await lite.query(
	`with c as (select 1 as x) select id from (select id from t where exists (select 1 from c)) s`,
)
expectType<typeof _l4>(toBe<Array<{ id: number }>>())
const _p5 = await pg.query(
	`with c as (select 1 as x) select id from t where exists (select 1 from (select x from c) s)`,
)
expectType<typeof _p5>(toBe<Array<{ id: number }>>())
const _p6 = await pg.query(`with c as (select 1 as x) select s.x from t join (select x from c) s on s.x = t.x`)
expectType<typeof _p6>(toBe<Array<{ x: number }>>())
const _p7 = await pg.query(`with c as (select 1 as x) select y from (select id as y from (select x as id from c) s2) s`)
expectType<typeof _p7>(toBe<Array<{ y: number }>>())
const _p8 = await pg.query(`with c as (select 1 as x) update t set x = 1 from (select x from c) s where s.x = t.x`)
expectType<typeof _p8>(toBe<[]>())

// SEL-19: a derived table still cannot see the outer FROM items; an unknown name is still 2200
expectType<Code<GetQueryError<typeof pg, `select 1 as a from t join (select t.x as y from u) s on true`>>>(toBe<2307>())
expectType<Code<GetQueryError<typeof lite, `with c as (select 1 as x) select x from (select x from d) s`>>>(
	toBe<2200>(),
)
