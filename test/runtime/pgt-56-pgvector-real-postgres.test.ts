// Check PGT-56 (runtime) of verification/postgres.md (spec 3eae3a3), written from the Check (METHOD §6.5, #380):
// against a real PostgreSQL with pgvector ≥ 0.7 and `postgres` 3.4.x with default parsers, after
// `insert into items (id, body, embedding, bits) values (1, 'a', '[1,2,3]', '101')`, `select embedding from items`
// returns `{ embedding: "[1,2,3]" }`. Opt-in: skipped unless DBTYPER_PG_URL is set. Un-skipped by #376 (rename to .test.ts; the name ends in .test-d.skip.ts so that lint ignores it while it cannot compile).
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

const migration1 = `create extension if not exists vector`
const migration2 = `create table items (id int primary key, body text not null, note text, embedding vector(3) not null, half halfvec(3), sparse sparsevec(5), bits bit(3) not null, tsv tsvector generated always as (to_tsvector('english', body)) stored)`

describe("PGT-56 pgvector values against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists pgt56 cascade`)
		await sql.unsafe(`create schema pgt56`)
		await sql.unsafe(`set search_path to pgt56, public`)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists pgt56 cascade`)
		await sql.end({ timeout: 5 })
	})

	it("PGT-56: select embedding returns { embedding: '[1,2,3]' }", async () => {
		await sql.unsafe(migration1)
		await sql.unsafe(migration2)
		const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
			.apply(migration1)
			.apply(migration2)
			.database()
		await db.query(`insert into items (id, body, embedding, bits) values (1, 'a', '[1,2,3]', '101')`)
		const rows = await db.query(`select embedding from items`)
		expectType<typeof rows>(toBe<{ embedding: string }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ embedding: "[1,2,3]" }],
		)
	})
})
