// EXPR-33 (#268) against both real SQLite drivers: row comparisons `(a, b) op (c, d)` run (SQLite row values, 3.15+) and give 0/1/null,
// as the type side (test/sqlite/expr-33-row-comparison.test-d.ts) types them.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

const require = createRequire(import.meta.url)
const BetterSqlite3 = require("better-sqlite3") as new (path: string) => Db

type Db = { exec(sql: string): void; prepare(sql: string): { all(...p: unknown[]): unknown[] } }

const engines: Array<[string, () => Db]> = [
	["better-sqlite3", () => new BetterSqlite3(":memory:")],
	["node:sqlite", () => new DatabaseSync(":memory:") as unknown as Db],
]

for (const [name, open] of engines) {
	describe(name, () => {
		test("EXPR-33: row comparisons run and give 0, 1 or null", () => {
			const db = open()
			db.exec(`create table t (id integer primary key, a integer not null, b integer);
				insert into t values (1, 1, 2), (2, 2, null), (3, 3, 3);`)
			const rows = (sql: string, ...p: unknown[]) =>
				db
					.prepare(sql)
					.all(...p)
					.map(r => ({ ...(r as object) }))
			assert.deepEqual(
				rows(
					`select id, (a, b) = (1, 2) as e, (a, id) < (2, 5) as l, (a, b) <> (b, a) as n from t order by id`,
				),
				[
					{ id: 1, e: 1, l: 1, n: 1 },
					{ id: 2, e: 0, l: 1, n: null },
					{ id: 3, e: 0, l: 0, n: 0 },
				],
			)
			assert.deepEqual(rows(`select id from t where (a, b) >= (?, ?) order by id`, 2, 1), [{ id: 3 }])
			assert.deepEqual(rows(`select (1, 2) != (1, 3) as x, (1, 2) <= (1, 2) as y`), [{ x: 1, y: 1 }])
		})
		test("EXPR-33: rows of different lengths and a row elsewhere are errors in SQLite too", () => {
			const db = open()
			assert.throws(() => db.prepare(`select (1, 2) = (1, 2, 3)`).all(), /row value misused|2 columns|3 values/i)
			assert.throws(() => db.prepare(`select (1, 2)`).all(), /row value misused/i)
		})
	})
}
