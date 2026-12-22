// Run-time halves of Check CORE-4, CORE-13 and CORE-32 on a real PostgreSQL (#406): the twins of the dialect-neutral
// Check lines, with the row shape the Check gives (the type side: test/integration/core/core-4-*, core-13-*, core-32 in test/dialects).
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
const schema = `create table users (id integer not null, name text not null, email text);
create table posts (id integer not null, title text);`
const drop = `drop table if exists posts; drop table if exists users;`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(schema)
	.database()
const plain = (rows: readonly object[]) => rows.map(r => ({ ...r }))

describe("CORE-4, CORE-13, CORE-32 run-time halves (PostgreSQL)", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(drop)
		await sql.unsafe(schema)
	})
	after(async () => {
		await sql.unsafe(drop)
		await sql.end({ timeout: 5 })
	})

	it("Check CORE-4: a scalar subquery is `number | null`, exists is a non-null boolean", async () => {
		await sql.unsafe(`truncate users; insert into users values (1, 'a', null)`)
		const some = await db.query(`select (select id from users) as s from users`)
		expectType<typeof some>(toBe<{ s: number | null }[]>())
		assert.deepEqual(plain(some), [{ s: 1 }])
		const none = await db.query(`select (select id from users where id > 5) as s from users`)
		assert.deepEqual(plain(none), [{ s: null }])
		const ex = await db.query(`select exists (select 1 from users) as x from users`)
		expectType<typeof ex>(toBe<{ x: boolean }[]>())
		assert.deepEqual(plain(ex), [{ x: true }])
		assert.deepEqual(plain(await db.query(`select exists (select 1 from users where id > 5) as x from users`)), [
			{ x: false },
		])
	})

	it("Check CORE-13: delete, update and insert without RETURNING give `[]`", async () => {
		await sql.unsafe(
			`truncate users, posts; insert into users values (1, 'a', null), (2, 'b', null); insert into posts values (1, 'z')`,
		)
		const ins = await db.query(`insert into users (id, name) values (3, 'c')`)
		expectType<typeof ins>(toBe<[]>())
		assert.deepEqual(ins, [])
		assert.deepEqual(
			await db.query(`insert into users (id, name) select id + 10, title from posts where title is not null`),
			[],
		)
		assert.deepEqual(await db.query(`update users set name = 'x'`), [])
		assert.deepEqual(await db.query(`delete from users where id = 1`), [])
		const left = await sql.unsafe(`select id from users order by id`)
		assert.deepEqual(plain(left), [{ id: 2 }, { id: 3 }, { id: 11 }])
	})

	it("Check CORE-32: `where email = :p` with `{ p: null }` returns `[]` at run time (queryUntyped)", async () => {
		await sql.unsafe(`truncate users; insert into users values (1, 'a', null), (2, 'b', 'e@x')`)
		assert.deepEqual(await db.queryUntyped(`select email from users where email = :p`, { p: null }), [])
		const typed = await db.query(`select email from users where email = :p`, { p: "e@x" })
		expectType<typeof typed>(toBe<{ email: string }[]>())
		assert.deepEqual(plain(typed), [{ email: "e@x" }])
		const items = await db.query(`select email from users where 'x' in (email, 'y')`)
		expectType<typeof items>(toBe<{ email: string | null }[]>())
		assert.deepEqual(items, [])
	})
})
