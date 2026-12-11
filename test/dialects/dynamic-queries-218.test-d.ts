// #218: what dbtyper types TODAY for the SQL-only dynamic-query idioms (docs/DYNAMIC-QUERIES.md), both dialects.
// CORE-6 (a parameter takes the type of its position, a NULL test makes it nullable), CORE-7 (no type: 2405).
// Pins the behaviour; the gaps #218 found are closed by #221 (PARAM-20 casts, PARAM-24, PARAM-25), marked "#221" below.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text not null, age integer);`
type Row = { id: number; name: string }
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

// --- 1. Optional filter: `(:p is null or col = :p)` ---------------------------------------------------------------
// CORE-6: the NULL test makes the parameter nullable, on a NOT NULL column too; the other position gives the type.
const filterPg = `select id, name from users where (:name is null or name = :name)` as const
const _f1 = await pg.query(filterPg, { name: "a" })
const _f2 = await pg.query(filterPg, { name: null })
expectType<typeof _f1>(toBe<Row[]>())
expectType<typeof _f2>(toBe<Row[]>())
expectType<GetQueryError<typeof pg, typeof filterPg, { name: 1 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :name (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const filterLt = `select id, name from users where (:name is null or name = :name)` as const
const _f3 = await lt.query(filterLt, { name: null })
expectType<typeof _f3>(toBe<Row[]>())
expectType<GetQueryError<typeof lt, typeof filterLt, { name: 1 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :name (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)

// positional, nullable column; several optional filters in one query
const posPg = `select id from users where ($1 is null or age > $1)` as const
const _p1 = await pg.query(posPg, [null])
const _p2 = await pg.query(posPg, [3])
expectType<typeof _p1>(toBe<Array<{ id: number }>>())
expectType<typeof _p2>(toBe<Array<{ id: number }>>())
const posLt = `select id from users where (?1 is null or age > ?1)` as const
const _p3 = await lt.query(posLt, [null])
expectType<typeof _p3>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof lt, typeof posLt, ["x"]>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter ?1 (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const manyPg = `select id from users where (:name is null or name = :name) and (:age is null or age > :age)` as const
const _m1 = await pg.query(manyPg, { name: null, age: null })
const _m2 = await lt.query(manyPg, { name: "a", age: null })
expectType<typeof _m1>(toBe<Array<{ id: number }>>())
expectType<typeof _m2>(toBe<Array<{ id: number }>>())

// #221 (PARAM-20): with an explicit cast the NULL test makes the parameter nullable too (the typical pgtyped form)
const _castedPg = `select id from users where (:name::text is null or name = :name)` as const
expectType<GetQueryError<typeof pg, typeof _castedPg, { name: null }>>(toBe<null>())
const _castedPos = `select id from users where ($1::int is null or age > $1)` as const
expectType<GetQueryError<typeof pg, typeof _castedPos, [null]>>(toBe<null>())
// #221 (PARAM-25): `col = coalesce(:p, col)` accepts null
const _coalesced = `select id from users where name = coalesce(:name, name)` as const
expectType<GetQueryError<typeof pg, typeof _coalesced, { name: null }>>(toBe<null>())
expectType<GetQueryError<typeof lt, typeof _coalesced, { name: null }>>(toBe<null>())

// --- 2. List membership ---------------------------------------------------------------------------------------------
// PostgreSQL: `= any(:ids)` types :ids as an array of the column's type (an empty array is fine)
const anyPg = `select id from users where id = any(:ids)` as const
const _a1 = await pg.query(anyPg, { ids: [1, 2] })
const _a2 = await pg.query(anyPg, { ids: [] })
expectType<typeof _a1>(toBe<Array<{ id: number }>>())
expectType<typeof _a2>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof anyPg, { ids: ["a"] }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :ids (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof pg, typeof anyPg, { ids: 1 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :ids (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
// a NULL test makes the whole array parameter nullable (`:ids is null` = no filter)
const anyOptPg = `select id from users where id = any(:ids) or :ids is null` as const
const _a3 = await pg.query(anyOptPg, { ids: null })
expectType<typeof _a3>(toBe<Array<{ id: number }>>())
// the explicit cast form
const anyCastPg = `select id from users where id = any(:ids::int[])` as const
const _a4 = await pg.query(anyCastPg, { ids: [1] })
expectType<typeof _a4>(toBe<Array<{ id: number }>>())

// SQLite: the list is one JSON text; json_each's argument is text, the ids inside are not checked
const jsonLt = `select id from users where id in (select value from json_each(:ids))` as const
const _j1 = await lt.query(jsonLt, { ids: "[1,2]" })
expectType<typeof _j1>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof lt, typeof jsonLt, { ids: number[] }>>(
	toBe<
		DbtyperError<
			2512,
			"Parameter :ids takes one value, not an array; for a list use `id IN (SELECT value FROM json_each(:ids))` with JSON text"
		>
	>(),
)
// null is not accepted until the SQL tests it (PARAM-22: `json_each(null)` would silently match no row)
expectType<GetQueryError<typeof lt, typeof jsonLt, { ids: null }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :ids (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
const jsonOptLt = `select id from users where id in (select value from json_each(:ids)) or :ids is null` as const
const _j2 = await lt.query(jsonOptLt, { ids: null })
expectType<typeof _j2>(toBe<Array<{ id: number }>>())

// --- 3. Dynamic sort -------------------------------------------------------------------------------------------------
// #221 (PARAM-24): the simple CASE form types the parameter as the union of the literals, in both dialects
const _sortSimple =
	`select id from users order by case :sort when 'name' then name end, case :sort when 'age' then age end` as const
expectType<GetQueryError<typeof pg, typeof _sortSimple, { sort: "name" }>>(toBe<null>())
expectType<GetQueryError<typeof lt, typeof _sortSimple, { sort: "age" }>>(toBe<null>())
// #221 (PARAM-24): the searched form too: a typo in the sort key is caught
const sortSearched =
	`select id from users order by case when :sort = 'name' then name end, case when :sort = 'age' then age end` as const
const _s1 = await pg.query(sortSearched, { sort: "name" })
expectType<typeof _s1>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof sortSearched, { sort: "bogus" }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
expectType<GetQueryError<typeof pg, typeof sortSearched, { sort: 3 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :sort (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
// the cast form makes the simple CASE work, also as text only
const sortCast =
	`select id from users order by case cast(:sort as text) when 'name' then name end, case cast(:sort as text) when 'age' then age end` as const
const _s3 = await pg.query(sortCast, { sort: "name" })
const _s4 = await lt.query(sortCast, { sort: "bogus" })
expectType<typeof _s3>(toBe<Array<{ id: number }>>())
expectType<typeof _s4>(toBe<Array<{ id: number }>>())
// a boolean flag picks the direction
const sortDir = `select id from users order by case when :desc then age end desc, id` as const
const _s5 = await pg.query(sortDir, { desc: true })
expectType<typeof _s5>(toBe<Array<{ id: number }>>())

// --- 4. Optional limit -----------------------------------------------------------------------------------------------
const limitPg = `select id from users limit coalesce(:limit, 100) offset coalesce(:offset, 0)` as const
const _l1 = await pg.query(limitPg, { limit: 5, offset: 10 })
const _l2 = await lt.query(limitPg, { limit: 5, offset: 10 })
expectType<typeof _l1>(toBe<Array<{ id: number }>>())
expectType<typeof _l2>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof pg, typeof limitPg, { limit: "x"; offset: 0 }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :limit (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
// #221 (PARAM-25): `coalesce(:limit, 100)` takes null, so the default is used; also with a cast
const _limitOpt = `select id from users limit coalesce(:limit, 100)` as const
expectType<GetQueryError<typeof pg, typeof _limitOpt, { limit: null }>>(toBe<null>())
expectType<GetQueryError<typeof lt, typeof _limitOpt, { limit: null }>>(toBe<null>())
const _limitCast = `select id from users limit coalesce(cast(:limit as integer), 100)` as const
expectType<GetQueryError<typeof pg, typeof _limitCast, { limit: null }>>(toBe<null>())
// a NULL test makes it nullable
const limitTested = `select id from users where (:limit is null or :limit > 0) limit coalesce(:limit, 100)` as const
const _l3 = await pg.query(limitTested, { limit: null })
expectType<typeof _l3>(toBe<Array<{ id: number }>>())
