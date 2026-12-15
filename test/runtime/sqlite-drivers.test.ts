// SQLT-1…SQLT-5, SQLT-54, DSEL-2: both SQLite drivers run against a real in-process SQLite; no Docker.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { join } from "node:path"
import { describe, test } from "node:test"

import { sqlMigrations, type SqlDriver } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { usesNumberedParams } from "../../src/sqlite/sqlite-sql-driver.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import BetterSqlite3Database from "better-sqlite3"
import * as z from "zod"

const BetterSqlite3 = BetterSqlite3Database as unknown as new (path: string) => {
	prepare(sql: string): unknown
	exec(sql: string): void
}

/** Rows a real driver returns are external values: read through a schema (#347). */
const Rows = z.array(z.record(z.string(), z.unknown()))
const NameRows = z.array(z.object({ name: z.string() }))
const IdRows = z.array(z.object({ id: z.union([z.number(), z.bigint()]) }))
const EmailRows = z.array(z.object({ email: z.string().nullable() }))

const schema = `create table users (id integer primary key, name text not null, email text, score real, avatar blob);
insert into users (id, name, email, score, avatar) values (1, 'ann', null, 1.5, x'0a1b'), (2, 'bob', 'b@x', 2, null)`

type Make = (bigint: boolean) => SqlDriver<never>

function better(bigint: boolean) {
	const db = new BetterSqlite3(":memory:")
	db.exec(schema)
	return betterSqlite3Driver(db, bigint ? { bigint: true } : undefined) as unknown as SqlDriver<never>
}
function nodeSqlite(bigint: boolean) {
	const db = new DatabaseSync(":memory:")
	db.exec(schema)
	return nodeSqliteDriver(db, bigint ? { bigint: true } : undefined) as unknown as SqlDriver<never>
}

const drivers: Array<[string, Make]> = [
	["betterSqlite3Driver", better],
	["nodeSqliteDriver", nodeSqlite],
]

for (const [name, make] of drivers) {
	describe(name, () => {
		test("SQLT-3, SQLT-54: storage classes come back as number, string, Uint8Array, null", async () => {
			const rows = (await make(false).query(
				"select id, name, score, avatar, email from users order by id",
			)) as Array<Record<string, unknown>>
			assert.equal(rows.length, 2)
			const [a, b] = rows as [Record<string, unknown>, Record<string, unknown>]
			assert.equal(typeof a.id, "number")
			assert.equal(typeof a.name, "string")
			assert.equal(typeof a.score, "number")
			assert.ok(a.avatar instanceof Uint8Array)
			assert.deepEqual([...(a.avatar as Uint8Array)], [0x0a, 0x1b])
			assert.equal(a.email, null)
			assert.equal(b.avatar, null)
			assert.equal(typeof b.score, "number") // REAL column holding 2 stays number
		})

		test("SQLT-4, SQLT-54: bigint mode types every INTEGER as bigint, REAL stays number", async () => {
			const [row] = Rows.parse(await make(true).query("select id, score, name from users where id = 1"))
			assert.equal(row?.id, 1n)
			assert.equal(typeof row?.score, "number")
			assert.equal(row?.name, "ann")
		})

		test("SQLT-4: bigint mode keeps values beyond 2^53", async () => {
			const [row] = Rows.parse(await make(true).query("select 9007199254740993 as big"))
			assert.equal(row?.big, 9007199254740993n)
		})

		test("SQLT-30, SQLT-32: positional ?, ?NNN and named :n/@n/$n parameters bind; bigint and Uint8Array bind", async () => {
			const d = make(false)
			assert.equal(NameRows.parse(await d.query("select name from users where id = ?", [2]))[0]?.name, "bob")
			assert.equal(
				Rows.parse(await d.query("select name from users where id = ?1 or score > ?2 order by id", [1, 1.8]))
					.length,
				2,
			)
			assert.equal(
				NameRows.parse(await d.query("select name from users where id = @id", { id: 1 }))[0]?.name,
				"ann",
			)
			assert.equal(
				NameRows.parse(await d.query("select name from users where id = :id", { id: 2n }))[0]?.name,
				"bob",
			)
			assert.equal(
				NameRows.parse(await d.query("select name from users where id = $id", { id: 1 }))[0]?.name,
				"ann",
			)
			assert.equal(
				IdRows.parse(await d.query("select id from users where avatar = ?", [new Uint8Array([0x0a, 0x1b])]))[0]
					?.id,
				1,
			)
			assert.equal(IdRows.parse(await d.query("select id from users where email is ?", [null]))[0]?.id, 1)
		})

		test("SQLT-5: query returns a promise of rows (also for non-row statements), stream an async iterable", async () => {
			const d = make(false)
			const p = d.query("select id from users order by id")
			assert.ok(p instanceof Promise)
			assert.deepEqual(await d.query("update users set email = :e where id = :id", { e: "z", id: 1 }), [])
			assert.equal(EmailRows.parse(await d.query("select email from users where id = 1"))[0]?.email, "z")
			const seen: unknown[] = []
			const it = await d.stream!("select id, name from users order by id")
			assert.equal(typeof it[Symbol.asyncIterator], "function")
			for await (const row of it) {
				seen.push(row)
			}
			assert.equal(seen.length, 2)
			assert.equal(NameRows.parse(seen)[1]?.name, "bob")
			const returning = await d.query("insert into users (name) values (?) returning id", ["cy"])
			assert.equal(IdRows.parse(returning)[0]?.id, 3)
		})
	})
}

