// Check CORE-21 SQLite and Check EXPR-20 SQLite (verification/core-typing.md, verification/expressions.md) on real
// SQLite in big-integer mode, node:sqlite (readBigInts) and better-sqlite3 (safeIntegers): each row keeps its own value.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import BetterSqlite3Database from "better-sqlite3"
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = "create table s (i integer not null, r real not null, n numeric not null)"
const betterConn = new BetterSqlite3Database(":memory:")
const nodeConn = new DatabaseSync(":memory:")
for (const conn of [betterConn, nodeConn]) {
	conn.exec(schema)
	conn.exec("insert into s (i, r, n) values (1, 2.5, 3)")
}
const nodeDb = sqlMigrations({ driver: nodeSqliteDriver(nodeConn, { bigint: true }) })
	.apply(schema)
	.database()
const betterDb = sqlMigrations({ driver: betterSqlite3Driver(betterConn, { bigint: true }) })
	.apply(schema)
	.database()

const suite = (name: string, db: typeof nodeDb) =>
	describe(`CORE-21, EXPR-20 big-integer choices on ${name}`, () => {
		test("Check CORE-21: INTEGER union REAL is number | bigint, each row keeps its own value", async () => {
			const rows = await db.query(`select i as x from s union all select r from s`)
			expectType<typeof rows>(toBe<{ x: number | bigint }[]>())
			assert.deepEqual(
				rows.map(r => r.x),
				[1n, 2.5],
			)
		})
		test("Check CORE-21: coalesce(i, i) is a bigint", async () => {
			const rows = await db.query(`select coalesce(i, i) as x from s`)
			expectType<typeof rows>(toBe<{ x: bigint }[]>())
			assert.equal(rows[0]?.x, 1n)
		})
		test("Check EXPR-20: CASE of INTEGER and REAL results is number | bigint", async () => {
			const rows = await db.query(
				`select case when i > 0 then i else r end as x, case when i > 1 then i else r end as y from s`,
			)
			expectType<typeof rows>(toBe<{ x: number | bigint; y: number | bigint }[]>())
			assert.deepEqual({ ...rows[0] }, { x: 1n, y: 2.5 })
		})
		test("Check CORE-21, SQLT-7: NUMERIC (alone and union REAL) is number | bigint | string", async () => {
			const alone = await db.query(`select n from s`)
			expectType<typeof alone>(toBe<{ n: number | bigint | string }[]>())
			assert.equal(alone[0]?.n, 3n)
			const rows = await db.query(`select n as x from s union select r from s`)
			expectType<typeof rows>(toBe<{ x: number | bigint | string }[]>())
			assert.deepEqual(
				rows.map(r => r.x),
				[3n, 2.5],
			)
		})
	})

suite("node:sqlite", nodeDb)
suite("better-sqlite3", betterDb)
