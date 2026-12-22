// JSON-15 (product/json.md, spec 884ea0c; #273): the runtime parts of Check JSON-1…JSON-4 against a real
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
const schemaName = "json273"

const ddl = `create type st as enum ('new', 'paid');
create table users (id integer primary key, name text not null, nick text, born date, created timestamptz not null default now(), balance numeric(12,2), settings jsonb, meta json not null default '{}');
create table orders (id integer primary key, user_id integer not null references users, status st not null, total numeric(10,2), placed timestamptz not null);
create view v as select json_build_object('n', name) as j from users;`

describe("JSON-15: typed JSON Checks JSON-1…JSON-4 against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.unsafe(`create schema ${schemaName}`)
		await sql.unsafe(`set search_path to ${schemaName}, public`)
		await sql.unsafe(`set timezone to 'UTC'`)
		await sql.unsafe(ddl)
		await sql.unsafe(
			`insert into users (id, name, nick, born, created, balance) values (1, 'a', null, '2000-01-02', '2026-01-01 10:00:00+00', 1.50)`,
		)
		await sql.unsafe(`insert into orders values (1, 1, 'paid', null, '2026-01-01 10:00:00+00')`)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.end({ timeout: 5 })
	})

	const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply(ddl)
		.database()

	it("Check JSON-1: SQL values inside json_build_object as PostgreSQL writes them", async () => {
		const rows = await db.query(
			`select json_build_object('id', id, 'balance', balance, 'born', born, 'created', created, 'tags', array['a'], 'ok', true, 'raw', name::bytea, 'kind', 'user', 'n', 2.5, 'o', 1259::oid, 'big', id::bigint::text) as o from users`,
		)
		expectType<typeof rows>(
			toBe<
				{
					o: {
						id: number
						balance: number | null
						born: string | null
						created: string
						tags: readonly string[]
						ok: boolean
						raw: string
						kind: "user"
						n: number
						o: string
						big: string
					}
				}[]
			>(),
		)
		assert.deepEqual(rows, [
			{
				o: {
					id: 1,
					balance: 1.5,
					born: "2000-01-02",
					created: "2026-01-01T10:00:00+00:00",
					tags: ["a"],
					ok: true,
					raw: "\\x61",
					kind: "user",
					n: 2.5,
					o: "1259",
					big: "1",
				},
			},
		])
	})

	it("Check JSON-1: count and bigint are JSON numbers, also with { bigint: true }; the 2^53 limit", async () => {
		const query = `select json_build_object('n', count(*), 'm', max(id::bigint)) as o from users` as const
		const rows = await db.query(query)
		expectType<typeof rows>(toBe<{ o: { n: number; m: number | null } }[]>())
		assert.deepEqual(rows, [{ o: { n: 1, m: 1 } }])
		const big = sqlMigrations({ driver: postgresSqlDriver({ sql, bigint: true }) })
			.apply(ddl)
			.database()
		const bigRows = await big.query(query)
		expectType<typeof bigRows>(toBe<{ o: { n: number; m: number | null } }[]>())
		assert.deepEqual(bigRows, [{ o: { n: 1, m: 1 } }])
		const limit = await db.query(`select json_build_object('v', 9007199254740993::bigint) as o`)
		expectType<typeof limit>(toBe<{ o: { v: number } }[]>())
		assert.deepEqual(limit, [{ o: { v: 9007199254740992 } }])
	})

	it("Check JSON-2: the shape through a CTE with UNION ALL, a view and a cast", async () => {
		const cte = await db.query(
			`with x as (select json_build_object('a', 1) as j) select j from x union all select json_build_object('a', 2)`,
		)
		expectType<typeof cte>(toBe<{ j: { a: number } }[]>())
		assert.deepEqual(cte, [{ j: { a: 1 } }, { j: { a: 2 } }])
		const view = await db.query(`select j from v`)
		expectType<typeof view>(toBe<{ j: { n: string } }[]>())
		assert.deepEqual(view, [{ j: { n: "a" } }])
		const cast = await db.query(`select json_build_object('a', 1)::jsonb as j`)
		expectType<typeof cast>(toBe<{ j: { a: number } }[]>())
		assert.deepEqual(cast, [{ j: { a: 1 } }])
	})

	it("Check JSON-3: object types, a repeated key, {}, a parameter with a cast", async () => {
		const s = await db.query(`select json_build_object('status', o.status, 'total', o.total) as s from orders o`)
		expectType<typeof s>(toBe<{ s: { status: "new" | "paid"; total: number | null } }[]>())
		assert.deepEqual(s, [{ s: { status: "paid", total: null } }])
		const rep = await db.query(`select jsonb_build_object('a', 1, 'a', 'x') as o`)
		expectType<typeof rep>(toBe<{ o: { a: "x" } }[]>())
		assert.deepEqual(rep, [{ o: { a: "x" } }])
		const empty = await db.query(`select json_build_object() as o`)
		expectType<typeof empty>(toBe<{ o: {} }[]>())
		assert.deepEqual(empty, [{ o: {} }])
		const param = await db.query(`select json_build_object('a', $1::int) as o`, [5])
		expectType<typeof param>(toBe<{ o: { a: number } }[]>())
		assert.deepEqual(param, [{ o: { a: 5 } }])
		const keyed = await db.query(`select json_build_object(name, 1) as o from users`)
		assert.deepEqual(keyed, [{ o: { a: 1 } }])
		const variadic = await db.query(
			`select json_build_object(variadic array['a', 'b']) as o, json_build_array(variadic array[1, 2]) as p`,
		)
		assert.deepEqual(variadic, [{ o: { a: "b" }, p: [1, 2] }])
	})

	it("Check JSON-3: PostgreSQL rejects what dbtyper reports as 3630 and 3631", async () => {
		await assert.rejects(sql.unsafe(`select json_build_object('a', 1, 'b') as o`))
		await assert.rejects(sql.unsafe(`select json_build_object(null, 1) as o`))
	})

	it("Check JSON-4: json_build_array tuples and array_to_json", async () => {
		const rows = await db.query(
			`select json_build_array(1, 'x', null) as a, array_to_json(array[1, 2]) as b, jsonb_build_array() as c`,
		)
		expectType<typeof rows>(toBe<{ a: readonly [number, "x", null]; b: readonly number[]; c: readonly [] }[]>())
		assert.deepEqual(rows, [{ a: [1, "x", null], b: [1, 2], c: [] }])
	})
})
