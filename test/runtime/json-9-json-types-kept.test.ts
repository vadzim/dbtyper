// JSON-9, RUN-1 (product/json.md, spec 884ea0c; #275): the `jsonTypes` map is types only. At runtime the chain and the
// database keep the object as passed and never read it: a map whose property reads throw breaks nothing.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { createDriver, jsonType, parseJsonText, sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import type { PostgresDriver } from "../../src/postgres/index.ts"

const mockDriver = createDriver<PostgresDriver>({ query: async () => [] })

describe("JSON-9: jsonTypes is kept and never read", () => {
	it("Check JSON-9: the chain and the database keep the object as passed", async () => {
		const jsonTypes = { "users.settings": jsonType<{ a: number }>() }
		const chain = sqlMigrations({ driver: mockDriver, jsonTypes }).apply(`create table users (settings jsonb)`)
		assert.equal(chain.jsonTypes, jsonTypes)
		const db = chain.database()
		assert.equal(db.jsonTypes, jsonTypes)
		assert.deepEqual(jsonType<{ a: number }>(), {})
		assert.equal(sqlMigrations({ driver: mockDriver }).database().jsonTypes, undefined)
	})

	it("Check JSON-9: a jsonTypes object whose property reads throw does not make the chain or a query throw", async () => {
		const trap = new Proxy(
			{},
			{
				get() {
					throw new Error("read")
				},
				has() {
					throw new Error("read")
				},
				ownKeys() {
					throw new Error("read")
				},
				getOwnPropertyDescriptor() {
					throw new Error("read")
				},
			},
		)
		const chain = sqlMigrations({ driver: mockDriver, jsonTypes: trap }).apply(
			`create table users (settings jsonb)`,
		)
		const db = chain.database()
		assert.equal(db.jsonTypes, trap)
		assert.deepEqual(await db.query(`select settings from users`), [])
	})

	it("RUN-20: parseJsonText is JSON.parse, typed by the text's shape", () => {
		const text = '{"x":[1]}' as JsonText<{ x: number[] }>
		const value: { x: number[] } = parseJsonText(text)
		assert.deepEqual(value, { x: [1] })
	})
})
