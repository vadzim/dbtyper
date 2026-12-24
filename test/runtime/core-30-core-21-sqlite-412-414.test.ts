// #412 (CORE-30, SQLT-66, CORE-2, CORE-31) and #414 (CORE-21, SQLT-45, SQLT-46) on real SQLite: node:sqlite and
// better-sqlite3, with and without big-integer mode. Edge cases beyond the Check lines (METHOD 6.5: those are the
// test agent's).
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import BetterSqlite3Database from "better-sqlite3"
import { sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table e (i integer not null, r real not null, nr integer, tx text not null);
create table s (i integer not null, r real not null, n numeric not null, tx text not null, nt text, b blob not null);`
const connections = () => {
	const better = new BetterSqlite3Database(":memory:")
	const node = new DatabaseSync(":memory:")
	for (const conn of [better, node]) {
		conn.exec(schema)
		conn.exec("insert into s values (1, 2.5, 'abc', 'x', null, x'01')")
	}
	return { better, node }
}
const plain = connections()
const big = connections()
const dbs = {
	node: sqlMigrations({ driver: nodeSqliteDriver(plain.node) })
		.apply(schema)
		.database(),
	better: sqlMigrations({ driver: betterSqlite3Driver(plain.better) })
		.apply(schema)
		.database(),
}
const bigDbs = {
	node: sqlMigrations({ driver: nodeSqliteDriver(big.node, { bigint: true }) })
		.apply(schema)
		.database(),
	better: sqlMigrations({ driver: betterSqlite3Driver(big.better, { bigint: true }) })
		.apply(schema)
		.database(),
}

for (const [name, db] of Object.entries(dbs) as [string, typeof dbs.node][]) {
	describe(`#412 CORE-30: an aggregate query without GROUP BY over an empty table, ${name}`, () => {
		test("SQLT-66: every column read outside an aggregate call is NULL; CORE-2 decides the item", async () => {
			const rows = await db.query(
				`select i + r as a, coalesce(nr, 0) + 1 as b, i + count(*) as c, coalesce(max(i), i) as d, coalesce(i, count(*)) as e, (i is null) + count(*) as f, count(*) + 1 as g, tx || group_concat(tx) as h from e`,
			)
			expectType<typeof rows>(
				toBe<
					{
						a: number | null
						b: number
						c: number | null
						d: number | null
						e: number
						f: number
						g: number
						h: string | null
					}[]
				>(),
			)
			assert.deepEqual({ ...rows[0] }, { a: null, b: 1, c: null, d: null, e: 0, f: 1, g: 1, h: null })
		})
		test("CORE-24: a WHERE narrowing does not keep a column outside an aggregate non-null; the aggregate keeps it", async () => {
			const rows = await db.query(
				`select nr + count(*) as a, json_group_array(nr) as j from e where nr is not null`,
			)
			expectType<typeof rows>(toBe<{ a: number | null; j: JsonText<readonly number[]> }[]>())
			assert.deepEqual({ ...rows[0] }, { a: null, j: "[]" })
		})
		test("CORE-31: a scalar subquery's single item follows the same rule", async () => {
			const rows = await db.query(`select (select i + count(*) from e) as a, (select count(*) + 1 from e) as b`)
			expectType<typeof rows>(toBe<{ a: number | null; b: number }[]>())
			assert.deepEqual({ ...rows[0] }, { a: null, b: 1 })
		})
		test("a qualified column and a window call over it read the NULL row too", async () => {
			const rows = await db.query(`select e.i * count(*) as a, sum(e.i) over () + count(*) as b from e`)
			expectType<typeof rows>(toBe<{ a: number | null; b: number | null }[]>())
			assert.deepEqual({ ...rows[0] }, { a: null, b: null })
		})
	})

	describe(`#414 CORE-21: SQLite choices over unlike storage classes, ${name}`, () => {
		test("coalesce, ifnull, iif and two-argument max/min give the union of the inputs' TS types", async () => {
			const rows = await db.query(
				`select coalesce(i, tx) as a, ifnull(r, tx) as c, iif(i > 1, i, tx) as d, max(i, tx) as e, min(r, b) as f, coalesce(nt, i) as g, coalesce(tx, b) as h, coalesce(coalesce(nt, i), r) as j, coalesce(nt, i, r) as k from s`,
			)
			expectType<typeof rows>(
				toBe<
					{
						a: number | string
						c: number | string
						d: number | string
						e: number | string
						f: number | Uint8Array
						g: number | string
						h: string | Uint8Array
						j: number | string
						k: number | string
					}[]
				>(),
			)
			const row = rows[0]
			assert.ok(row)
			assert.deepEqual([row.a, row.c, row.d, row.e, row.g, row.h, row.j, row.k], [1, 2.5, "x", "x", 1, "x", 1, 1])
			assert.ok(row.f instanceof Uint8Array || typeof row.f === "number")
		})
		test("SQLT-7: NUMERIC with TEXT has NUMERIC's type", async () => {
			const rows = await db.query(`select coalesce(n, tx) as a, ifnull(tx, n) as b from s`)
			expectType<typeof rows>(toBe<{ a: number | string; b: number | string }[]>())
			assert.deepEqual({ ...rows[0] }, { a: "abc", b: "x" })
		})
		test("a choice compares and concatenates like the any-type (SQLT-56: it fits every class)", async () => {
			const rows = await db.query(`select coalesce(nt, i) = 1 as a, coalesce(nt, i) || 'y' as b from s`)
			expectType<typeof rows>(toBe<{ a: number; b: string }[]>())
			assert.deepEqual({ ...rows[0] }, { a: 1, b: "1y" })
		})
	})
}

for (const [name, db] of Object.entries(bigDbs) as [string, typeof bigDbs.node][]) {
	describe(`#414 CORE-21 in big-integer mode, ${name}`, () => {
		test("an INTEGER input of a choice is a bigint, NUMERIC adds bigint", async () => {
			const rows = await db.query(
				`select coalesce(i, tx) as a, coalesce(n, tx) as b, coalesce(nt, i, r) as c from s`,
			)
			expectType<typeof rows>(
				toBe<{ a: bigint | string; b: number | bigint | string; c: number | bigint | string }[]>(),
			)
			assert.deepEqual({ ...rows[0] }, { a: 1n, b: "abc", c: 1n })
		})
	})
	describe(`#412 CORE-30 in big-integer mode, ${name}`, () => {
		test("i + count(*) over an empty table is NULL", async () => {
			const rows = await db.query(`select i + count(*) as a, count(*) as k from e`)
			expectType<typeof rows>(toBe<{ a: bigint | null; k: bigint }[]>())
			assert.deepEqual({ ...rows[0] }, { a: null, k: 0n })
		})
	})
}
