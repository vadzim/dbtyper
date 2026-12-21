// SQLT-79: the SQLite drivers' `dateStorage` option. "text" (default): DATE / DATETIME / TIMESTAMP are `string`;
// "integer" (Prisma's epoch milliseconds): INTEGER values both ways; a text DEFAULT reads `number | string`.
import Database from "better-sqlite3"
import { DatabaseSync } from "node:sqlite"
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const ddl = `create table u (id text primary key not null, created datetime not null, d date, at timestamp default current_timestamp)`
declare const handle: Database.Database
declare const sync: DatabaseSync

// Check SQLT-79: the default "text"
const text = sqlMigrations({ driver: betterSqlite3Driver(handle) })
	.apply(ddl)
	.database()
const _t = await text.query(`select created, d from u`)
expectType<typeof _t>(toBe<{ created: string; d: string | null }[]>())
expectType<Code<GetQueryError<typeof text, `insert into u (id, created) values ('a', 1696625465540)`>>>(toBe<2510>())

// "integer", with each driver
const int = sqlMigrations({ driver: betterSqlite3Driver(handle, { dateStorage: "integer" }) })
	.apply(ddl)
	.database()
const intNode = sqlMigrations({ driver: nodeSqliteDriver(sync, { dateStorage: "integer" }) })
	.apply(ddl)
	.database()
const _ins = await int.query(`insert into u (id, created, d) values ('a', 1696625465540, 19700)`)
expectType<typeof _ins>(toBe<[]>())
const _insNode = await intNode.query(`insert into u (id, created, d) values ('a', 1696625465540, 19700)`)
expectType<typeof _insNode>(toBe<[]>())
const _param = await int.query(`insert into u (id, created) values ('b', :at)`, { at: 1 })
expectType<typeof _param>(toBe<[]>())
// @ts-expect-error a string is not an epoch-milliseconds parameter
await int.query(`insert into u (id, created) values ('b', :at)`, { at: "2026-12-02" })
const _read = await int.query(`select created, d, at from u`)
expectType<typeof _read>(toBe<{ created: number; d: number | null; at: number | string | null }[]>())
const _readNode = await intNode.query(`select created, d, at from u`)
expectType<typeof _readNode>(toBe<{ created: number; d: number | null; at: number | string | null }[]>())
expectType<Code<GetQueryError<typeof int, `insert into u (id, created) values ('c', '2026-12-02')`>>>(toBe<2510>())

// with big integers
const big = sqlMigrations({ driver: betterSqlite3Driver(handle, { dateStorage: "integer", bigint: true }) })
	.apply(ddl)
	.database()
const _big = await big.query(`select created from u`)
expectType<typeof _big>(toBe<{ created: bigint }[]>())
