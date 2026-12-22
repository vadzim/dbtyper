// PGT-65 (last Check): against a real PostgreSQL 14 and `postgres` 3.4.x, after `create table v (n int not null)` in
// the test's own schema `s`, the row of `select table_name, ordinal_position from information_schema.columns where
// table_schema = 's' and table_name = 'v'` is `{ table_name: "v", ordinal_position: 1 }` at runtime (a JS string and
// a JS number). The schema scope keeps it apart from the other real-server suites' `v` (pgt-35's `public.v`, #402).
// Opt-in: skipped unless DBTYPER_PG_URL is set, e.g. DBTYPER_PG_URL=postgres://postgres:pg@127.0.0.1:55432/postgres
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })

describe("PGT-65 information_schema.columns against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists s cascade`)
		await sql.unsafe(`create schema s`)
		await sql.unsafe(`set search_path to s, public`)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists s cascade`)
		await sql.end({ timeout: 5 })
	})

	it("PGT-65: the row is { table_name: 'v', ordinal_position: 1 }", async () => {
		await sql.unsafe(`create table v (n int not null)`)
		const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
			.apply(`create table v (n int not null)`)
			.database()
		const rows = await db.query(
			`select table_name, ordinal_position from information_schema.columns where table_schema = 's' and table_name = 'v'`,
		)
		expectType<typeof rows>(toBe<{ table_name: string; ordinal_position: number }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ table_name: "v", ordinal_position: 1 }],
		)
	})
})
