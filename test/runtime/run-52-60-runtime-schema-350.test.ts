// #350: RUN-52…RUN-60 runtime Checks (verification/runtime.md): "$schema" placeholder and db.withSchema(name),
// with a spy driver; RUN-54 and RUN-60 also against a real PostgreSQL (TEST-6, skipped without DBTYPER_PG_URL).
import assert from "node:assert/strict"
import { after, describe, it } from "node:test"
import postgres from "postgres"

import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver, type PostgresDriver } from "../../src/postgres/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

const ddl = `create schema if not exists "$schema"; create table "$schema".checkpoints (id integer not null, note text);`
const S = `select id from "$schema".checkpoints` as const

function spy() {
	const calls: Array<{ sql: string; params: unknown }> = []
	const driver = createDriver<PostgresDriver>({
		query: async (sql, params) => {
			calls.push({ sql, params })
			return []
		},
	})
	return { calls, db: sqlMigrations({ driver }).apply(ddl).database() }
}

const rejects6100 = (err: unknown) => err instanceof Error && err.message.startsWith("[dbtyper:6100]")
const sqlOf = (calls: { sql: string }[]) => calls.map(c => c.sql)

describe("RUN-53 withSchema returns a new database", () => {
	it("RUN-53: the last withSchema call wins", async () => {
		const { calls, db } = spy()
		await db.withSchema("a").withSchema("b").query(S)
		assert.deepEqual(sqlOf(calls), [`select id from "b".checkpoints`])
	})
	it("RUN-53: db itself is unchanged, query still rejects with 6101", async () => {
		const { calls, db } = spy()
		db.withSchema("a")
		await assert.rejects(db.query(S), err => err instanceof Error && err.message.startsWith("[dbtyper:6101]"))
		assert.deepEqual(calls, [])
	})
	it("RUN-53: any string, same type", async () => {
		const { db } = spy()
		const tenant: string = "x"
		const _rows = await db.withSchema(tenant).query(S)
		expectType<typeof _rows>(toBe<{ id: number }[]>())
	})
})

describe("RUN-54 the placeholder is replaced before the driver", () => {
	it("RUN-54: a tenant name, params unchanged", async () => {
		const { calls, db } = spy()
		await db.withSchema("tenant_a").query(`select id from "$schema".checkpoints where id = :id`, { id: 1 })
		assert.deepEqual(calls, [{ sql: `select id from "tenant_a".checkpoints where id = :id`, params: { id: 1 } }])
	})
	it("RUN-54: a quote in the name is doubled", async () => {
		const { calls, db } = spy()
		await db.withSchema('a"b').query(S)
		assert.deepEqual(sqlOf(calls), [`select id from "a""b".checkpoints`])
	})
	it("RUN-54: the name is used exactly as given", async () => {
		const { calls, db } = spy()
		await db.withSchema("Tenant").query(S)
		assert.deepEqual(sqlOf(calls), [`select id from "Tenant".checkpoints`])
	})
	it("RUN-54: strings and comments are left alone", async () => {
		const { calls, db } = spy()
		await db.withSchema("t").query(`select '"$schema"' as s, id from "$schema".checkpoints -- "$schema"`)
		assert.deepEqual(sqlOf(calls), [`select '"$schema"' as s, id from "t".checkpoints -- "$schema"`])
	})
	it('RUN-54 (#355): "$schema" after an identifier that contains $ is still replaced', async () => {
		const { calls, db } = spy()
		await db.withSchema("t").queryUntyped(`select a$b$ as x, id from "$schema".checkpoints where note = 'q'`)
		assert.deepEqual(sqlOf(calls), [`select a$b$ as x, id from "t".checkpoints where note = 'q'`])
	})
	it("RUN-54: stream, queryUntyped and streamUntyped replace it too", async () => {
		const { calls, db } = spy()
		const t = db.withSchema("t")
		await Array.fromAsync(await t.stream(S))
		await t.queryUntyped(S)
		await Array.fromAsync(await t.streamUntyped(S))
		assert.deepEqual(sqlOf(calls), Array(3).fill(`select id from "t".checkpoints`))
	})
})

