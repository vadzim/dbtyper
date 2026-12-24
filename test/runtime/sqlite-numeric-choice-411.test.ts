// #411 (CORE-21, SQLT-7): what real SQLite hands back for a choice between a NUMERIC-affinity and a REAL value, on
// both drivers and in both modes: the chosen NUMERIC value unchanged, so text stays text and an integral value is a
// `bigint` in big-integer mode; the types are NUMERIC's (test/sqlite/sqlite-numeric-choice-411.test-d.ts).
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import BetterSqlite3Database from "better-sqlite3"
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = "create table s (k integer not null, n numeric not null, r real not null)"
const open = <C extends { exec(sql: string): unknown }>(conn: C) => {
	conn.exec(schema)
	conn.exec("insert into s (k, n, r) values (1, 5, 1.5), (2, 'abc', 1.5)")
	return conn
}

const plainDbs = {
	"node:sqlite": sqlMigrations({ driver: nodeSqliteDriver(open(new DatabaseSync(":memory:"))) })
		.apply(schema)
		.database(),
	"better-sqlite3": sqlMigrations({ driver: betterSqlite3Driver(open(new BetterSqlite3Database(":memory:"))) })
		.apply(schema)
		.database(),
}
const bigDbs = {
	"node:sqlite": sqlMigrations({ driver: nodeSqliteDriver(open(new DatabaseSync(":memory:")), { bigint: true }) })
		.apply(schema)
		.database(),
	"better-sqlite3": sqlMigrations({
		driver: betterSqlite3Driver(open(new BetterSqlite3Database(":memory:")), { bigint: true }),
	})
		.apply(schema)
		.database(),
}
const sql = `select ifnull(n, r) as a, iif(1, n, r) as b, max(n, r) as c, case when k > 0 then n else r end as d from s order by k`

const plainSuite = (name: string, db: (typeof plainDbs)["node:sqlite"]) =>
	describe(`#411 NUMERIC with REAL on ${name}`, () => {
		test("a chosen NUMERIC value is a number or text", async () => {
			const rows = await db.query(sql)
			type Num = number | string
			expectType<typeof rows>(toBe<Array<{ a: Num; b: Num; c: Num; d: Num }>>())
			assert.deepEqual(
				rows.map(r => ({ ...r })),
				[
					{ a: 5, b: 5, c: 5, d: 5 },
					{ a: "abc", b: "abc", c: "abc", d: "abc" },
				],
			)
		})
	})

const bigSuite = (name: string, db: (typeof bigDbs)["node:sqlite"]) =>
	describe(`#411 NUMERIC with REAL in big-integer mode on ${name}`, () => {
		test("a chosen integral NUMERIC value is a bigint (SQLT-7)", async () => {
			const rows = await db.query(sql)
			type Num = number | bigint | string
			expectType<typeof rows>(toBe<Array<{ a: Num; b: Num; c: Num; d: Num }>>())
			assert.deepEqual(
				rows.map(r => ({ ...r })),
				[
					{ a: 5n, b: 5n, c: 5n, d: 5n },
					{ a: "abc", b: "abc", c: "abc", d: "abc" },
				],
			)
			const plain = await db.query(`select n from s order by k`)
			expectType<typeof plain>(toBe<Array<{ n: Num }>>())
			assert.deepEqual(
				plain.map(r => r.n),
				[5n, "abc"],
			)
		})
	})

for (const name of ["node:sqlite", "better-sqlite3"] as const) {
	plainSuite(name, plainDbs[name])
	bigSuite(name, bigDbs[name])
}
