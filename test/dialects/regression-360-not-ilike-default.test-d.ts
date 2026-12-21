// Regression for #360: `NOT ILIKE` is the negated ILIKE on PostgreSQL; a SQLite DEFAULT that does not fit its column has
// SQLite's value-mismatch code.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id integer not null, name text not null, nick text, age integer);`)
	.database()

const _notIlike = await pg.query(
	`select name not ilike 'a%' as a, nick not ilike 'a%' as b, name not similar to 'a%' as c from t where name not ilike 'a'`,
)
expectType<typeof _notIlike>(toBe<Array<{ a: boolean; b: boolean | null; c: boolean }>>())
expectType<GetQueryError<typeof pg, `select id from t where age not ilike 'a'`>>(
	toBe<DbtyperError<2803, "LIKE left operand must be text">>(),
)
expectType<GetQueryError<typeof pg, `select id from t where name not ilike 1`>>(
	toBe<DbtyperError<2806, "LIKE pattern must be text">>(),
)
// GLOB is SQLite's: on PostgreSQL `NOT GLOB` is NOT followed by something else
expectType<Code<GetQueryError<typeof pg, `select id from t where name not glob 'a*'`>>>(toBe<5009>())

const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (id integer not null, name text not null);`)
	.database()
const _notGlob = await lite.query(`select id from t where name not glob 'a*' and name not like 'b%'`)
expectType<typeof _notGlob>(toBe<Array<{ id: number }>>())

// DEFAULT mismatch: 2510 on SQLite, 2507 on PostgreSQL
const _liteEmpty = sqlMigrations({ driver: sqliteDriver })
const _pgEmpty = sqlMigrations({ driver: mockDriver })
const _badDefault = `create table a (x integer, y integer default 'abc')` as const
expectType<GetApplyError<typeof _liteEmpty, typeof _badDefault>>(toBe<DbtyperError<2510, "column `y` is INTEGER">>())
expectType<GetApplyError<typeof _pgEmpty, typeof _badDefault>>(
	toBe<DbtyperError<2507, "Incompatible value type for column y">>(),
)
const _textIntoReal = `create table a (r real default 'x')` as const
expectType<GetApplyError<typeof _liteEmpty, typeof _textIntoReal>>(toBe<DbtyperError<2510, "column `r` is REAL">>())
