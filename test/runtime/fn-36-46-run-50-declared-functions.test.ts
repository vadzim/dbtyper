// FN-36, FN-46, RUN-50 (verification/functions.md, runtime.md; spec branch design/user-functions ab9a0c3): a declared
// function at run time on both SQLite drivers, and the `functions` map is never read.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { functions } from "./functions/functions-module.ts"
import type BetterSqlite3Database from "better-sqlite3"

const require = createRequire(import.meta.url)
const BetterSqlite3 = require("better-sqlite3") as new (path: string) => BetterSqlite3Database.Database

const users = `create table users (id integer not null, name text not null, email text)`
const slug = (s: string) => s.toLowerCase().replaceAll(" ", "-")

describe("FN-36: a declared function runs on the user's database", () => {
	test("better-sqlite3 db.function", async () => {
		const client = new BetterSqlite3(":memory:")
		client.exec(users)
		client.exec(`insert into users (id, name) values (1, 'Ann Lee')`)
		client.function("slugify", (s: unknown) => slug(String(s)))
		const db = sqlMigrations({
			driver: betterSqlite3Driver(client),
			functions: { slugify: { args: ["text"], returns: "text" } },
		})
			.apply(users)
			.database()
		const _rows = await db.query(`select slugify(name) as s from users`)
		expectType<typeof _rows>(toBe<{ s: string }[]>())
		assert.deepEqual(_rows, [{ s: "ann-lee" }])
	})
})

describe("FN-46: REGEXP runs the declared regexp(pattern, text)", () => {
	const engines = [
		[
			"better-sqlite3",
			() => {
				const c = new BetterSqlite3(":memory:")
				c.function("regexp", (p: unknown, s: unknown) => (new RegExp(String(p)).test(String(s)) ? 1 : 0))
				return { exec: (sql: string) => c.exec(sql), driver: betterSqlite3Driver(c) }
			},
		],
		[
			"node:sqlite",
			() => {
				const c = new DatabaseSync(":memory:")
				c.function("regexp", (p: unknown, s: unknown) => (new RegExp(String(p)).test(String(s)) ? 1 : 0))
				return { exec: (sql: string) => c.exec(sql), driver: nodeSqliteDriver(c) }
			},
		],
	] as const
	for (const [name, make] of engines) {
		test(name, async () => {
			const { exec, driver } = make()
			exec(users)
			exec(`insert into users (id, name) values (1, 'ann'), (2, 'bob')`)
			const db = sqlMigrations({ driver, functions: { regexp: { args: ["text", "text"], returns: "integer" } } })
				.apply(users)
				.database()
			const _rows = await db.query(
				`select name regexp '^a' as m, name not regexp '^a' as n from users order by id`,
			)
			expectType<typeof _rows>(toBe<{ m: number; n: number }[]>())
			assert.deepEqual(
				_rows.map(r => ({ ...r })),
				[
					{ m: 1, n: 0 },
					{ m: 0, n: 1 },
				],
			)
		})
	}
})

describe("RUN-50: the functions map is types only", () => {
	const driver = createDriver<PostgresDriver>({ query: async () => [] })
	test("a database annotated by its type keeps its functions", async () => {
		const db = sqlMigrations({ driver, functions: { slugify: { args: ["text"], returns: "text" } } })
			.apply("create table users (id integer not null, name text not null)")
			.database()
		const f = (d: typeof db) => d.query("select slugify(name) as s from users")
		expectType<Awaited<ReturnType<typeof f>>>(toBe<{ s: string }[]>())
		await f(db)
	})
	test("the map is never read", async () => {
		const reads: PropertyKey[] = []
		const spy = new Proxy({ slugify: { args: ["text"], returns: "text" } } as const, {
			get(target, key, receiver) {
				reads.push(key)
				return Reflect.get(target, key, receiver)
			},
			ownKeys(target) {
				reads.push("ownKeys")
				return Reflect.ownKeys(target)
			},
		})
		const db = sqlMigrations({ driver, functions: spy })
			.apply("create table users (id integer not null, name text not null)")
			.database()
		await db.query("select slugify(name) as s from users")
		assert.deepEqual(reads, [])
	})
	test("a map from its own module", async () => {
		const db = sqlMigrations({ driver, functions })
			.apply("create table users (id integer not null, name text not null)")
			.database()
		const _rows = await db.query("select slugify(name) as s from users")
		expectType<typeof _rows>(toBe<{ s: string }[]>())
	})
})
