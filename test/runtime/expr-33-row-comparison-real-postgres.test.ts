// Check EXPR-33 run-time half on a real PostgreSQL (#406), the twin of expr-33-row-comparison-sqlite.test.ts: row
// comparisons `(a, b) op (c, d)` run and give `boolean` (`boolean | null` with a nullable column). The type side:
// test/dialects/expr-33-row-values-281.test-d.ts.
// Opt-in: skipped unless DBTYPER_PG_URL is set (scripts/test-real-postgres.ts gives it a database of its own).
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
const schema = `create table users (id integer not null, name text not null, age integer);`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(schema)
	.database()
const plain = (rows: readonly object[]) => rows.map(r => ({ ...r }))

describe("EXPR-33 row comparisons (PostgreSQL)", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop table if exists users`)
		await sql.unsafe(schema)
		await sql.unsafe(`insert into users values (1, 'a', 2), (2, 'b', null), (3, 'c', 3)`)
	})
	after(async () => {
		await sql.unsafe(`drop table if exists users`)
		await sql.end({ timeout: 5 })
	})

	it("Check EXPR-33: `=` is boolean, `<` is boolean | null with a nullable column", async () => {
		const rows = await db.query(
			`select u.id, (u.id, u.name) = (1, 'a') as eq, (u.id, u.age) < (2, 6) as lt from users u order by u.id`,
		)
		expectType<typeof rows>(toBe<{ id: number; eq: boolean; lt: boolean | null }[]>())
		assert.deepEqual(plain(rows), [
			{ id: 1, eq: true, lt: true },
			{ id: 2, eq: false, lt: null },
			{ id: 3, eq: false, lt: false },
		])
	})

	it("Check EXPR-33: row IN, IN (subquery) and IS DISTINCT FROM are accepted and run", async () => {
		assert.deepEqual(
			plain(await db.query(`select id from users where (id, name) in ((1, 'a'), (3, 'c')) order by id`)),
			[{ id: 1 }, { id: 3 }],
		)
		assert.deepEqual(
			plain(await db.query(`select id from users where (id, name) in (select id, name from users where id = 2)`)),
			[{ id: 2 }],
		)
		assert.deepEqual(
			plain(await db.query(`select id from users where (id, name) is distinct from (1, 'a') order by id`)),
			[{ id: 2 }, { id: 3 }],
		)
		assert.deepEqual(plain(await db.query(`select id from users where (id, age) is null order by id`)), [])
	})
})
