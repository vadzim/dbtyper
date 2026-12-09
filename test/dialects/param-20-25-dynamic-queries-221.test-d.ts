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
const _mock = sqlMigrations({ driver: mockDriver }).apply(schema).database()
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
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :min (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof p20, { min: "18"; id: null }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :min (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _p20pos = `select id from users where ($1 is null or age >= $1) and ($2 is null or id = $2)` as const
expectType<QueryParamTypes<typeof pg, typeof _p20pos, [null, null]>>(toBe<[number | null, string | null]>())
const _p20lt = `select id from users where (?1 is null or age >= ?1)` as const
expectType<QueryParamTypes<typeof lt, typeof _p20lt, [null]>>(toBe<[number | bigint | null]>())
const _p20only = `select id from users where :x is null` as const
expectType<GetQueryError<typeof pg, typeof _p20only, { x: null }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :x; use CAST(:x AS …)">>(),
)
expectType<GetQueryError<typeof lt, typeof _p20only, { x: null }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :x; use CAST(:x AS …)">>(),
)
// PARAM-20: the NULL test counts through a cast (gap 1 of #218)
const p20cast = `select id from users where (:name::text is null or id = :name)` as const
expectType<QueryParamTypes<typeof pg, typeof p20cast, { name: null }>>(toBe<{ name: string | null }>())
const _p20d = await pg.query(p20cast, { name: null })
expectType<typeof _p20d>(toBe<Array<{ id: string }>>())
const _p20castOnly = `select id from users where :name::text is null` as const
expectType<QueryParamTypes<typeof pg, typeof _p20castOnly, { name: null }>>(toBe<{ name: string | null }>())
const _p20castPos = `select id from users where ($1::int is null or age = $1)` as const
expectType<QueryParamTypes<typeof pg, typeof _p20castPos, [null]>>(toBe<[number | null]>())
// PARAM-20 (extends CORE-23): the cast form in every parameter style ($n, ?NNN, @x)
const _p20castN = `select id from users where (cast($1 as integer) is null or age = $1)` as const
expectType<QueryParamTypes<typeof pg, typeof _p20castN, [null]>>(toBe<[number | null]>())
const _p20castNNN = `select id from users where (cast(?1 as integer) is null or age = ?1)` as const
expectType<QueryParamTypes<typeof lt, typeof _p20castNNN, [null]>>(toBe<[number | bigint | null]>())
const _p20castAt = `select id from users where (cast(@min as integer) is null or age >= @min)` as const
expectType<QueryParamTypes<typeof lt, typeof _p20castAt, { min: null }>>(toBe<{ min: number | bigint | null }>())
const _p20at = `select id from users where (@min is null or age >= @min)` as const
expectType<QueryParamTypes<typeof lt, typeof _p20at, { min: null }>>(toBe<{ min: number | bigint | null }>())
const _p20sqlCast = `select id from users where (cast(:x as integer) is null or age = :x)` as const
expectType<QueryParamTypes<typeof pg, typeof _p20sqlCast, { x: null }>>(toBe<{ x: number | null }>())
expectType<QueryParamTypes<typeof lt, typeof _p20sqlCast, { x: null }>>(toBe<{ x: number | bigint | null }>())

// --- Check PARAM-21 (PostgreSQL) --------------------------------------------------------------------------------------
const p21 = `select title from posts where id = any(:ids)` as const
expectType<QueryParamTypes<typeof pg, typeof p21, { ids: [] }>>(toBe<{ ids: readonly number[] }>())
const _p21 = await pg.query(p21, { ids: [1, 3] })
expectType<typeof _p21>(toBe<Array<{ title: string }>>())
const _p21all = `select id from posts where title <> all(:t)` as const
expectType<QueryParamTypes<typeof pg, typeof _p21all, { t: [] }>>(toBe<{ t: readonly string[] }>())
expectType<GetQueryError<typeof pg, typeof p21, { ids: ["1"] }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :ids (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _p21none = `select id from posts where :a = any(:ids)` as const
expectType<GetQueryError<typeof pg, typeof _p21none, { a: 1; ids: [1] }>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter :a; use CAST(:a AS …)">>(),
)
const _p21opt = `select id from posts where (:ids is null or id = any(:ids))` as const
expectType<QueryParamTypes<typeof pg, typeof _p21opt, { ids: null }>>(toBe<{ ids: readonly number[] | null }>())

// the cast forms the runtime test sends to a real PostgreSQL (a bare `$1 IS NULL` first is a PostgreSQL error there)
const _p20pgRun =
	`select id from users where (:min::int is null or age >= :min) and (:id::text is null or id = :id)` as const
