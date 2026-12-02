// FN-54, FN-55, SEL-48 (spec PR #42, #297): aggregate ORDER BY, FILTER, NULLS FIRST/LAST. The Check lines of
// verification/functions.md and verification/select.md, in both dialects.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const schema = `create table users (id integer primary key, name text not null, email text);`
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
type PgErr<S extends string> = Code<GetQueryError<typeof pg, S>>
type LiteErr<S extends string> = Code<GetQueryError<typeof lite, S>>

// FN-54 PostgreSQL
const _a = await pg.query(
	`select string_agg(name, ', ' order by name desc nulls last) as names, array_agg(id order by name) as ids from users`,
)
expectType<typeof _a>(toBe<Array<{ names: string | null; ids: readonly number[] | null }>>())
expectType<PgErr<`select string_agg(name, ',' order by ghost) from users`>>(toBe<2300>())
expectType<PgErr<`select lower(name order by id) from users`>>(toBe<3643>())
expectType<PgErr<`select array_agg(id order by name) over () from users`>>(toBe<3645>())
// FN-54: DISTINCT before the arguments, ungrouped columns in a grouped select's aggregate ORDER BY
const _d = await pg.query(`select array_agg(distinct name order by name) as n, count(*) as c from users`)
expectType<typeof _d>(toBe<Array<{ n: readonly string[] | null; c: string }>>())
// FN-54 SQLite
expectType<LiteErr<`select group_concat(name, ',' order by id) over () from users`>>(toBe<3645>())
const _b = await lite.query(
	`select group_concat(name, ',' order by id) as g, string_agg(name, ',' order by name) as s from users`,
)
expectType<typeof _b>(toBe<Array<{ g: string | null; s: string | null }>>())

// FN-55 PostgreSQL
const _f = await pg.query(
	`select count(*) filter (where email is not null) as c, max(id) filter (where name = 'a') as m from users`,
)
expectType<typeof _f>(toBe<Array<{ c: string; m: number | null }>>())
expectType<PgErr<`select count(*) filter (where name) from users`>>(toBe<2600>())
expectType<PgErr<`select lower(name) filter (where true) from users`>>(toBe<3643>())
expectType<PgErr<`select count(*) filter (where ghost = 1) from users`>>(toBe<2300>())
// FILTER after ORDER BY, and with OVER
const _fo = await pg.query(
	`select string_agg(name, ',' order by name) filter (where id > 1) as s, count(*) filter (where id > 1) over () as w from users group by name, id`,
)
expectType<typeof _fo>(toBe<Array<{ s: string | null; w: string }>>())
// a parameter in the condition is typed by it
const _p = await pg.query(`select count(*) filter (where id = :id) as c from users`, { id: 1 })
expectType<typeof _p>(toBe<Array<{ c: string }>>())
// FN-55 SQLite
const _g = await lite.query(
	`select count(*) filter (where email is not null) as c, max(id) filter (where name = 'a') as m from users`,
)
expectType<typeof _g>(toBe<Array<{ c: number; m: number | null }>>())
expectType<LiteErr<`select lower(name) filter (where true) from users`>>(toBe<3643>())

// SEL-48 both dialects
const _n1 = await pg.query(`select id, name from users order by name desc nulls last, id nulls first`)
expectType<typeof _n1>(toBe<Array<{ id: number; name: string }>>())
const _n2 = await lite.query(`select id, name from users order by name desc nulls last, id nulls first`)
expectType<typeof _n2>(toBe<Array<{ id: number; name: string }>>())
const _n3 = await pg.query(`select row_number() over (order by name nulls first) as r from users`)
expectType<typeof _n3>(toBe<Array<{ r: string }>>())
const _n4 = await lite.query(`select row_number() over (order by name nulls first) as r from users`)
expectType<typeof _n4>(toBe<Array<{ r: number }>>())
const _n5 = await pg.query(`select id from users union select id from users order by id asc nulls last`)
expectType<typeof _n5>(toBe<Array<{ id: number }>>())
expectType<PgErr<`select * from users order by name nulls;`>>(toBe<1127>())
expectType<LiteErr<`select * from users order by name nulls;`>>(toBe<1127>())
expectType<PgErr<`select row_number() over (order by name nulls) from users`>>(toBe<1127>())
expectType<PgErr<`select array_agg(id order by name nulls sideways) from users`>>(toBe<1127>())
