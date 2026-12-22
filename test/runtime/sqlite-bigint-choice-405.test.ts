// #405: what real SQLite hands back in big-integer mode for a choice between INTEGER and REAL values, on both drivers:
// the chosen value unchanged, so a `bigint` where an INTEGER was chosen; the types are `number | bigint`
// (test/sqlite/sqlite-bigint-choice-405.test-d.ts). Arithmetic with a REAL operand gives a `number`.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import BetterSqlite3Database from "better-sqlite3"
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = "create table s (i integer not null, r real not null, nr real, ni integer)"
const betterConn = new BetterSqlite3Database(":memory:")
const nodeConn = new DatabaseSync(":memory:")
for (const conn of [betterConn, nodeConn]) {
	conn.exec(schema)
	conn.exec("insert into s (i, r, nr, ni) values (1, 2.5, null, null)")
}
const nodeDb = sqlMigrations({ driver: nodeSqliteDriver(nodeConn, { bigint: true }) })
	.apply(schema)
	.database()
const betterDb = sqlMigrations({ driver: betterSqlite3Driver(betterConn, { bigint: true }) })
	.apply(schema)
	.database()

const suite = (name: string, db: typeof nodeDb) =>
	describe(`#405 big-integer choices on ${name}`, () => {
		test("coalesce, ifnull, iif, max, min and CASE hand an INTEGER back as a bigint", async () => {
			const rows = await db.query(
				`select coalesce(nr, 0) as a, ifnull(ni, 2.5) as b, iif(i > 0, i, r) as c, min(i, r) as d, max(i, r) as e,
				case when i > 0 then i else r end as f, case when i > 1 then 2.5 else 0 end as g from s`,
			)
			type Choice = number | bigint
			expectType<typeof rows>(
				toBe<Array<{ a: Choice; b: Choice; c: Choice; d: Choice; e: Choice; f: Choice; g: Choice }>>(),
			)
			assert.deepEqual({ ...rows[0] }, { a: 0n, b: 2.5, c: 1n, d: 1n, e: 2.5, f: 1n, g: 0n })
		})
		test("a set operation keeps each branch's value", async () => {
			const rows = await db.query(`select i as x from s union all select r from s`)
			expectType<typeof rows>(toBe<Array<{ x: number | bigint }>>())
			assert.deepEqual(
				rows.map(r => r.x),
				[1n, 2.5],
			)
		})
		test("arithmetic: a REAL operand gives a number, a chosen INTEGER with an integer a bigint", async () => {
			const rows = await db.query(`select i + r as a, coalesce(nr, 0) + 1 as b from s`)
			expectType<typeof rows>(toBe<Array<{ a: number; b: number | bigint }>>())
			assert.deepEqual({ ...rows[0] }, { a: 3.5, b: 1n })
			const sums = await db.query(`select sum(coalesce(nr, 0)) as c from s`)
			expectType<typeof sums>(toBe<Array<{ c: number | bigint | null }>>())
			assert.deepEqual({ ...sums[0] }, { c: 0n })
		})
	})

suite("node:sqlite", nodeDb)
suite("better-sqlite3", betterDb)
