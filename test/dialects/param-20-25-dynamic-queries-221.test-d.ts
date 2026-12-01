// #221: the dynamic-query idioms, Check PARAM-20 … PARAM-25 (verification/parameters.md @ dbtyper-spec 7f8c4be,
// design/dynamic-queries), both dialects. Runtime halves: test/runtime/dynamic-queries-221.test.ts.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const usersSchema = `create table users (id text not null, age integer not null, active boolean not null default true);`
const postsSchema = `create table posts (id integer not null, title text not null, author text);`
const schema = `${usersSchema} ${postsSchema}`
const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()
const mock = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

// --- Check PARAM-20 ---------------------------------------------------------------------------------------------------
const p20 = `select id from users where (:min is null or age >= :min) and (:id is null or id = :id)` as const
expectType<QueryParamTypes<typeof pg, typeof p20, { min: null; id: null }>>(
	toBe<{ min: number | null; id: string | null }>(),
)
expectType<QueryParamTypes<typeof lt, typeof p20, { min: null; id: null }>>(
	toBe<{ min: number | bigint | null; id: string | null }>(),
)
const _p20a = await pg.query(p20, { min: null, id: null })
const _p20b = await pg.query(p20, { min: 18, id: "a" })
const _p20c = await lt.query(p20, { min: null, id: null })
expectType<typeof _p20a>(toBe<Array<{ id: string }>>())
expectType<typeof _p20b>(toBe<Array<{ id: string }>>())
expectType<typeof _p20c>(toBe<Array<{ id: string }>>())
expectType<GetQueryError<typeof pg, typeof p20, { min: "18"; id: null }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :min">>(),
)
expectType<GetQueryError<typeof lt, typeof p20, { min: "18"; id: null }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :min">>(),
)
const p20pos = `select id from users where ($1 is null or age >= $1) and ($2 is null or id = $2)` as const
expectType<QueryParamTypes<typeof pg, typeof p20pos, [null, null]>>(toBe<[number | null, string | null]>())
const p20lt = `select id from users where (?1 is null or age >= ?1)` as const
expectType<QueryParamTypes<typeof lt, typeof p20lt, [null]>>(toBe<[number | bigint | null]>())
const p20only = `select id from users where :x is null` as const
expectType<GetQueryError<typeof pg, typeof p20only, { x: null }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :x; use CAST(:x AS …)">>(),
)
expectType<GetQueryError<typeof lt, typeof p20only, { x: null }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :x; use CAST(:x AS …)">>(),
)
// PARAM-20: the NULL test counts through a cast (gap 1 of #218)
const p20cast = `select id from users where (:name::text is null or id = :name)` as const
expectType<QueryParamTypes<typeof pg, typeof p20cast, { name: null }>>(toBe<{ name: string | null }>())
const _p20d = await pg.query(p20cast, { name: null })
expectType<typeof _p20d>(toBe<Array<{ id: string }>>())
const p20castOnly = `select id from users where :name::text is null` as const
expectType<QueryParamTypes<typeof pg, typeof p20castOnly, { name: null }>>(toBe<{ name: string | null }>())
const p20castPos = `select id from users where ($1::int is null or age = $1)` as const
expectType<QueryParamTypes<typeof pg, typeof p20castPos, [null]>>(toBe<[number | null]>())
const p20sqlCast = `select id from users where (cast(:x as integer) is null or age = :x)` as const
expectType<QueryParamTypes<typeof pg, typeof p20sqlCast, { x: null }>>(toBe<{ x: number | null }>())
expectType<QueryParamTypes<typeof lt, typeof p20sqlCast, { x: null }>>(toBe<{ x: number | bigint | null }>())

