// #350: the UX-9, STMT-17 and ERR-6 Checks of the runtime schema change (verification/PRODUCT.md, statements.md,
// errors.md), and RUN-59 at run time: a SQLite driver has no schema placeholder.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import Database from "better-sqlite3"

import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver } from "../../src/sqlite/index.ts"

function spy() {
	const calls: Array<{ sql: string; params: unknown }> = []
	const driver = createDriver<PostgresDriver>({
		query: async (sql, params) => {
			calls.push({ sql, params })
			return []
		},
	})
	return { calls, base: sqlMigrations({ driver }) }
}

describe("UX-9, STMT-17: only the placeholder token changes", () => {
	it("UX-9: the driver receives the SQL byte for byte, the placeholder replaced, and the params", async () => {
		const { calls, base } = spy()
		const chain = base.apply(
			`create schema if not exists "$schema"; create table "$schema".users (id integer not null)`,
		)
		await chain.database().withSchema("t").query(`select  id FROM "$schema".users where id = :id`, { id: 1 })
		assert.deepEqual(calls, [{ sql: `select  id FROM "t".users where id = :id`, params: { id: 1 } }])
	})
	it("STMT-17: a comment keeps its placeholder, the code one changes", async () => {
		const { calls, base } = spy()
		const chain = base.apply(`create schema "$schema"; create table "$schema".users (id integer)`)
		await chain.database().withSchema("t").query(`-- "$schema"\nSELECT  id FROM "$schema".users;`)
		assert.deepEqual(
			calls.map(c => c.sql),
			[`-- "$schema"\nSELECT  id FROM "t".users;`],
		)
	})
	it("RUN-54: dollar bodies, block comments and other quoted names are left alone", async () => {
		const { calls, base } = spy()
		const chain = base.apply(`create schema "$schema"; create table "$schema".users (id integer)`)
		await chain
			.database()
			.withSchema("t")
			.queryUntyped(`select $$"$schema"$$, "x$schema", "$SCHEMA" /* "$schema" */ from "$schema".users`)
		assert.deepEqual(
			calls.map(c => c.sql),
			[`select $$"$schema"$$, "x$schema", "$SCHEMA" /* "$schema" */ from "t".users`],
		)
	})
})

describe("RUN-53, RUN-55: a second withSchema replaces the name everywhere", () => {
	it("RUN-55: withSchema(a).withSchema(b).migrations use b", () => {
		const db = spy().base.apply(`create schema "$schema"; create table "$schema".users (id integer)`).database()
		assert.deepEqual(
			db
				.withSchema("a")
				.withSchema("b")
				.migrations.map(m => m.source),
			[`create schema "b"; create table "b".users (id integer)`],
		)
	})
	it("RUN-53: a synchronous driver keeps querySync on a withSchema database, placeholder replaced", () => {
		const calls: string[] = []
		const driver = createDriver<PostgresDriver & { synchronous: true }>({
			query: async () => [],
			querySync: sql => {
				calls.push(sql)
				return []
			},
		})
		const db = sqlMigrations({ driver })
			.apply(`create schema "$schema"; create table "$schema".users (id integer)`)
			.database()
		db.withSchema("t").querySync(`select id from "$schema".users`)
		assert.throws(() => db.querySync(`select id from "$schema".users`), /^Error: \[dbtyper:6101\]/)
		assert.deepEqual(calls, [`select id from "t".users`])
	})
})

describe("ERR-6: the runtime codes lie in the 6100 range", () => {
	it('ERR-6: withSchema("") throws a message starting [dbtyper:6100]', () => {
		const chain = spy().base.apply(`create table users (id integer)`)
		assert.throws(() => chain.database().withSchema(""), /^Error: \[dbtyper:6100\] /)
	})
})

describe("RUN-59: a SQLite database has no schema placeholder at run time", () => {
	it('RUN-59: "$schema" is an ordinary identifier in SQLite', async () => {
		const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
			.apply(`create table "$schema" (id integer not null)`)
			.database()
		for (const m of db.migrations) await db.queryUntyped(m.source)
		await db.query(`insert into "$schema" (id) values (1)`)
		assert.deepEqual(
			(await db.query(`select id from "$schema"`)).map(r => ({ ...r })),
			[{ id: 1 }],
		)
	})
})
