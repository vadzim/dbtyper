// RUN-20, DSEL-8: PostgresSqlDriver / SqliteSqlDriver used as annotations keep the driver config (#225).
import { sqlMigrations, type SqlDriver } from "../../src/core/sql-database.ts"
import type { PostgresDriver, PostgresSqlDriver } from "../../src/postgres/index.ts"
import type { SqliteSqlDriver } from "../../src/sqlite/index.ts"
import { nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

function fromPostgres(driver: PostgresSqlDriver) {
	return sqlMigrations({ driver }).apply(`create table t (id serial primary key, x text not null);`).database()
}
function fromSqlite(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver }).apply(`create table t (id integer primary key, x text not null);`).database()
}
function fromNodeSqlite(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver }).apply(`create table t (id integer primary key, x text not null);`).database()
}
declare const nodeDriver: ReturnType<typeof nodeSqliteDriver>
fromNodeSqlite(nodeDriver)
function fromGeneric(driver: SqlDriver<PostgresDriver>) {
	return sqlMigrations({ driver }).apply(`create table t (id serial primary key, x text not null);`).database()
}

const _pg = await fromPostgres(null as never).query(`select id, x from t;`)
expectType<typeof _pg>(toBe<{ id: number; x: string }[]>())
const _lite = await fromSqlite(null as never).query(`select id, x from t;`)
expectType<typeof _lite>(toBe<{ id: number; x: string }[]>())
const _generic = await fromGeneric(null as never).query(`select id, x from t;`)
expectType<typeof _generic>(toBe<{ id: number; x: string }[]>())

declare const sqliteBig: SqliteSqlDriver<true>
const _big = await sqlMigrations({ driver: sqliteBig })
	.apply(`create table t (id integer not null);`)
	.database()
	.query(`select id from t;`)
expectType<typeof _big>(toBe<{ id: bigint }[]>())