// --- Check PARAM-21 (PostgreSQL) --------------------------------------------------------------------------------------
const p21 = `select title from posts where id = any(:ids)` as const
expectType<QueryParamTypes<typeof pg, typeof p21, { ids: [] }>>(toBe<{ ids: readonly number[] }>())
const _p21 = await pg.query(p21, { ids: [1, 3] })
expectType<typeof _p21>(toBe<Array<{ title: string }>>())
const p21all = `select id from posts where title <> all(:t)` as const
expectType<QueryParamTypes<typeof pg, typeof p21all, { t: [] }>>(toBe<{ t: readonly string[] }>())
expectType<GetQueryError<typeof pg, typeof p21, { ids: ["1"] }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :ids">>(),
)
const p21none = `select id from posts where :a = any(:ids)` as const
expectType<GetQueryError<typeof pg, typeof p21none, { a: 1; ids: [1] }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :a; use CAST(:a AS …)">>(),
)
const p21opt = `select id from posts where (:ids is null or id = any(:ids))` as const
expectType<QueryParamTypes<typeof pg, typeof p21opt, { ids: null }>>(toBe<{ ids: readonly number[] | null }>())

// the cast forms the runtime test sends to a real PostgreSQL (a bare `$1 IS NULL` first is a PostgreSQL error there)
const p20pgRun =
	`select id from users where (:min::int is null or age >= :min) and (:id::text is null or id = :id)` as const
expectType<QueryParamTypes<typeof pg, typeof p20pgRun, { min: null; id: null }>>(
	toBe<{ min: number | null; id: string | null }>(),
)
const p21pgRun = `select id from posts where (:ids::int[] is null or id = any(:ids))` as const
expectType<QueryParamTypes<typeof pg, typeof p21pgRun, { ids: null }>>(toBe<{ ids: readonly number[] | null }>())

// --- Check PARAM-22 (SQLite) ------------------------------------------------------------------------------------------
const p22 = `select title from posts where id in (select value from json_each(:ids))` as const
expectType<QueryParamTypes<typeof lt, typeof p22, { ids: "[1,3]" }>>(toBe<{ ids: string }>())
const _p22 = await lt.query(p22, { ids: "[1,3]" })
expectType<typeof _p22>(toBe<Array<{ title: string }>>())
expectType<GetQueryError<typeof lt, typeof p22, { ids: [1, 3] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof p22, { ids: null }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :ids">>(),
)
const p22opt = `select title from posts where (:ids is null or id in (select value from json_each(:ids)))` as const
expectType<QueryParamTypes<typeof lt, typeof p22opt, { ids: null }>>(toBe<{ ids: string | null }>())

