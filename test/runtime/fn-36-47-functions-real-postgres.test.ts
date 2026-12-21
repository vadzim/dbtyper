// FN-36, FN-47 (verification/functions.md, spec branch design/user-functions ab9a0c3) against a real PostgreSQL: a
// function created by a migration is typed from its CREATE FUNCTION, and one declared in the map is typed from the
// map; both return the rows the function computes.
// Opt-in: skipped unless DBTYPER_PG_URL is set (scripts/test-real-postgres.ts gives it a database of its own).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })
const driver = postgresSqlDriver({ sql })

const m1 = `create table fn_users (id integer not null, name text not null, email text);
create function fn_slug(t text) returns text language sql strict immutable as $$ select lower(replace(t, ' ', '-')) $$;`
const m2 = `create function fn_double(n integer) returns integer language sql as $$ select n * 2 $$;`

describe("FN-36, FN-47 against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(
			`drop table if exists fn_users; drop function if exists fn_slug(text); drop function if exists fn_double(integer);`,
		)
		await sql.unsafe(m1)
		await sql.unsafe(m2)
		await sql.unsafe(`insert into fn_users (id, name) values (1, 'Ann Lee')`)
	})
	after(async () => {
		await sql.unsafe(
			`drop table if exists fn_users; drop function if exists fn_slug(text); drop function if exists fn_double(integer);`,
		)
		await sql.end({ timeout: 5 })
	})

	it("FN-47: a function created by a migration", async () => {
		const db = sqlMigrations({ driver }).apply(m1).apply(m2).database()
		const rows = await db.query(`select fn_slug(name) as s, fn_double(id) as d from fn_users`)
		expectType<typeof rows>(toBe<{ s: string; d: number | null }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ s: "ann-lee", d: 2 }],
		)
	})

	it("FN-36: a function declared in the map", async () => {
		const db = sqlMigrations({
			driver,
			functions: { fn_double: { args: ["integer"], returns: "integer", nullable: false } },
		})
			.apply(`create table fn_users (id integer not null, name text not null, email text);`)
			.database()
		const rows = await db.query(`select fn_double(id) as d from fn_users`)
		expectType<typeof rows>(toBe<{ d: number }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ d: 2 }],
		)
	})
})
