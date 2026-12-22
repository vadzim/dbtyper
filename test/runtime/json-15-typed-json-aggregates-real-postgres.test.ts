// JSON-15 (product/json.md, spec 884ea0c; #274): the runtime parts of Check JSON-5…JSON-8 and PGT-31 against a real
// PostgreSQL through the `postgres` driver: each row deep-equals the expected value, whose type is pinned by
// `expectType` on the same query. Opt-in like PGT-35: skipped unless DBTYPER_PG_URL is set (the real-postgres CI job,
// scripts/test-real-postgres.ts). Session TimeZone is UTC, as the Checks say.
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = process.env.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })
const schemaName = "json274"

const ddl = `create type st as enum ('new', 'paid');
create table users (id integer primary key, name text not null, nick text, born date, created timestamptz not null default now(), balance numeric(12,2), settings jsonb, meta json not null default '{}');
create table orders (id integer primary key, user_id integer not null references users, status st not null, total numeric(10,2), placed timestamptz not null);
create table t (name text not null, js json not null, data jsonb);`

describe("JSON-15: typed JSON Checks JSON-5…JSON-8 against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.unsafe(`create schema ${schemaName}`)
		await sql.unsafe(`set search_path to ${schemaName}, public`)
		await sql.unsafe(`set timezone to 'UTC'`)
		await sql.unsafe(ddl)
		await sql.unsafe(
			`insert into users (id, name, nick, born, created, balance) values (1, 'a', null, '2000-01-02', '2026-01-01 10:00:00+00', 1.50), (2, 'b', 'bb', null, '2026-01-02 10:00:00+00', null)`,
		)
		await sql.unsafe(
			`insert into orders values (1, 1, 'paid', null, '2026-01-01 10:00:00+00'), (2, 1, 'new', 5.5, '2026-01-03 10:00:00+00')`,
		)
		await sql.unsafe(`insert into t values ('n', '[1,2]', '{"b":null,"c":2}')`)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.end({ timeout: 5 })
	})

	const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply(ddl)
		.database()

	it("Check JSON-5: json_agg is null over no rows, an array per group, [null] over a LEFT JOIN miss", async () => {
		const empty = await db.query(`select json_agg(o.id) as ids from orders o where false`)
		expectType<typeof empty>(toBe<{ ids: readonly number[] | null }[]>())
		assert.deepEqual(empty, [{ ids: null }])
		const grouped = await db.query(
			`select o.user_id, json_agg(o.id order by o.id desc) as ids from orders o group by o.user_id`,
		)
		expectType<typeof grouped>(toBe<{ user_id: number; ids: readonly number[] }[]>())
		assert.deepEqual(grouped, [{ user_id: 1, ids: [2, 1] }])
		const left = await db.query(
			`select u.id, json_agg(o.id order by o.id) as ids from users u left join orders o on o.user_id = u.id group by u.id order by u.id`,
		)
		expectType<typeof left>(toBe<{ id: number; ids: readonly (number | null)[] }[]>())
		assert.deepEqual(left, [
			{ id: 1, ids: [1, 2] },
			{ id: 2, ids: [null] },
		])
		const co = await db.query(`select coalesce(json_agg(id), '[]') as ids from orders where false`)
		expectType<typeof co>(toBe<{ ids: readonly number[] }[]>())
		assert.deepEqual(co, [{ ids: [] }])
		const coCast = await db.query(`select coalesce(jsonb_agg(id), '[]'::jsonb) as ids from orders where false`)
		expectType<typeof coCast>(toBe<{ ids: readonly number[] }[]>())
		assert.deepEqual(coCast, [{ ids: [] }])
		const obj = await db.query(`select jsonb_object_agg(name, born) as m from users`)
		expectType<typeof obj>(toBe<{ m: { [key: string]: string | null } | null }[]>())
		assert.deepEqual(obj, [{ m: { a: "2000-01-02", b: null } }])
		const distinct = await db.query(
			`select jsonb_agg(distinct o.status order by o.status desc nulls last) as s from orders o`,
		)
		expectType<typeof distinct>(toBe<{ s: readonly ("new" | "paid")[] | null }[]>())
		assert.deepEqual(distinct, [{ s: ["paid", "new"] }])
		const filtered = await db.query(`select json_agg(o.id) filter (where o.total > 1) as f from orders o`)
		expectType<typeof filtered>(toBe<{ f: readonly number[] | null }[]>())
		assert.deepEqual(filtered, [{ f: [2] }])
		const win = await db.query(
			`select json_agg(o.id) over (partition by o.user_id) as ids from orders o order by o.id`,
		)
		expectType<typeof win>(toBe<{ ids: readonly number[] | null }[]>())
		assert.deepEqual(win, [{ ids: [1, 2] }, { ids: [1, 2] }])
	})

	it("Check JSON-6: whole rows as objects, null on the optional side of a LEFT JOIN", async () => {
		const rows = await db.query(`select to_json(u) as j from users u where u.id = 1`)
		type J = (typeof rows)[number]["j"]
		expectType<Omit<J, "settings" | "meta">>(
			toBe<{
				id: number
				name: string
				nick: string | null
				born: string | null
				created: string
				balance: number | null
			}>(),
		)
		assert.deepEqual(rows, [
			{
				j: {
					id: 1,
					name: "a",
					nick: null,
					born: "2000-01-02",
					created: "2026-01-01T10:00:00+00:00",
					balance: 1.5,
					settings: null,
					meta: {},
				},
			},
		])
		const derived = await db.query(`select json_agg(x) as xs from (select id, name from users order by id) x`)
		expectType<typeof derived>(toBe<{ xs: readonly { id: number; name: string }[] | null }[]>())
		assert.deepEqual(derived, [
			{
				xs: [
					{ id: 1, name: "a" },
					{ id: 2, name: "b" },
				],
			},
		])
		const left = await db.query(
			`select u.id, row_to_json(o.*) as r from users u left join orders o on o.user_id = u.id and o.id = 1 order by u.id`,
		)
		expectType<typeof left>(
			toBe<
				{
					id: number
					r: {
						id: number
						user_id: number
						status: "new" | "paid"
						total: number | null
						placed: string
					} | null
				}[]
			>(),
		)
		assert.deepEqual(left, [
			{ id: 1, r: { id: 1, user_id: 1, status: "paid", total: null, placed: "2026-01-01T10:00:00+00:00" } },
			{ id: 2, r: null },
		])
		const nested = await db.query(`select json_build_object('user', u, 'n', 1) as j from users u where u.id = 2`)
		type N = (typeof nested)[number]["j"]
		expectType<Omit<N["user"], "settings" | "meta">>(
			toBe<{
				id: number
				name: string
				nick: string | null
				born: string | null
				created: string
				balance: number | null
			}>(),
		)
		assert.equal(nested[0]?.j.user.nick, "bb")
		const grouped = await db.query(`select to_json(u) as j from users u group by u.id order by u.id limit 1`)
		assert.equal(grouped[0]?.j.name, "a")
	})

	it("Check JSON-7: to_json, to_jsonb, row_to_json, ROW(…)", async () => {
		const rows = await db.query(
			`select to_json(nick) as a, to_jsonb(created) as b, to_json(balance) as c, row_to_json(u, true) as e, row_to_json(row(id, name)) as f from users u where u.id = 1`,
		)
		expectType<Omit<(typeof rows)[number], "e">>(
			toBe<{ a: string | null; b: string; c: number | null; f: { f1: number; f2: string } }>(),
		)
		assert.equal(rows[0]?.a, null)
		assert.equal(rows[0]?.b, "2026-01-01T10:00:00+00:00")
		assert.equal(rows[0]?.c, 1.5)
		assert.deepEqual(rows[0]?.f, { f1: 1, f2: "a" })
		assert.equal(rows[0]?.e.name, "a")
		const more = await db.query(
			`select to_json(array[1, 2]) as a, to_json('x'::text) as b, to_json(status) as e, json_build_object('r', row(1, 'a', null)) as r from orders where id = 1`,
		)
		expectType<typeof more>(
			toBe<
				{
					a: readonly number[]
					b: string
					e: "new" | "paid"
					r: { r: { f1: number; f2: "a"; f3: null } }
				}[]
			>(),
		)
		assert.deepEqual(more, [{ a: [1, 2], b: "x", e: "paid", r: { r: { f1: 1, f2: "a", f3: null } } }])
	})

	it("Check JSON-8: CASE, COALESCE and UNION ALL give a union of shapes; UNION over json is an error", async () => {
		const c = await db.query(
			`select case when id > 1 then json_build_object('a', 1) else json_build_object('b', 'x') end as j from users order by id`,
		)
		expectType<typeof c>(toBe<{ j: { a: number } | { b: "x" } }[]>())
		assert.deepEqual(c, [{ j: { b: "x" } }, { j: { a: 1 } }])
		const co = await db.query(
			`select coalesce(null, jsonb_build_object('a', 1), jsonb_build_object('b', 'x')) as j`,
		)
		expectType<typeof co>(toBe<{ j: { a: number } | { b: "x" } }[]>())
		assert.deepEqual(co, [{ j: { a: 1 } }])
		const u = await db.query(
			`select json_build_object('a', 1) as j union all select json_build_object('b', 'x') union all select meta from users where id = 1`,
		)
		assert.deepEqual(u, [{ j: { a: 1 } }, { j: { b: "x" } }, { j: {} }])
		const un = await db.query(`select settings from users union select settings from users`)
		assert.deepEqual(un, [{ settings: null }])
		await assert.rejects(sql.unsafe(`select meta from users union select meta from users`), /equality operator/)
		const jb = await db.query(
			`select jsonb_build_object('a', 1) as j union select jsonb_build_object('b', 'x') order by 1`,
		)
		expectType<typeof jb>(toBe<{ j: { a: number } | { b: "x" } }[]>())
		assert.equal(jb.length, 2)
	})

	it("Check PGT-31: the JSON-building functions of the PostgreSQL function Check", async () => {
		const rows = await db.query(
			`select to_jsonb(name) as a, json_build_object('a', 1) as b, jsonb_build_array(1) as c, json_array_length(js) as d, jsonb_typeof(data) as e from t`,
		)
		expectType<typeof rows>(
			toBe<
				{
					a: string
					b: { a: number }
					c: readonly [number]
					d: number
					e: string | null
				}[]
			>(),
		)
		assert.deepEqual(rows, [{ a: "n", b: { a: 1 }, c: [1], d: 2, e: "object" }])
	})
})