// --- Check PARAM-23 ---------------------------------------------------------------------------------------------------
const p23 = `select title from posts where id in (:ids)` as const
expectType<GetQueryError<typeof pg, typeof p23, { ids: [1, 2] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof mock, typeof p23, { ids: [1, 2] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof lt, typeof p23, { ids: [1, 2] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
const p23eq = `select title from posts where id = :ids` as const
expectType<GetQueryError<typeof pg, typeof p23eq, { ids: [1] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof lt, typeof p23eq, { ids: [1] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
const p23x = `select title from posts where id = :x` as const
expectType<GetQueryError<typeof pg, typeof p23x, { x: "a" }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :x">>(),
)
expectType<GetQueryError<typeof lt, typeof p23x, { x: "a" }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :x">>(),
)

// --- Check PARAM-24 ---------------------------------------------------------------------------------------------------
const p24 =
	`select id from posts order by case :sort when 'title' then title end, case :sort when 'id' then id end desc` as const
expectType<QueryParamTypes<typeof pg, typeof p24, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<QueryParamTypes<typeof lt, typeof p24, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<GetQueryError<typeof pg, typeof p24, { sort: "ttle" }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :sort">>(),
)
expectType<GetQueryError<typeof lt, typeof p24, { sort: "ttle" }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :sort">>(),
)
const p24searched =
	`select id from posts order by case when :sort = 'title' then title end, case when :sort = 'id' then id end` as const
expectType<QueryParamTypes<typeof pg, typeof p24searched, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<QueryParamTypes<typeof lt, typeof p24searched, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
const p24k = `select id from posts order by case :k when 1 then title end, case :k when 2 then author end` as const
expectType<QueryParamTypes<typeof pg, typeof p24k, { k: 1 }>>(toBe<{ k: 1 | 2 }>())
expectType<QueryParamTypes<typeof lt, typeof p24k, { k: 1 }>>(toBe<{ k: 1 | 2 }>())
const p24cast = `select id from posts order by case cast(:s as text) when 'title' then title end` as const
expectType<QueryParamTypes<typeof pg, typeof p24cast, { s: "x" }>>(toBe<{ s: string }>())
expectType<QueryParamTypes<typeof lt, typeof p24cast, { s: "x" }>>(toBe<{ s: string }>())
const p24where = `select id from posts where :p = 'a'` as const
expectType<QueryParamTypes<typeof pg, typeof p24where, { p: "x" }>>(toBe<{ p: string }>())
expectType<QueryParamTypes<typeof lt, typeof p24where, { p: "x" }>>(toBe<{ p: string }>())
const p24col = `select id from posts order by case :n when 'a' then title end, case when title = :n then 1 end` as const
expectType<QueryParamTypes<typeof pg, typeof p24col, { n: "x" }>>(toBe<{ n: string }>())
expectType<QueryParamTypes<typeof lt, typeof p24col, { n: "x" }>>(toBe<{ n: string }>())
const p24null = `select id from posts order by case when :s is null or :s = 'title' then title end` as const
expectType<QueryParamTypes<typeof pg, typeof p24null, { s: null }>>(toBe<{ s: "title" | null }>())
expectType<QueryParamTypes<typeof lt, typeof p24null, { s: null }>>(toBe<{ s: "title" | null }>())

// --- Check PARAM-25 ---------------------------------------------------------------------------------------------------
const p25 = `select id from posts where title = coalesce(:t, title)` as const
expectType<QueryParamTypes<typeof pg, typeof p25, { t: null }>>(toBe<{ t: string | null }>())
expectType<QueryParamTypes<typeof lt, typeof p25, { t: null }>>(toBe<{ t: string | null }>())
const _p25 = await lt.query(p25, { t: null })
expectType<typeof _p25>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof p25, { t: 1 }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :t">>(),
)
expectType<GetQueryError<typeof lt, typeof p25, { t: 1 }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :t">>(),
)
const p25limit = `select id from posts order by id limit coalesce(:limit, 100) offset coalesce(:offset, 0)` as const
expectType<QueryParamTypes<typeof pg, typeof p25limit, { limit: null; offset: null }>>(
	toBe<{ limit: number | null; offset: number | null }>(),
)
const p25cast = `select id from posts limit coalesce(:limit::int, 100)` as const
expectType<QueryParamTypes<typeof pg, typeof p25cast, { limit: null }>>(toBe<{ limit: number | null }>())
const p25ifnull = `select id from posts limit ifnull(:limit, -1)` as const
expectType<QueryParamTypes<typeof lt, typeof p25ifnull, { limit: null }>>(toBe<{ limit: number | bigint | null }>())
const p25params = `select id from posts where title = coalesce(:a, :b)` as const
expectType<QueryParamTypes<typeof pg, typeof p25params, { a: "x"; b: "y" }>>(toBe<{ a: string; b: string }>())
expectType<QueryParamTypes<typeof lt, typeof p25params, { a: "x"; b: "y" }>>(toBe<{ a: string; b: string }>())
const p25nullable = `select id from posts where author = coalesce(:a, author)` as const
expectType<QueryParamTypes<typeof pg, typeof p25nullable, { a: "x" }>>(toBe<{ a: string }>())
expectType<QueryParamTypes<typeof lt, typeof p25nullable, { a: "x" }>>(toBe<{ a: string }>())
