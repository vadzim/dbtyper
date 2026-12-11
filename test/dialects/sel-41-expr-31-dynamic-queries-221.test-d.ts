// #221: Check SEL-41, Check SEL-38 (verification/select.md) and Check EXPR-31 (verification/expressions.md) @ dbtyper-spec
// 7f8c4be (design/dynamic-queries), both dialects. Runtime halves: test/runtime/dynamic-queries-221.test.ts.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pgDriver = postgresSqlDriver({ sql: undefined as never })

// --- Check SEL-41, Check SEL-38: users (id integer not null, name text not null) --------------------------------------
const selSchema = `create table users (id integer not null, name text not null);`
const pg = sqlMigrations({ driver: pgDriver }).apply(selSchema).database()
const lt = sqlMigrations({ driver: sqliteDriver }).apply(selSchema).database()

const s41 =
	`select id, name from users order by case :sort when 'name' then name end, case :sort when 'id' then id end desc` as const
expectType<QueryParamTypes<typeof pg, typeof s41, { sort: "id" }>>(toBe<{ sort: "name" | "id" }>())
expectType<QueryParamTypes<typeof lt, typeof s41, { sort: "id" }>>(toBe<{ sort: "name" | "id" }>())
const _s41a = await pg.query(s41, { sort: "name" })
const _s41b = await lt.query(s41, { sort: "id" })
expectType<typeof _s41a>(toBe<Array<{ id: number; name: string }>>())
expectType<typeof _s41b>(toBe<Array<{ id: number; name: string }>>())
expectType<GetQueryError<typeof pg, typeof s41, { sort: "nme" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof s41, { sort: "nme" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _s41dir =
	`select id from users order by case when :dir = 'asc' then name end asc, case when :dir = 'desc' then name end desc` as const
expectType<QueryParamTypes<typeof pg, typeof _s41dir, { dir: "asc" }>>(toBe<{ dir: "asc" | "desc" }>())
expectType<QueryParamTypes<typeof lt, typeof _s41dir, { dir: "asc" }>>(toBe<{ dir: "asc" | "desc" }>())
const _s41mixed = `select id from users order by case :sort when 'name' then name when 'id' then id end` as const
expectType<GetQueryError<typeof pg, typeof _s41mixed, { sort: "id" }>>(
	toBe<DbtyperError<2502, "Incompatible types in CASE">>(),
)
expectType<GetQueryError<typeof lt, typeof _s41mixed, { sort: "id" }>>(
	toBe<DbtyperError<2502, "Incompatible types in CASE">>(),
)
const _s41col = `select id from users order by :col` as const
type E2514 = DbtyperError<
	2514,
	"A parameter in ORDER BY sorts by a constant value; to choose a column use CASE :col WHEN 'name' THEN name END"
>
expectType<GetQueryError<typeof pg, typeof _s41col, { col: "name" }>>(toBe<E2514>())
expectType<GetQueryError<typeof lt, typeof _s41col, { col: "name" }>>(toBe<E2514>())
const _s41pos = `select id from users order by $1` as const
expectType<GetQueryError<typeof pg, typeof _s41pos, ["name"]>>(
	toBe<
		DbtyperError<
			2514,
			"A parameter in ORDER BY sorts by a constant value; to choose a column use CASE $1 WHEN 'name' THEN name END"
		>
	>(),
)

const s42pg = `select id from users order by id limit :n offset :m` as const
expectType<QueryParamTypes<typeof pg, typeof s42pg, { n: 2; m: 1 }>>(toBe<{ n: number; m: number }>())
const _s42 = await pg.query(s42pg, { n: 2, m: 1 })
expectType<typeof _s42>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof s42pg, { n: null; m: 0 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :n (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof pg, typeof s42pg, { n: "2"; m: 0 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :n (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _s42lt = `select id from users order by id limit ? offset ?` as const
expectType<QueryParamTypes<typeof lt, typeof _s42lt, [2, 1]>>(toBe<[number | bigint, number | bigint]>())
expectType<GetQueryError<typeof lt, typeof _s42lt, [null, 0]>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter ?1 (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
// PARAM-25 (was SEL-42): `limit coalesce(:n, 100)` takes null
const _s42opt = `select id from users order by id limit coalesce(:n, 100)` as const
expectType<QueryParamTypes<typeof pg, typeof _s42opt, { n: null }>>(toBe<{ n: number | null }>())
expectType<QueryParamTypes<typeof lt, typeof _s42opt, { n: null }>>(toBe<{ n: number | bigint | null }>())

// --- Check EXPR-31: users (id text not null, name text not null, age integer not null, active boolean not null) -------
const exprSchema = `create table users (id text not null, name text not null, age integer not null, active boolean not null);`
const epg = sqlMigrations({ driver: pgDriver }).apply(exprSchema).database()
const elt = sqlMigrations({ driver: sqliteDriver }).apply(exprSchema).database()

const e31 = `select case age when 1 then 'one' when 2 then 'two' end as w from users` as const
const _e31a = await epg.query(e31)
const _e31b = await elt.query(e31)
expectType<typeof _e31a>(toBe<Array<{ w: string | null }>>())
expectType<typeof _e31b>(toBe<Array<{ w: string | null }>>())
const _e31bad = `select case age when 'x' then 1 end as w from users` as const
expectType<GetQueryError<typeof epg, typeof _e31bad>>(
	toBe<DbtyperError<2513, "Incompatible types in CASE WHEN value">>(),
)
expectType<GetQueryError<typeof elt, typeof _e31bad>>(
	toBe<DbtyperError<2513, "Incompatible types in CASE WHEN value">>(),
)
const _e31else = `select case age when 1 then 'one' else 2 end as w from users` as const
expectType<GetQueryError<typeof epg, typeof _e31else>>(toBe<DbtyperError<2502, "Incompatible types in CASE">>())
expectType<GetQueryError<typeof elt, typeof _e31else>>(toBe<DbtyperError<2502, "Incompatible types in CASE">>())
const e31p = `select case :p when 'a' then 1 when 'b' then 2 else 0 end as w from users` as const
expectType<QueryParamTypes<typeof epg, typeof e31p, { p: "a" }>>(toBe<{ p: "a" | "b" }>())
expectType<QueryParamTypes<typeof elt, typeof e31p, { p: "a" }>>(toBe<{ p: "a" | "b" }>())
const _e31c = await epg.query(e31p, { p: "a" })
const _e31d = await elt.query(e31p, { p: "b" })
expectType<typeof _e31c>(toBe<Array<{ w: number }>>())
expectType<typeof _e31d>(toBe<Array<{ w: number }>>())
// a WHEN value that is a column types the operand as that column (CORE-6), not a literal union
const _e31col = `select case :p when name then 1 else 0 end as w from users` as const
expectType<QueryParamTypes<typeof epg, typeof _e31col, { p: "a" }>>(toBe<{ p: string }>())
