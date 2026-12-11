// #309 (SQLT-40) against both real SQLite drivers: in ON CONFLICT DO UPDATE an unqualified column is the target row,
// as the type side (test/sqlite/sqlt-40-upsert-unqualified-target-309.test-d.ts) types it.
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
		test("SQLT-40: set value = value + 1 reads the existing row", () => {
			const db = open()
			db.exec(`create table kv (key text primary key, value integer not null, note text)`)
			const upsert = `insert into kv (key, value) values (?, 5) on conflict (key) do update set value = value + 1 returning value`
			const run = () =>
				db
					.prepare(upsert)
					.all("a")
					.map(r => ({ ...(r as object) }))
			assert.deepEqual(run(), [{ value: 5 }])
			assert.deepEqual(run(), [{ value: 6 }])
			assert.deepEqual(run(), [{ value: 7 }])
		})
	})
}
