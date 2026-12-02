// #255 (SPEC-Q SQLT-Q-SYSTEM-TABLES, took A): `sqlite_master` / `sqlite_schema` are built-in read-only tables of a SQLite chain.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (a int)`).database()

const _named = await db.query(`select name from sqlite_master where type = 'table'`)
expectType<typeof _named>(toBe<{ name: string }[]>())
const _schema = await db.query(`select name from sqlite_schema`)
expectType<typeof _schema>(toBe<{ name: string }[]>())
const _star = await db.query(`select * from main.sqlite_master m`)
expectType<typeof _star>(
	toBe<{ type: string; name: string; tbl_name: string; rootpage: number; sql: string | null }[]>(),
)
const _exists = await db.query(`select exists(select 1 from sqlite_master where type='table' and name='t') as ok`)
expectType<typeof _exists>(toBe<{ ok: number }[]>())

// a built-in table is read-only, has only its own columns and no schema but main / temp
// @ts-expect-error
await db.query(`delete from sqlite_master`)
expectType<GetQueryError<typeof db, `delete from sqlite_master`>>(
	toBe<DbtyperError<2200, "Unknown table sqlite_master in DELETE FROM">>(),
)
// @ts-expect-error
await db.query(`select nope from sqlite_master`)
expectType<GetQueryError<typeof db, `select nope from sqlite_master`>>(
	toBe<DbtyperError<2300, "Unknown column nope in SELECT list">>(),
)
// @ts-expect-error
await db.query(`select * from other.sqlite_master`)
expectType<GetQueryError<typeof db, `select * from other.sqlite_master`>>(
	toBe<DbtyperError<2207, "Unknown schema or table other in FROM">>(),
)

const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (a int)`).database()
expectType<GetQueryError<typeof _pg, `select name from sqlite_master`>>(
	toBe<DbtyperError<2200, "Unknown table sqlite_master in FROM">>(),
)
