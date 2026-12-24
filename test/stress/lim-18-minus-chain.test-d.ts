// Check LIM-18 (verification/limits.md, spec e89af0a): `a - b - …` with 20 `-` operators over integer columns → typed; 21 →
// dbtyper:5021; 100 chained `+`, 100 `*` and 100 `||` (text) → typed. Skipped until #446 is implemented.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (a integer not null, b integer not null, s text not null, u text not null);`)
	.database()

// Check LIM-18 (pg): 20 chained `-` operators
const _pgMinus20 = await pg.query(
	`select a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a as x from t`,
)
expectType<typeof _pgMinus20>(toBe<{ x: number }[]>())

// Check LIM-18 (pg): 100 chained `+`
const _pgPlus100 = await pg.query(
	`select a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a as x from t`,
)
expectType<typeof _pgPlus100>(toBe<{ x: number }[]>())

// Check LIM-18 (pg): 100 chained `*`
const _pgTimes100 = await pg.query(
	`select a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a as x from t`,
)
expectType<typeof _pgTimes100>(toBe<{ x: number }[]>())

// Check LIM-18 (pg): 100 chained `||` over text
const _pgConcat100 = await pg.query(
	`select s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s as x from t`,
)
expectType<typeof _pgConcat100>(toBe<{ x: string }[]>())

// Check LIM-18 (pg): 21 chained `-` operators → dbtyper:5021
const _pgMinus21 = `select a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b as x from t`
expectType<ErrorCode<GetQueryError<typeof pg, typeof _pgMinus21>>>(toBe<5021>())
expectType<ErrorMessage<GetQueryError<typeof pg, typeof _pgMinus21>>>(
	toBe<"More than 20 chained `-` operators; split the expression into parenthesized groups">(),
)

const sqlite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (a integer not null, b integer not null, s text not null, u text not null);`)
	.database()

// Check LIM-18 (sqlite): 20 chained `-` operators
const _sqliteMinus20 = await sqlite.query(
	`select a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a as x from t`,
)
expectType<typeof _sqliteMinus20>(toBe<{ x: number }[]>())

// Check LIM-18 (sqlite): 100 chained `+`
const _sqlitePlus100 = await sqlite.query(
	`select a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a + b + a as x from t`,
)
expectType<typeof _sqlitePlus100>(toBe<{ x: number }[]>())

// Check LIM-18 (sqlite): 100 chained `*`
const _sqliteTimes100 = await sqlite.query(
	`select a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a * b * a as x from t`,
)
expectType<typeof _sqliteTimes100>(toBe<{ x: number }[]>())

// Check LIM-18 (sqlite): 100 chained `||` over text
const _sqliteConcat100 = await sqlite.query(
	`select s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s || u || s as x from t`,
)
expectType<typeof _sqliteConcat100>(toBe<{ x: string }[]>())

// Check LIM-18 (sqlite): 21 chained `-` operators → dbtyper:5021
const _sqliteMinus21 = `select a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b - a - b as x from t`
expectType<ErrorCode<GetQueryError<typeof sqlite, typeof _sqliteMinus21>>>(toBe<5021>())
expectType<ErrorMessage<GetQueryError<typeof sqlite, typeof _sqliteMinus21>>>(
	toBe<"More than 20 chained `-` operators; split the expression into parenthesized groups">(),
)
