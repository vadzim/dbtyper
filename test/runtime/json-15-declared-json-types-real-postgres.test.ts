// JSON-15 (product/json.md, spec 884ea0c; #275): the runtime parts of Check JSON-9…JSON-11 against a real PostgreSQL
// through the `postgres` driver: a declared json/jsonb column round-trips the declared value, and each row deep-equals
// the expected value, whose type is pinned by `expectType` on the same query. Opt-in like PGT-35: skipped unless
// DBTYPER_PG_URL is set (the real-postgres CI job, scripts/test-real-postgres.ts).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { jsonType, sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = process.env.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })
const schemaName = "json275"

type Settings = { theme: "dark" | "light"; size?: number; tags: string[] }
type Meta = { v: number; title: string | null }

const ddl = `create table users (id integer primary key, name text not null, settings jsonb, meta json not null default '{"v":0,"title":null}');`

describe(
	"JSON-15: declared JSON types, Checks JSON-9…JSON-11, against a real PostgreSQL",
	{ skip: url === undefined },
	() => {
		before(async () => {
			await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
			await sql.unsafe(`create schema ${schemaName}`)
			await sql.unsafe(`set search_path to ${schemaName}, public`)
			await sql.unsafe(ddl)
		})
		after(async () => {
			await sql.unsafe(`drop schema if exists ${schemaName} cascade`)
			await sql.end({ timeout: 5 })
		})

		const jsonTypes = { "users.settings": jsonType<Settings>(), "users.meta": jsonType<Meta>() }
		const db = sqlMigrations({ driver: postgresSqlDriver({ sql }), jsonTypes })
			.apply(ddl)
			.database()

		it("Check JSON-11, JSON-9: a parameter typed T is written and read back as T", async () => {
			const settings: Settings = { theme: "dark", tags: ["a"] }
			await db.query(`insert into users (id, name, settings) values (1, 'a', $1)`, [settings])
			await db.query(`update users set meta = $1 where id = 1`, [{ v: 2, title: "t" }])
			const rows = await db.query(`select settings, meta from users where id = 1`)
			expectType<typeof rows>(toBe<{ settings: Settings | null; meta: Meta }[]>())
			assert.deepEqual(rows, [{ settings: { theme: "dark", tags: ["a"] }, meta: { v: 2, title: "t" } }])
		})

		it("Check JSON-11: a built value that fits T, and a JSON literal (unchecked)", async () => {
			await db.query(
				`insert into users (id, name, settings) values (2, 'b', jsonb_build_object('theme', 'light', 'tags', jsonb_build_array('x')))`,
			)
			await db.query(`insert into users (id, name, settings) values (3, 'c', '{"x":1}')`)
			const rows = await db.query(`select id, settings from users where id > 1 order by id`)
			assert.deepEqual(rows, [
				{ id: 2, settings: { theme: "light", tags: ["x"] } },
				{ id: 3, settings: { x: 1 } },
			])
		})

		it("Check JSON-10, JSON-8: whole rows, subqueries and COALESCE carry T", async () => {
			const whole = await db.query(`select to_json(u) as j from users u where id = 1`)
			expectType<(typeof whole)[number]["j"]["settings"]>(toBe<Settings | null>())
			assert.deepEqual(whole, [
				{ j: { id: 1, name: "a", settings: { theme: "dark", tags: ["a"] }, meta: { v: 2, title: "t" } } },
			])
			const sub = await db.query(`select s from (select settings as s from users where id = 1) x`)
			expectType<typeof sub>(toBe<{ s: Settings | null }[]>())
			assert.deepEqual(sub, [{ s: { theme: "dark", tags: ["a"] } }])
			await db.query(`insert into users (id, name) values (4, 'd')`)
			const co = await db.query(
				`select coalesce(settings, jsonb_build_object('theme', 'dark', 'tags', jsonb_build_array())) as j from users where id = 4`,
			)
			expectType<typeof co>(toBe<{ j: Settings | { theme: "dark"; tags: readonly [] } }[]>())
			assert.deepEqual(co, [{ j: { theme: "dark", tags: [] } }])
		})
	},
)