test("DSEL-2: dbtyper/sqlite entry does not import the postgres package", async () => {
	const { readFile } = await import("node:fs/promises")
	for (const f of ["index.ts", "sqlite-sql-driver.ts", "sqlite-type-map.ts"]) {
		const src = await readFile(join(import.meta.dirname, "..", "..", "src", "sqlite", f), "utf8")
		assert.doesNotMatch(src, /from "postgres"|postgres\//)
	}
})

describe("usesNumberedParams (SQLT-30, #65)", () => {
	test("is decided from the SQL text: ?NNN outside strings, names and comments only", () => {
		assert.equal(usesNumberedParams("select ?1, ?2"), true)
		assert.equal(usesNumberedParams("select ? from t"), false)
		assert.equal(usesNumberedParams("select '?1', \"?2\" from t where a = ?"), false)
		assert.equal(usesNumberedParams("select 1 -- ?1\n, ?"), false)
		assert.equal(usesNumberedParams("select a /* ?1 */ from t where b = ?3"), true)
	})

	// The lexer's rules for text that hides a ?NNN (src/lexer/sql-lexer.ts): quote doubling, the three quoted-name
	// forms, X'..' blobs, line and block comments (also over several lines), and a quote inside another kind of text.
	test("follows the lexer: where a ?NNN is hidden and where it is not", () => {
		const hidden = [
			"select 'it''s ?1' from t",
			'select "a""?1" from t',
			"select `?1` from t",
			"select [?1] from t",
			"select X'3F31', '?1'",
			"select 1 /* line one\n ?1 \n line three */",
			"select 1 -- it's ?1",
			'select "it\'s" , ?',
			"select '\"', ?",
		]
		for (const sql of hidden) {
			assert.equal(usesNumberedParams(sql), false, sql)
		}
		const visible = [
			"select 'a' || ?1",
			"select 'it''s', ?2",
			'select "x" = ?10',
			"select 1 /* c */ + ?1",
			"select ?1 -- c",
		]
		for (const sql of visible) {
			assert.equal(usesNumberedParams(sql), true, sql)
		}
	})
})

describe("SQLT-1: version floor", () => {
	test("SQLT-1: package.json declares Node >= 22.13 and a better-sqlite3 >= 11 peer range", async () => {
		const { readFile } = await import("node:fs/promises")
		const pkg = z
			.object({
				engines: z.object({ node: z.string().optional() }).optional(),
				peerDependencies: z.record(z.string(), z.string()).optional(),
			})
			.parse(JSON.parse(await readFile(join(import.meta.dirname, "..", "..", "package.json"), "utf8")))
		assert.equal(pkg.engines?.node, ">=22.13")
		assert.equal(pkg.peerDependencies?.["better-sqlite3"], ">=11.0.0")
	})

	test("SQLT-1: node:sqlite (the Node floor) is available at the running Node version", () => {
		const [major = 0, minor = 0] = process.versions.node.split(".").map(Number)
		assert.ok(
			major > 22 || (major === 22 && minor >= 13),
			`Node ${process.versions.node} is below the SQLT-1 floor`,
		)
		assert.equal(typeof DatabaseSync, "function")
	})
})

describe("SQLT-2, SQLT-4: the driver switches the real driver to big-integer mode", () => {
	test("SQLT-2, SQLT-4: betterSqlite3Driver calls safeIntegers(true) with { bigint: true }, safeIntegers(false) otherwise", async () => {
		for (const bigint of [true, false]) {
			const calls: boolean[] = []
			const stmt = {
				reader: true,
				safeIntegers: (on?: boolean) => void calls.push(on as boolean),
				all: () => [],
				iterate: () => [],
				run: () => ({}),
			}
			const driver = betterSqlite3Driver({ prepare: () => stmt }, bigint ? { bigint: true } : undefined)
			await (driver as unknown as SqlDriver<never>).query("select 1")
			assert.deepEqual(calls, [bigint])
		}
	})

	test("SQLT-2, SQLT-4: nodeSqliteDriver calls setReadBigInts(true) with { bigint: true }, setReadBigInts(false) otherwise", async () => {
		for (const bigint of [true, false]) {
			const calls: boolean[] = []
			const stmt = {
				setReadBigInts: (on: boolean) => void calls.push(on),
				all: () => [],
				iterate: () => [],
				run: () => ({}),
			}
			const driver = nodeSqliteDriver({ prepare: () => stmt }, bigint ? { bigint: true } : undefined)
			await (driver as unknown as SqlDriver<never>).query("select 1")
			assert.deepEqual(calls, [bigint])
		}
	})
})

// SQLT-2, SQLT-5 (whole Checks): the real drivers on real in-memory databases, rows and compile-time types together.
const checkSchema = "create table users (id integer primary key, name text not null)"
const betterReal = new BetterSqlite3Database(":memory:")
const nodeReal = new DatabaseSync(":memory:")
betterReal.exec(checkSchema)
nodeReal.exec(checkSchema)
const betterDb = sqlMigrations({ driver: betterSqlite3Driver(betterReal) })
	.apply(checkSchema)
	.database()
const nodeDb = sqlMigrations({ driver: nodeSqliteDriver(nodeReal) })
	.apply(checkSchema)
	.database()

describe("SQLT-2, SQLT-5 (whole Checks): both real drivers", () => {
	test("SQLT-2: each driver compiles, `select id, name from users` has the same type, and a row inserted through the connection is read back", async () => {
		const _better = await betterDb.query("select id, name from users")
		const _node = await nodeDb.query("select id, name from users")
		expectType<typeof _better>(toBe<Array<{ id: number; name: string }>>())
		expectType<typeof _node>(toBe<Array<{ id: number; name: string }>>())
		betterReal.exec("insert into users (name) values ('a')")
		nodeReal.exec("insert into users (name) values ('a')")
		const betterRows = await betterDb.query("select name from users")
		const nodeRows = await nodeDb.query("select name from users")
		expectType<typeof betterRows>(toBe<Array<{ name: string }>>())
		expectType<typeof nodeRows>(toBe<Array<{ name: string }>>())
		assert.deepEqual(betterRows, [{ name: "a" }])
		assert.deepEqual(
			nodeRows.map(r => ({ ...r })),
			[{ name: "a" }],
		) // node:sqlite rows have a null prototype
	})

	test("SQLT-5: `await db.query` is a promise of `{ id: number }[]` and `await Array.fromAsync(await db.stream(...))` has the same rows", async () => {
		for (const db of [betterDb, nodeDb]) {
			const pending = db.query("select id from users")
			assert.ok(pending instanceof Promise)
			const rows = await pending
			expectType<typeof rows>(toBe<Array<{ id: number }>>())
			const streamed = await Array.fromAsync(await db.stream("select id from users"))
			expectType<typeof streamed>(toBe<Array<{ id: number }>>())
			assert.deepEqual(streamed, rows)
		}
	})
})
