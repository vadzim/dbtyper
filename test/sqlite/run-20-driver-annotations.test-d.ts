// RUN-20, DSEL-8: PostgresSqlDriver / SqliteSqlDriver used as annotations keep the driver config (#225).
import { sqlMigrations, type SqlDriver } from "../../src/core/sql-database.ts"
import type { PostgresDriver, PostgresSqlDriver } from "../../src/postgres/index.ts"
import type { SqliteDriver, SqliteSqlDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

function fromPostgres(driver: PostgresSqlDriver) {
	return sqlMigrations({ driver }).apply(`create table t (id serial primary key, x text not null);`).database()
}
function fromSqlite(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver }).apply(`create table t (id integer primary key, x text not null);`).database()
}
function fromGeneric(driver: SqlDriver<PostgresDriver>) {
	return sqlMigrations({ driver }).apply(`create table t (id serial primary key, x text not null);`).database()
}

const pg = await fromPostgres(null as never).query(`select id, x from t;`)
expectType<typeof pg>(toBe<{ id: number; x: string }[]>())
const lite = await fromSqlite(null as never).query(`select id, x from t;`)
expectType<typeof lite>(toBe<{ id: number; x: string }[]>())
const generic = await fromGeneric(null as never).query(`select id, x from t;`)
expectType<typeof generic>(toBe<{ id: number; x: string }[]>())

declare const sqliteBig: SqliteSqlDriver<true>
const big = await sqlMigrations({ driver: sqliteBig }).apply(`create table t (id integer not null);`).database().query(`select id from t;`)
expectType<typeof big>(toBe<{ id: bigint }[]>())
export type _Unused = SqliteDriver
