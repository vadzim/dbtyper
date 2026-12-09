// RUN-4: migration(sql) returns its argument unchanged; a .ts or a plain .js migration module works.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import type { MockDriverConfig } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const mockDriver = createDriver<MockDriverConfig>({ query: async () => [] })

describe("RUN-4 migration()", () => {
	it("RUN-4: called from a .js module it returns the same string", async () => {
		const mod = (await import("./migration-modules/002.do.users.js")) as { generateSql: () => string }
		assert.equal(mod.generateSql(), `create table auth.users (id text not null, age integer);`)
	})
	it("RUN-4: the SQL from a .js module is applied as is", async () => {
		const mod = (await import("./migration-modules/002.do.users.js")) as { generateSql: () => string }
		const db = sqlMigrations({ driver: mockDriver })
			.apply(`create schema auth;`)
			// @ts-expect-error RUN-51: SQL typed as `string` is a compile error; at run time it is applied as is
			.apply(mod.generateSql(), "002")
			.database()
		assert.deepEqual(db.migrations[1], { source: mod.generateSql(), path: "002" })
	})
	it("RUN-4: called from a .ts module it returns the same string", async () => {
		const mod = await import("./migration-modules/002.do.users.ts")
		assert.equal(mod.generateSql(), `create table auth.users (id text not null, age integer);`)
	})
	it("RUN-4: the SQL from a .ts module types auth.users", async () => {
		const mod = await import("./migration-modules/002.do.users.ts")
		const db = sqlMigrations({ driver: mockDriver })
			.apply(`create schema auth;`)
			.apply(mod.generateSql(), "002")
			.database()
		const _rows = await db.query(`select id, age from auth.users;`)
		expectType<typeof _rows>(toBe<{ id: string; age: number | null }[]>())
		assert.deepEqual(db.migrations[1], { source: mod.generateSql(), path: "002" })
	})
})
