// #221: the runtime halves of Check PARAM-20, PARAM-21, PARAM-22, PARAM-25, SEL-41, SEL-38 (dbtyper-spec 7f8c4be,
// design/dynamic-queries): the SQL is sent unchanged and the idiom picks the rows. The types are checked in
// test/dialects/*-dynamic-queries-221.test-d.ts. SQLite runs in process with both drivers; PostgreSQL (real, TEST-6)
// runs when DBTYPER_PG_URL is set, e.g. DBTYPER_PG_URL=postgres://postgres:pg@127.0.0.1:55432/postgres
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { after, describe, it } from "node:test"
import BetterSqlite3Database from "better-sqlite3"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

const schema = `create table people (id text not null, age integer not null);
create table posts (id integer not null, title text not null, author text);
create table users (id integer not null, name text not null);`
const data = `insert into people values ('a', 20), ('b', 30), ('c', 40);
insert into posts values (1, 'a', null), (2, 'b', 'x'), (3, 'c', null);
insert into users values (1, 'a'), (2, 'c'), (3, 'b');`

/** The typed chain seen through its run-time call only (the types are the test-d files' business). */
type Run = { query(sql: string, params?: unknown): Promise<Array<Record<string, unknown>>> }
const ids = (rows: Array<Record<string, unknown>>) => rows.map(r => r.id)
const plain = (rows: Array<Record<string, unknown>>) => rows.map(r => ({ ...r }))
const filter = `select id from people where (:min is null or age >= :min) and (:id is null or id = :id) order by id`

/**
 * The checks both dialects share; `positional` is the dialect's `LIMIT ? OFFSET ?` spelling, `filter` the PARAM-20
 * query: PostgreSQL cannot type a bare `$1 IS NULL` that comes before the typed position ("could not determine data type
 * of parameter $1"), so its run uses the cast form PARAM-20 also types (SPEC-Q PARAM-20, #221).
 */
function shared(db: () => Run, positional: string, filter: string) {
	it("PARAM-20: `(:min is null or age >= :min)` with null returns every row, with 30 only age >= 30", async () => {
		const q = filter
		assert.deepEqual(ids(await db().query(q, { min: null, id: null })), ["a", "b", "c"])
		assert.deepEqual(ids(await db().query(q, { min: 30, id: null })), ["b", "c"])
	})
	it("PARAM-25: `title = coalesce(:t, title)` with null returns every row, with 'a' the rows titled a", async () => {
		const q = `select id from posts where title = coalesce(:t, title) order by id`
		assert.deepEqual(ids(await db().query(q, { t: null })), [1, 2, 3])
		assert.deepEqual(ids(await db().query(q, { t: "a" })), [1])
	})
	it("SEL-41: a CASE sort key picks the column, a CASE direction picks the order", async () => {
		const q = `select id, name from users order by case :sort when 'name' then name end, case :sort when 'id' then id end desc`
		assert.deepEqual(ids(await db().query(q, { sort: "name" })), [1, 3, 2])
		assert.deepEqual(ids(await db().query(q, { sort: "id" })), [3, 2, 1])
		const d = `select id from users order by case when :dir = 'asc' then name end asc, case when :dir = 'desc' then name end desc`
		assert.deepEqual(ids(await db().query(d, { dir: "asc" })), [1, 3, 2])
		assert.deepEqual(ids(await db().query(d, { dir: "desc" })), [2, 3, 1])
	})
	it("SEL-38: `limit :n offset :m` with 2 and 1 over ids 1…5 returns ids 2, 3", async () => {
		const q = `select id from people5 order by id limit :n offset :m`
		assert.deepEqual(ids(await db().query(q, { n: 2, m: 1 })), [2, 3])
		assert.deepEqual(ids(await db().query(positional, [2, 1])), [2, 3])
	})
}

const people5 = `create table people5 (id integer not null); insert into people5 values (1), (2), (3), (4), (5);`

for (const [name, open] of [
	[
		"betterSqlite3Driver",
		() => {
			const h = new BetterSqlite3Database(":memory:")
			h.exec(`${schema} ${data} ${people5}`)
			return betterSqlite3Driver(h)
		},
	],
	[
		"nodeSqliteDriver",
		() => {
			const h = new DatabaseSync(":memory:")
			h.exec(`${schema} ${data} ${people5}`)
			return nodeSqliteDriver(h)
		},
	],
] as const) {
	describe(`#221 SQLite, ${name}`, () => {
		const db = () => sqlMigrations({ driver: open() }).apply(schema).apply(people5).database() as unknown as Run
		shared(db, `select id from people5 order by id limit ? offset ?`, filter)
		it("PARAM-22: `id in (select value from json_each(:ids))` returns the listed rows", async () => {
			const q = `select title from posts where id in (select value from json_each(:ids)) order by id`
			assert.deepEqual(plain(await db().query(q, { ids: "[1,3]" })), [{ title: "a" }, { title: "c" }])
			assert.deepEqual(await db().query(q, { ids: "[]" }), [])
			const t = `select title from posts where title in (select value from json_each(:t))`
			assert.deepEqual(plain(await db().query(t, { t: '["a"]' })), [{ title: "a" }])
			const opt = `select title from posts where (:ids is null or id in (select value from json_each(:ids))) order by id`
			assert.deepEqual((await db().query(opt, { ids: null })).length, 3)
		})
	})
}

const url = testEnv.DBTYPER_PG_URL
describe("#221 PostgreSQL (real)", { skip: url === undefined }, () => {
	const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", {
		max: 1,
		onnotice: () => {},
		...pgInferOptions,
	})
	const prefix = `drop schema if exists dq221 cascade; create schema dq221; set search_path to dq221;`
	let ready: Promise<unknown> | undefined
	const db = () => {
		ready ??= sql.unsafe(`${prefix} ${schema} ${data} ${people5}`)
		const chain = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
			.apply(schema)
			.apply(people5)
			.database() as unknown as Run
		return { query: async (q: string, p?: unknown) => (await ready, chain.query(q, p)) }
	}
	after(async () => {
		await sql.unsafe(`drop schema if exists dq221 cascade`).catch(() => {})
		await sql.end({ timeout: 5 })
	})
	shared(
		db,
		`select id from people5 order by id limit $1 offset $2`,
		`select id from people where (:min::int is null or age >= :min) and (:id::text is null or id = :id) order by id`,
	)
	it("PARAM-21: `id = any(:ids)` returns the listed rows, [] none; `:ids is null or …` with null every row", async () => {
		const q = `select id from posts where id = any(:ids) order by id`
		assert.deepEqual(ids(await db().query(q, { ids: [1, 3] })), [1, 3])
		assert.deepEqual(await db().query(q, { ids: [] }), [])
		// the cast form, as for PARAM-20: a bare `$1 IS NULL` first is "could not determine data type of parameter $1"
		const opt = `select id from posts where (:ids::int[] is null or id = any(:ids)) order by id`
		assert.deepEqual(ids(await db().query(opt, { ids: null })), [1, 2, 3])
	})
})
