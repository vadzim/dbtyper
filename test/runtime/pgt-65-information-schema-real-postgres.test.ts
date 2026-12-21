// PGT-65 (last Check): against a real PostgreSQL 14 and `postgres` 3.4.x, after `create table v (n int not null)`
// the row of `select table_name, ordinal_position from information_schema.columns where table_name = 'v'` is
// `{ table_name: "v", ordinal_position: 1 }` (a JS string and a JS number).
// Opt-in: skipped unless DBTYPER_PG_URL is set, e.g. DBTYPER_PG_URL=postgres://postgres:pg@127.0.0.1:55432/postgres
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {} })

describe("PGT-65 information_schema.columns against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists pgt65 cascade`)
		await sql.unsafe(`create schema pgt65`)
		await sql.unsafe(`set search_path to pgt65, public`)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists pgt65 cascade`)
		await sql.end({ timeout: 5 })
	})

	it("PGT-65: the row is { table_name: 'v', ordinal_position: 1 }", async () => {
		await sql.unsafe(`create table v (n int not null)`)
		const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
			.apply(`create table v (n int not null)`)
			.database()
		const rows = await db.query(
			`select table_name, ordinal_position from information_schema.columns where table_name = 'v'`,
		)
		expectType<typeof rows>(toBe<{ table_name: string; ordinal_position: number }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ table_name: "v", ordinal_position: 1 }],
		)
	})
})
