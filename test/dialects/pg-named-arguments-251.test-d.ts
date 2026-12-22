// #251 (PostgreSQL): named notation `name => value` (and the older `name := value`) in calls of the built-ins that
// take it (PGT-30 make_* functions). SPEC-Q FN-NAMED-ARGS: no spec line; PostgreSQL's documented parameter names.
// A name the function does not have, or a function dbtyper knows no names for, is 3640; SQLite has none (1900).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id int primary key, n int, at timestamptz not null default now() + make_interval(days => 1));`,
	)
	.database()

// the issue's repro
const _secs = await db.query(`select make_interval(secs => 5) as x`)
expectType<typeof _secs>(toBe<{ x: string }[]>())

// several names, mixed with positional ones first, `:=`, no spaces, any case, nullability from the arguments
const _mixed = await db.query(
	`select make_interval(1, days=>2, HOURS := 3) as a, make_date(year => 2020, month => 1, day => n) as b,
	        make_timestamptz(2020, 1, 1, 0, 0, sec => 1.5, timezone => 'UTC') as c, make_time(hour => 1, min => 2, sec => 3) as d,
	        make_timestamp(year => 2020, month => 1, mday => 1, hour => 0, min => 0, sec => 0) as e from t`,
)
expectType<typeof _mixed>(toBe<{ a: string; b: Date | null; c: Date; d: string; e: Date }[]>())

// in WHERE, as a parameter value
await db.query(`select id from t where at < now() + make_interval(mins => $1::int)`, [5])

type Code<S extends string> = ErrorCode<GetQueryError<typeof db, S>>
// a name the function does not have
expectType<Code<`select make_interval(seconds => 5) as x`>>(toBe<3640>())
// a function dbtyper knows no parameter names for
expectType<Code<`select length(s => 'x') as x`>>(toBe<3640>())

// SQLite has no named arguments (DSEL-5)
const _lite = sqlMigrations({ driver: sqliteMockDriver }).database()
expectType<GetQueryError<typeof _lite, `select abs(n => 1) as x`>["__sql_parser_error_code__"]>(toBe<1900>())
