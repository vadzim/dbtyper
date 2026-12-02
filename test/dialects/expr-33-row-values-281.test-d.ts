// EXPR-33, EXPR-Q8 (#281): row values in IN, against a subquery, with IS [NOT] DISTINCT FROM and IS [NOT] NULL, as
// PostgreSQL and SQLite run them (SPEC-Q EXPR-Q8: typed instead of 2607). Each item is typed once.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, a int not null, b int, name text not null);`)
	.database()

// EXPR-33: a row IN a list of rows, NOT IN, nullable when an item is
const _in = await db.query(
	`select (a, b) in ((1, 2), (3, 4)) as x, (a, id) in ((1, 2)) as y, (a, name) not in ((1, 'a')) as z from t`,
)
expectType<typeof _in>(toBe<{ x: boolean | null; y: boolean; z: boolean }[]>())

// EXPR-33: a row IN a subquery and compared with a subquery (a scalar subquery may return no row: nullable, CORE-4)
const _sub = await db.query(
	`select (a, id) in (select a, id from t) as x, (a, b) in (select a, b from t) as y,
	        (a, id) = (select a, id from t limit 1) as z, (a, id) < (select 1 as p, 2 as q) as w from t`,
)
expectType<typeof _sub>(toBe<{ x: boolean; y: boolean | null; z: boolean | null; w: boolean | null }[]>())

// EXPR-33: IS [NOT] NULL of a row is never NULL; IS NOT NULL narrows every item (CORE-24)
const _isNull = await db.query(`select (a, b) is null as x, (b, b) is not null as y from t`)
expectType<typeof _isNull>(toBe<{ x: boolean; y: boolean }[]>())
const _narrow = await db.query(`select b from t where (a, b) is not null`)
expectType<typeof _narrow>(toBe<{ b: number }[]>())

// EXPR-33: IS [NOT] DISTINCT FROM between rows is never NULL
const _distinct = await db.query(
	`select (a, b) is distinct from (1, null) as x, (b, a) is not distinct from (a, b) as y from t`,
)
expectType<typeof _distinct>(toBe<{ x: boolean; y: boolean }[]>())

// parameters inside rows are typed from the item they stand against
await db.query(`select id from t where (a, name) in (($1, $2), ($3, 'x'))`, [1, "a", 2])
await db.query(`select id from t where (a, b) = (select $1::int as p, $2::int as q)`, [1, 2])

// EXPR-33: 2608 for rows of different lengths, 2607 for a list item that is no row
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) in ((1, 2, 3))`>>>(toBe<2608>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) in ((1, 2), (1))`>>>(toBe<2607>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) in (1, 2)`>>>(toBe<2607>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) in (select a from t)`>>>(toBe<2608>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) = (select a, b, id from t)`>>>(toBe<2608>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) is distinct from (1, 2, 3)`>>>(toBe<2608>())
expectType<Code<GetQueryError<typeof db, `select (a, b) as r from t`>>>(toBe<2607>())

// SQLite: the same forms (booleans are 0/1, SQLT-9), but a row tested with IS NULL is "row value misused" (2607)
const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key, a integer not null, b integer, name text not null);`)
	.database()
const _liteIn = await lite.query(
	`select (a, b) in ((1, 2), (3, 4)) as x, (a, id) in (select a, id from t) as y, (a, id) = (select 1, 2) as z,
	        (a, b) is (1, 2) as w from t`,
)
expectType<typeof _liteIn>(toBe<{ x: number | null; y: number; z: number | null; w: number }[]>())
await lite.query(`select id from t where (a, name) in ((?, ?))`, [1, "a"])
expectType<Code<GetQueryError<typeof lite, `select id from t where (a, b) is null`>>>(toBe<2607>())
expectType<Code<GetQueryError<typeof lite, `select id from t where (a, b) is not null`>>>(toBe<2607>())