expectType<QueryParamTypes<typeof pg, typeof _p20pgRun, { min: null; id: null }>>(
	toBe<{ min: number | null; id: string | null }>(),
)
const _p21pgRun = `select id from posts where (:ids::int[] is null or id = any(:ids))` as const
expectType<QueryParamTypes<typeof pg, typeof _p21pgRun, { ids: null }>>(toBe<{ ids: readonly number[] | null }>())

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
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :ids (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _p22opt = `select title from posts where (:ids is null or id in (select value from json_each(:ids)))` as const
expectType<QueryParamTypes<typeof lt, typeof _p22opt, { ids: null }>>(toBe<{ ids: string | null }>())

// --- Check PARAM-23 ---------------------------------------------------------------------------------------------------
const _p23 = `select title from posts where id in (:ids)` as const
expectType<GetQueryError<typeof pg, typeof _p23, { ids: [1, 2] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof _mock, typeof _p23, { ids: [1, 2] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof lt, typeof _p23, { ids: [1, 2] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
const _p23eq = `select title from posts where id = :ids` as const
expectType<GetQueryError<typeof pg, typeof _p23eq, { ids: [1] }>>(
	toBe<DbtyperError<2512, "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`">>(),
)
expectType<GetQueryError<typeof lt, typeof _p23eq, { ids: [1] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
const _p23x = `select title from posts where id = :x` as const
expectType<GetQueryError<typeof pg, typeof _p23x, { x: "a" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :x (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof _p23x, { x: "a" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :x (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)

// --- Check PARAM-24 ---------------------------------------------------------------------------------------------------
const _p24 =
	`select id from posts order by case :sort when 'title' then title end, case :sort when 'id' then id end desc` as const
expectType<QueryParamTypes<typeof pg, typeof _p24, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<QueryParamTypes<typeof lt, typeof _p24, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<GetQueryError<typeof pg, typeof _p24, { sort: "ttle" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof _p24, { sort: "ttle" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _p24searched =
	`select id from posts order by case when :sort = 'title' then title end, case when :sort = 'id' then id end` as const
expectType<QueryParamTypes<typeof pg, typeof _p24searched, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
expectType<QueryParamTypes<typeof lt, typeof _p24searched, { sort: "id" }>>(toBe<{ sort: "title" | "id" }>())
const _p24k = `select id from posts order by case :k when 1 then title end, case :k when 2 then author end` as const
expectType<QueryParamTypes<typeof pg, typeof _p24k, { k: 1 }>>(toBe<{ k: 1 | 2 }>())
expectType<QueryParamTypes<typeof lt, typeof _p24k, { k: 1 }>>(toBe<{ k: 1 | 2 }>())
const _p24cast = `select id from posts order by case cast(:s as text) when 'title' then title end` as const
expectType<QueryParamTypes<typeof pg, typeof _p24cast, { s: "x" }>>(toBe<{ s: string }>())
expectType<QueryParamTypes<typeof lt, typeof _p24cast, { s: "x" }>>(toBe<{ s: string }>())
const _p24where = `select id from posts where :p = 'a'` as const
expectType<QueryParamTypes<typeof pg, typeof _p24where, { p: "x" }>>(toBe<{ p: string }>())
expectType<QueryParamTypes<typeof lt, typeof _p24where, { p: "x" }>>(toBe<{ p: string }>())
const _p24col =
	`select id from posts order by case :n when 'a' then title end, case when title = :n then 1 end` as const
expectType<QueryParamTypes<typeof pg, typeof _p24col, { n: "x" }>>(toBe<{ n: string }>())
expectType<QueryParamTypes<typeof lt, typeof _p24col, { n: "x" }>>(toBe<{ n: string }>())
const _p24null = `select id from posts order by case when :s is null or :s = 'title' then title end` as const
expectType<QueryParamTypes<typeof pg, typeof _p24null, { s: null }>>(toBe<{ s: "title" | null }>())
expectType<QueryParamTypes<typeof lt, typeof _p24null, { s: null }>>(toBe<{ s: "title" | null }>())

// --- Check PARAM-25 ---------------------------------------------------------------------------------------------------
const p25 = `select id from posts where title = coalesce(:t, title)` as const
expectType<QueryParamTypes<typeof pg, typeof p25, { t: null }>>(toBe<{ t: string | null }>())
expectType<QueryParamTypes<typeof lt, typeof p25, { t: null }>>(toBe<{ t: string | null }>())
const _p25 = await lt.query(p25, { t: null })
expectType<typeof _p25>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof p25, { t: 1 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :t (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof lt, typeof p25, { t: 1 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :t (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const _p25limit = `select id from posts order by id limit coalesce(:limit, 100) offset coalesce(:offset, 0)` as const
expectType<QueryParamTypes<typeof pg, typeof _p25limit, { limit: null; offset: null }>>(
	toBe<{ limit: number | null; offset: number | null }>(),
)
const _p25cast = `select id from posts limit coalesce(:limit::int, 100)` as const
expectType<QueryParamTypes<typeof pg, typeof _p25cast, { limit: null }>>(toBe<{ limit: number | null }>())
const _p25ifnull = `select id from posts limit ifnull(:limit, -1)` as const
expectType<QueryParamTypes<typeof lt, typeof _p25ifnull, { limit: null }>>(toBe<{ limit: number | bigint | null }>())
const _p25params = `select id from posts where title = coalesce(:a, :b)` as const
expectType<QueryParamTypes<typeof pg, typeof _p25params, { a: "x"; b: "y" }>>(toBe<{ a: string; b: string }>())
expectType<QueryParamTypes<typeof lt, typeof _p25params, { a: "x"; b: "y" }>>(toBe<{ a: string; b: string }>())
const _p25nullable = `select id from posts where author = coalesce(:a, author)` as const
expectType<QueryParamTypes<typeof pg, typeof _p25nullable, { a: "x" }>>(toBe<{ a: string }>())
expectType<QueryParamTypes<typeof lt, typeof _p25nullable, { a: "x" }>>(toBe<{ a: string }>())
