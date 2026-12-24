// JSON-15 (product/json.md, spec 884ea0c; #276): the runtime part of Check JSON-12 against a real PostgreSQL through
// the `postgres` driver: `->` / `->>` with literal keys on declared and built JSON, rows deep-equal the typed values.
// Opt-in like PGT-35: skipped unless DBTYPER_PG_URL is set (the real-postgres CI job, scripts/test-real-postgres.ts).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { jsonType, sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = process.env.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })
const schemaName = "json276"

type Settings = { theme: "dark" | "light"; size?: number; tags: string[] }
type Meta = { v: number; title: string | null }

const ddl = `create table users (id integer primary key, name text not null, settings jsonb, meta json not null default '{"v":0,"title":null}');`

describe("JSON-15: Check JSON-12 against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.unsafe(`create schema ${schemaName}`)
		await sql.unsafe(`set search_path to ${schemaName}, public`)
		await sql.unsafe(ddl)
		await sql.unsafe(
			`insert into users values (1, 'a', '{"theme":"dark","tags":["x","y"]}', '{"v":3,"title":null}'), (2, 'b', null, '{"v":4,"title":"t"}')`,
		)
	})
	after(async () => {
		await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
		await sql.end({ timeout: 5 })
	})

	const db = sqlMigrations({
		driver: postgresSqlDriver({ sql }),
		jsonTypes: { "users.settings": jsonType<Settings>(), "users.meta": jsonType<Meta>() },
	})
		.apply(ddl)
		.database()

	it("Check JSON-12: declared keys, nullability, array index", async () => {
		const rows = await db.query(
			`select meta->'v' as a, meta->>'v' as b, meta->'title' as c, settings->'theme' as d, settings->>'theme' as e, settings->'size' as f, settings->'tags'->0 as g, settings->'tags'->>1 as h from users order by id`,
		)
		expectType<(typeof rows)[number]["b"]>(toBe<string>())
		expectType<(typeof rows)[number]["f"]>(toBe<number | null>())
		expectType<(typeof rows)[number]["h"]>(toBe<string | null>())
		assert.deepEqual(rows, [
			{ a: 3, b: "3", c: null, d: "dark", e: "dark", f: null, g: "x", h: "y" },
			{ a: 4, b: "4", c: "t", d: null, e: null, f: null, g: null, h: null },
		])
	})

	it("JSON-12, JSON-5, UX-7 (review of #272): index-signature key, COALESCE literal, VALUES and recursive UNION ALL", async () => {
		const keys = await db.query(
			`select json_object_agg(name, id)->'zz' as z, json_object_agg(name, id)->>'a' as a from users group by id order by id`,
		)
		expectType<typeof keys>(toBe<{ z: number | null; a: string | null }[]>())
		assert.deepEqual(keys, [
			{ z: null, a: "1" },
			{ z: null, a: null },
		])
		const lit = await db.query(`select coalesce(json_agg(id), '{}') as d from users where id < 0`)
		assert.deepEqual(lit, [{ d: {} }])
		const vals = await db.query(`with v(j) as (values ('{}'::json), ('[]'::json)) select j from v`)
		expectType<typeof vals>(toBe<{ j: {} | readonly [] }[]>())
		assert.deepEqual(vals, [{ j: {} }, { j: [] }])
		const rec = await db.query(
			`with recursive r as (select meta as j, 1 as n from users where id = 1 union all select j, n + 1 from r where n < 2) select j from r`,
		)
		assert.deepEqual(rec, [{ j: { v: 3, title: null } }, { j: { v: 3, title: null } }])
	})

	it("Check JSON-12: a built object", async () => {
		const rows = await db.query(`select json_build_object('a', 1)->'a' as y`)
		expectType<typeof rows>(toBe<{ y: number }[]>())
		assert.deepEqual(rows, [{ y: 1 }])
	})
})
