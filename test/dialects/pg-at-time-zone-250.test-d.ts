// #250 (PostgreSQL): `x AT TIME ZONE zone` / `x AT LOCAL`. SPEC-Q PGT-AT-TIME-ZONE: no spec line; PostgreSQL's
// documented rule: timestamptz → timestamp, timestamp → timestamptz, time[tz] → timetz. SQLite has none (DSEL-5: 1900).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id int primary key, ts timestamptz not null, plain timestamp, tm time not null);
		 update t set ts = now() at time zone 'utc';`,
	)
	.database()

// the issue's repro: timestamptz AT TIME ZONE text is timestamp (still `Date`)
const _now = await db.query(`select now() at time zone 'utc' as x`)
expectType<typeof _now>(toBe<{ x: Date }[]>())

// timestamp AT TIME ZONE is timestamptz; nullability follows the operand; AT LOCAL; a cast operand
const _cols = await db.query(
	`select ts at time zone 'Europe/Minsk' as a, plain at time zone 'utc' as b, ts at local as c,
	        tm at time zone 'utc' as d, '2020-01-01'::timestamp at time zone 'utc' as e from t`,
)
expectType<typeof _cols>(toBe<{ a: Date; b: Date | null; c: Date; d: string; e: Date }[]>())

// any case and spacing, a comment between the words, and chained
const _spaced = await db.query(
	`select ts AT  TIME\n\tZONE 'utc' as a, ts at /* c */ time zone 'utc' at time zone 'utc' as b from t`,
)
expectType<typeof _spaced>(toBe<{ a: Date; b: Date }[]>())

// in WHERE, in arithmetic, inside a call, after a column in SET, and the zone as a parameter
await db.query(`select id from t where ts at time zone 'utc' > now() at time zone 'utc' - interval '1 day'`)
const _call = await db.query(`select date_trunc('day', ts at time zone $1) as d from t`, ["utc"])
expectType<typeof _call>(toBe<{ d: Date }[]>())
await db.query(`update t set ts = plain at time zone 'utc' where id = 1`)

// the same function written as a call
const _fn = await db.query(`select timezone('utc', ts) as x from t`)
expectType<typeof _fn>(toBe<{ x: Date }[]>())

// `at` alone is still a bare alias
const _alias = await db.query(`select id at from t`)
expectType<typeof _alias>(toBe<{ at: number }[]>())

// a column named `at` is still a column
const atDb = sqlMigrations({ driver: mockDriver })
	.apply(`create table e (id int primary key, at timestamptz not null);`)
	.database()
const _atCol = await atDb.query(`select at, at at time zone 'utc' as local from e`)
expectType<typeof _atCol>(toBe<{ at: Date; local: Date }[]>())

// SQLite has no AT TIME ZONE (DSEL-5)
const _sqliteDb = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key, ts text not null);`)
	.database()
expectType<GetQueryError<typeof _sqliteDb, `select ts at time zone 'utc' as x from t`>["__sql_parser_error_code__"]>(
	toBe<1900>(),
)
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table u (id integer primary key, ts text);`)
type Code<S extends string> = ErrorCode<GetApplyError<typeof _lite, S>>
expectType<Code<`update u set ts = ts at time zone 'utc';`>>(toBe<1900>())

// #281 (DSEL-5): SQLite has no `at local` token, so a column `at` with the bare alias `local` is read as written
// (SPEC-Q DSEL-AT-LOCAL: SQLite's real behaviour); `at time zone` is still 1900, also in a WHERE and with a comment
const _liteAt = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table e (id integer primary key, at text not null);`)
	.database()
const _atLocal = await _liteAt.query(`select at local from e`)
expectType<typeof _atLocal>(toBe<{ local: string }[]>())
const _atTime = await _liteAt.query(`select at time, at from e`)
expectType<typeof _atTime>(toBe<{ time: string; at: string }[]>())
expectType<
	GetQueryError<
		typeof _liteAt,
		`select id from e where at at /* c */ TIME zone 'utc' > ''`
	>["__sql_parser_error_code__"]
>(toBe<1900>())
