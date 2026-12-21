// Regression for #360: `NOT ILIKE` is the negated ILIKE on PostgreSQL; a SQLite DEFAULT that does not fit its column has
// SQLite's value-mismatch code; a default constraint name taken by another table gets the numeric suffix.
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

// a primary key whose default name another table's explicit constraint holds gets the suffix 1
const _clash = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table one (id integer, constraint two_pkey unique (id), constraint three_pkey unique (id));
		 create table two (id integer primary key);
		 create table three (id integer);
		 alter table three add primary key (id);`,
	)
	.database()
type On<Name extends string> = `insert into two (id) values (1) on conflict on constraint ${Name} do nothing`
expectType<GetQueryError<typeof _clash, On<"two_pkey1">>>(toBe<null>())
expectType<Code<GetQueryError<typeof _clash, On<"two_pkey">>>>(toBe<2220>())
type OnThree<Name extends string> = `insert into three (id) values (1) on conflict on constraint ${Name} do nothing`
expectType<GetQueryError<typeof _clash, OnThree<"three_pkey1">>>(toBe<null>())
expectType<Code<GetQueryError<typeof _clash, OnThree<"three_pkey">>>>(toBe<2220>())