describe("RUN-55 withSchema(name).migrations", () => {
	it("RUN-55: sources are replaced, path kept", () => {
		const { db } = spy()
		assert.deepEqual(db.withSchema("t1").migrations, [
			{
				source: `create schema if not exists "t1"; create table "t1".checkpoints (id integer not null, note text);`,
				path: "",
			},
		])
	})
	it("RUN-55: db.migrations keeps the placeholder", () => {
		const { db } = spy()
		db.withSchema("t1")
		assert.ok(db.migrations[0]?.source.includes(`"$schema"`))
	})
})

describe("RUN-56 invalid schema names", () => {
	it("RUN-56: empty name throws 6100", () => {
		const { db } = spy()
		assert.throws(() => db.withSchema(""), rejects6100)
		assert.throws(() => db.withSchema(""), /^Error: \[dbtyper:6100\] Invalid schema name for withSchema:/)
	})
	it("RUN-56: 64 bytes throws, 63 does not", () => {
		const { db } = spy()
		assert.throws(() => db.withSchema("x".repeat(64)), rejects6100)
		assert.doesNotThrow(() => db.withSchema("x".repeat(63)))
	})
	it("RUN-56: 64 bytes in UTF-8 throws", () => {
		const { db } = spy()
		assert.throws(() => db.withSchema("é".repeat(32)), rejects6100)
	})
	it("RUN-56: U+0000 throws", () => {
		const { db } = spy()
		assert.throws(() => db.withSchema("a\u0000b"), rejects6100)
	})
})

describe("RUN-57 the placeholder without withSchema", () => {
	const rejects6101 = (err: unknown) =>
		err instanceof Error &&
		err.message.startsWith(
			`[dbtyper:6101] The SQL uses the schema placeholder "$schema"; call withSchema(name) first`,
		)
	it("RUN-57: query rejects, driver not called", async () => {
		const { calls, db } = spy()
		await assert.rejects(db.query(S), rejects6101)
		assert.deepEqual(calls, [])
	})
	it("RUN-57: queryUntyped rejects, driver not called", async () => {
		const { calls, db } = spy()
		await assert.rejects(db.queryUntyped(S), rejects6101)
		assert.deepEqual(calls, [])
	})
	it("RUN-57: stream and streamUntyped reject, driver not called", async () => {
		const { calls, db } = spy()
		await assert.rejects(async () => Array.fromAsync(await db.stream(S)), rejects6101)
		await assert.rejects(async () => Array.fromAsync(await db.streamUntyped(S)), rejects6101)
		assert.deepEqual(calls, [])
	})
	it("RUN-57: a '\"$schema\"' string literal is not a token", async () => {
		const { calls, db } = spy()
		await db.query(`select '"$schema"' as s`)
		assert.deepEqual(sqlOf(calls), [`select '"$schema"' as s`])
	})
	it("RUN-57: db.migrations keeps every source unchanged", () => {
		const { db } = spy()
		assert.deepEqual(db.migrations, [{ source: ddl, path: "" }])
	})
})

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })

describe("RUN-54, RUN-60 against a real PostgreSQL", { skip: url === undefined }, () => {
	after(async () => {
		await sql.unsafe(`drop schema if exists tenant_a cascade; drop schema if exists tenant_b cascade`)
		await sql.end({ timeout: 5 })
	})
	const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply(ddl)
		.database()

	it("RUN-54: two schemas, rows only in the one written through", async () => {
		await sql.unsafe(`drop schema if exists tenant_a cascade; drop schema if exists tenant_b cascade`)
		for (const name of ["tenant_a", "tenant_b"]) {
			for (const m of db.withSchema(name).migrations) await sql.unsafe(m.source)
		}
		await db.withSchema("tenant_a").queryUntyped(`insert into "$schema".checkpoints (id) values (1)`)
		assert.deepEqual(
			(await db.withSchema("tenant_a").query(S)).map(r => ({ ...r })),
			[{ id: 1 }],
		)
		assert.deepEqual(await db.withSchema("tenant_b").query(S), [])
	})

	it("RUN-60: the PostgreSQL error refers to the SQL as sent, unchanged", async () => {
		await assert.rejects(
			db.withSchema("missing").query(S),
			err => err instanceof Error && err.message.includes(`relation "missing.checkpoints" does not exist`),
		)
	})
})
