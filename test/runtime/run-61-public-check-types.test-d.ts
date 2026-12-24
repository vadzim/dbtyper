// RUN-61 (RUN-Q20, ERR-Q5): CheckedSql, QueryRow, GetQueryError and DbtyperError import from the package entry and check SQL
// that another API runs (better-sqlite3 `prepare(sql).get()`), without calling `query`.
import {
	sqlMigrations,
	type GetApplyError,
	type CheckedSql,
	type DbtyperError,
	type GetQueryError,
	type QueryRow,
} from "../../src/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer primary key, name text not null);`)
	.database()

// Check RUN-61: QueryRow is ONE row
expectType<QueryRow<typeof db, "select id from users">>(toBe<{ id: number }>())
expectType<QueryRow<typeof db, "select id, name from users where id = :id", { id: 1 }>>(
	toBe<{ id: number; name: string }>(),
)

// Check RUN-61: a parameter typed CheckedSql accepts valid SQL and gives db.query's compile error for invalid SQL
function get<S extends string>(_sql: CheckedSql<typeof db, S>) {}
get("select id from users")
// @ts-expect-error: dbtyper:2300 as db.query gives
get("select nope from users")
// @ts-expect-error: dbtyper:2300 as db.query gives
void db.query("select nope from users")
function getWith<S extends string>(_sql: CheckedSql<typeof db, S, { id: number }>, _p: { id: number }) {}
getWith("select id from users where id = :id", { id: 1 })
// @ts-expect-error: parameter of another type, as db.query
getWith("select id from users where id = :id", { id: "x" })

// Check RUN-61: GetQueryError is a DbtyperError with that code
type Err = GetQueryError<typeof db, "select nope from users">
expectType<Err>(toBe<DbtyperError<2300, Err["__sql_parser_error__"]>>())
expectType<Err["__sql_parser_error_code__"]>(toBe<2300>())

// CheckedSql of valid SQL is the SQL itself
expectType<CheckedSql<typeof db, "select id from users">>(toBe<"select id from users">())

// Check RUN-61: a non-database D, and a non-migrations D for GetApplyError, are compile errors where the type is written
// @ts-expect-error: D must be a database type
type NotDb = GetQueryError<{}, "select 1">
// @ts-expect-error: D must be a migrations type
type NotMigrations = GetApplyError<string, "x">
export type { NotDb, NotMigrations }
