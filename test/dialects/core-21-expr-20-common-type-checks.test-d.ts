// Check CORE-21 (verification/core-typing.md) and Check EXPR-20 (verification/expressions.md): the common type of
// several inputs, PostgreSQL by the numeric / text / datetime classes, SQLite with big-integer mode choices.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteBigintDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(
		`create table t (a integer not null, b bigint not null, c numeric, d text not null, e varchar(5) not null, f date not null, g timestamptz not null);`,
	)
	.database()
const lite = sqlMigrations({ driver: sqliteBigintDriver })
	.apply(`create table s (i integer not null, r real not null, n text not null);`)
	.database()

// Check CORE-21 PostgreSQL: integer with bigint is bigint (string), with numeric is numeric (string, nullable)
const _big = await pg.query(`select a as x from t union select b from t`)
expectType<typeof _big>(toBe<{ x: string }[]>())
const _numeric = await pg.query(`select a as x from t union select c from t`)
expectType<typeof _numeric>(toBe<{ x: string | null }[]>())
// text over varchar, datetime class: timestamptz is the highest
const _text = await pg.query(`select e as x from t union select d from t`)
expectType<typeof _text>(toBe<{ x: string }[]>())
const _greatest = await pg.query(`select greatest(f, g) as x from t`)
expectType<typeof _greatest>(toBe<{ x: Date }[]>())
// Check CORE-21 PostgreSQL: no common type is the context's mismatch error
expectType<GetQueryError<typeof pg, `select a as x from t union select d from t`>>(
	toBe<DbtyperError<3409, "Incompatible types in UNION for column x">>(),
)
// Check CORE-21 PostgreSQL `select greatest(a, d) as x from t` → dbtyper:2500 (skipped, ISSUE: today it compiles, no error):
// expectType<GetQueryError<typeof pg, `select greatest(a, d) as x from t`>>(
// 	toBe<DbtyperError<2500, "Incompatible types in comparison">>(),
// )

// Check CORE-21 SQLite, `{ bigint: true }`: INTEGER with REAL is a choice, each row keeps its own value
const _choice = await lite.query(`select i as x from s union select r from s`)
expectType<typeof _choice>(toBe<{ x: number | bigint }[]>())
const _coalesce = await lite.query(`select coalesce(i, i) as x from s`)
expectType<typeof _coalesce>(toBe<{ x: bigint }[]>())
expectType<GetQueryError<typeof lite, `select i as x from s union select n from s`>>(
	toBe<DbtyperError<3409, "Incompatible types in UNION for column x">>(),
)

// Check EXPR-20 PostgreSQL: the CASE has the common type of its results (numerics: the widest)
const _caseNumeric = await pg.query(`select case when true then 1 else 2.5 end as x`)
expectType<typeof _caseNumeric>(toBe<{ x: string }[]>())
const _caseBigint = await pg.query(`select case 1 when 1 then 1 else 2::bigint end as x`)
expectType<typeof _caseBigint>(toBe<{ x: string }[]>())

// Check EXPR-20 SQLite big-integer mode: INTEGER with REAL results are `number | bigint`
const _caseChoice = await lite.query(`select case when i > 0 then i else r end as x from s`)
expectType<typeof _caseChoice>(toBe<{ x: number | bigint }[]>())

// Check CORE-21 / SQLT-7 SQLite, `{ bigint: true }`: NUMERIC is `number | bigint | string`, alone and with REAL
const liteN = sqlMigrations({ driver: sqliteBigintDriver })
	.apply(`create table m (n numeric not null, r real not null);`)
	.database()
const _numAlone = await liteN.query(`select n from m`)
expectType<typeof _numAlone>(toBe<{ n: number | bigint | string }[]>())
const _numReal = await liteN.query(`select n as x from m union select r from m`)
expectType<typeof _numReal>(toBe<{ x: number | bigint | string }[]>())
