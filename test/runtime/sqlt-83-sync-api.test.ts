// SQLT-83 (SQLT-Q23 A): with the built-in SQLite drivers the database also has `querySync` and `streamSync`; they
// check, type and bind exactly like `query` and `stream`. A database without a sync driver has neither.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import BetterSqlite3Database from "better-sqlite3"
import { createDriver, sqlMigrations, type DataBase } from "../../src/core/sql-database.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import type { SqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"

const schema = "create table users (id integer primary key, name text not null)"
const betterConn = new BetterSqlite3Database(":memory:")
const nodeConn = new DatabaseSync(":memory:")
for (const conn of [betterConn, nodeConn]) {
	conn.exec(schema)
	conn.exec("insert into users (name) values ('ann'), ('bob')")
}
const betterDb = sqlMigrations({ driver: betterSqlite3Driver(betterConn) })
	.apply(schema)
	.database()
const nodeDb = sqlMigrations({ driver: nodeSqliteDriver(nodeConn) })
	.apply(schema)
	.database()
const bigDb = sqlMigrations({ driver: nodeSqliteDriver(nodeConn, { bigint: true }) })
	.apply(schema)
	.database()
const pgDb = sqlMigrations({ driver: createDriver<PostgresDriver>({ query: async () => [] }) })
	.apply("create table users (id integer not null)")
	.database()

/** The statement argument `querySync` asks for, given `select nope from users`: the error a call reports (RUN-5). */
type BetterNope = Parameters<typeof betterDb.querySync<"select nope from users">>[0]
type NodeNope = Parameters<typeof nodeDb.querySync<"select nope from users">>[0]
type Code<E> = E extends `error [dbtyper:${infer C extends number}]${string}` ? C : E
const plain = (rows: readonly object[]) => rows.map(r => ({ ...r })) // node:sqlite rows have a null prototype

describe("SQLT-83: querySync / streamSync on the built-in SQLite drivers", () => {
	for (const [name, db] of [
		["betterSqlite3Driver", betterDb],
		["nodeSqliteDriver", nodeDb],
	] as const) {
		test(`SQLT-83 (${name}): \`db.querySync("select id from users")\` is \`{ id: number }[]\` (not a promise) with the rows \`query\` gives`, async () => {
			const rows = db.querySync("select id from users order by id")
			expectType<typeof rows>(toBe<Array<{ id: number }>>())
			assert.ok(Array.isArray(rows))
			assert.ok(!((rows as unknown) instanceof Promise))
			assert.deepEqual(plain(rows), plain(await db.query("select id from users order by id")))
			assert.deepEqual(plain(rows), [{ id: 1 }, { id: 2 }])
		})

		test(`SQLT-83 (${name}): \`[...db.streamSync("select id from users")]\` gives the same rows`, () => {
			const iterable = db.streamSync("select id from users order by id")
			expectType<typeof iterable>(toBe<Iterable<{ id: number }>>())
			const rows = [...iterable]
			expectType<typeof rows>(toBe<Array<{ id: number }>>())
			assert.deepEqual(plain(rows), plain(db.querySync("select id from users order by id")))
		})

		test(`SQLT-83 (${name}): binds parameters like \`query\` (RUN-7…RUN-10) and runs a statement without rows`, () => {
			assert.deepEqual(db.querySync("update users set name = :n where id = :id", { n: "cy", id: 2 }), [])
			const named = db.querySync("select name from users where id = :id", { id: 2 })
			expectType<typeof named>(toBe<Array<{ name: string }>>())
			assert.deepEqual(plain(named), [{ name: "cy" }])
			const positional = [...db.streamSync("select id from users where name = ?", ["ann"])]
			expectType<typeof positional>(toBe<Array<{ id: number }>>())
			assert.deepEqual(plain(positional), [{ id: 1 }])
			db.querySync("update users set name = ? where id = ?", ["bob", 2])
		})

		test(`SQLT-83 (${name}): \`db.querySync("select nope from users")\` -> \`dbtyper:2300\``, () => {
			expectType<[Code<BetterNope>, Code<NodeNope>]>(toBe<[2300, 2300]>())
			// @ts-expect-error dbtyper:2300 unknown column
			assert.throws(() => db.querySync("select nope from users"))
			// RUN-12: streamSync takes only row-returning statements, at compile time and at run time
			// @ts-expect-error dbtyper:3501
			assert.throws(() => db.streamSync("delete from users where id = 99"), /requires a row-returning statement/)
		})
	}

	test("SQLT-83 with SQLT-4: big-integer mode types `querySync` rows as bigint", () => {
		const rows = bigDb.querySync("select id from users where id = 1")
		expectType<typeof rows>(toBe<Array<{ id: bigint }>>())
		assert.deepEqual(plain(rows), [{ id: 1n }])
	})
})

describe("SQLT-83: a database whose driver is not synchronous has no such methods", () => {
	test("SQLT-83: on a PostgreSQL database `db.querySync` is a TypeScript error (no such property)", () => {
		// @ts-expect-error no querySync on a PostgreSQL database
		void pgDb.querySync
		// @ts-expect-error no streamSync on a PostgreSQL database
		void pgDb.streamSync
		expectType<"querySync" extends keyof typeof pgDb ? true : false>(toBe<false>())
		expectType<"streamSync" extends keyof typeof pgDb ? true : false>(toBe<false>())
		assert.equal("querySync" in pgDb, false)
		type _Pg = PostgresDriver
		expectType<Matches<_Pg, { synchronous: true }>>(toBe<false>())
		expectType<SqliteDriver["synchronous"]>(toBe<true>())
		// an untyped (`never`) driver config neither gets the sync methods nor turns the database into `never`
		type Untyped = DataBase<{ defaultSchema: "public"; schemas: {} }, never>
		expectType<"querySync" extends keyof Untyped ? true : false>(toBe<false>())
		expectType<"query" extends keyof Untyped ? true : false>(toBe<true>())
	})

	test("SQLT-83: a `createDriver` driver without sync methods has none; one that declares `synchronous` gets them", () => {
		type Config = Omit<SqliteDriver, "synchronous">
		const asyncOnly = createDriver<Config>({ query: async () => [] })
		const asyncDb = sqlMigrations({ driver: asyncOnly }).apply(schema).database()
		expectType<"querySync" extends keyof typeof asyncDb ? true : false>(toBe<false>())
		assert.equal("querySync" in asyncDb, false)

		// @ts-expect-error a `synchronous: true` config needs `querySync`
		createDriver<SqliteDriver>({ query: async () => [] })
		const calls: string[] = []
		const syncDriver = createDriver<SqliteDriver>({
			defaultSchema: "main",
			query: async () => [],
			querySync: sql => (calls.push(sql), [{ id: 7 }]),
		})
		const syncDb = sqlMigrations({ driver: syncDriver }).apply(schema).database()
		const rows = syncDb.querySync("select id from users")
		expectType<typeof rows>(toBe<Array<{ id: number }>>())
		assert.deepEqual(rows, [{ id: 7 }])
		// no streamSync on the driver: the rows of querySync are iterated
		assert.deepEqual([...syncDb.streamSync("select id from users")], [{ id: 7 }])
		assert.deepEqual(calls, ["select id from users", "select id from users"])
	})
})
