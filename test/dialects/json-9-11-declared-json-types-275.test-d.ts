// JSON-9…JSON-11 (product/json.md, spec 884ea0c; #275): declared JSON types of json/jsonb columns (`jsonTypes`,
// `jsonType<T>()`, RUN-1), the stale-key error 2408, writes to a declared column; the declared case of JSON-8; RUN-20.
import { sqlMigrations, jsonType, type GetQueryError } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"

type Settings = { theme: "dark" | "light"; size?: number; tags: string[] }
type Meta = { v: number; title: string | null }

const schema = `create type st as enum ('new', 'paid');
create table users (id integer primary key, name text not null, nick text, born date, created timestamptz not null default now(), balance numeric(12,2), settings jsonb, meta json not null default '{}');
create table orders (id integer primary key, user_id integer not null references users, status st not null, total numeric(10,2), placed timestamptz not null);`

const jsonTypes = { "users.settings": jsonType<Settings>(), "users.meta": jsonType<Meta>() }
const chain = sqlMigrations({ driver: mockDriver, jsonTypes }).apply(schema)
const db = chain.database()
const plain = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Code<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error_code__: infer C } ? C : null
type Message<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error__: infer M } ? M : null
type Row<T> = T extends readonly (infer R)[] ? R : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false

// Check JSON-9: declared, and the same chain without jsonTypes
const _a1 = await db.query(`select settings, meta from users`)
expectType<typeof _a1>(toBe<{ settings: Settings | null; meta: Meta }[]>())
const _a2 = await plain.query(`select settings, meta from users`)
expectType<IsJson<Row<typeof _a2>["meta"]>>(toBe<true>())
expectType<IsJson<Row<typeof _a2>["settings"]>>(toBe<true>()) // JsonValue | null: JsonValue holds null
// JSON-9: "schema.table.column" for a schema other than the default one
const audit = sqlMigrations({ driver: mockDriver, jsonTypes: { "audit.log.payload": jsonType<{ p: 1 }>() } })
	.apply(`create schema audit; create table audit.log (payload jsonb not null)`)
	.database()
const _a3 = await audit.query(`select payload from audit.log`)
expectType<typeof _a3>(toBe<{ payload: { p: 1 } }[]>())

// Check JSON-10: whole rows, subqueries, views, a column added in a later step
const _b1 = await db.query(`select to_json(u) as j from users u`)
expectType<Row<typeof _b1>["j"]["settings"]>(toBe<Settings | null>())
expectType<Row<typeof _b1>["j"]["meta"]>(toBe<Meta>())
const _b2 = await db.query(`select s from (select settings as s from users) x`)
expectType<typeof _b2>(toBe<{ s: Settings | null }[]>())
const viewed = sqlMigrations({ driver: mockDriver, jsonTypes: { "t.a": jsonType<{ x: number }>() } })
	.apply(`create table t (a jsonb not null); create view v as select a from t`)
	.database()
const _b3 = await viewed.query(`select a from v`)
expectType<typeof _b3>(toBe<{ a: { x: number } }[]>())
const extra = sqlMigrations({ driver: mockDriver, jsonTypes: { "users.extra": jsonType<{ e: string }>() } })
	.apply(schema)
	.apply(`alter table users add column extra jsonb`)
	.database()
const _b4 = await extra.query(`select extra from users`)
expectType<typeof _b4>(toBe<{ extra: { e: string } | null }[]>())
const retyped = sqlMigrations({ driver: mockDriver, jsonTypes: { "users.nick": jsonType<{ n: 1 }>() } })
	.apply(schema)
	.apply(`alter table users alter column nick type jsonb using to_jsonb(nick)`)
	.database()
const _b5 = await retyped.query(`select nick from users`)
expectType<typeof _b5>(toBe<{ nick: { n: 1 } | null }[]>())

// Check JSON-10: 2408 for a typo, a column of another type, a renamed column (SPEC-Q JSON-10: on `.database()`)
const typo = sqlMigrations({ driver: mockDriver, jsonTypes: { "users.setings": jsonType<Settings>() } }).apply(schema)
expectType<ThisParameterType<typeof typo.database>>(
	toBe<{ "error [dbtyper:2408]: jsonTypes key users.setings names no json/jsonb column": true }>(),
)
// @ts-expect-error JSON-10: dbtyper:2408
typo.database()
const _notJson = sqlMigrations({ driver: mockDriver, jsonTypes: { "users.name": jsonType<Settings>() } }).apply(schema)
expectType<ThisParameterType<typeof _notJson.database>>(
	toBe<{ "error [dbtyper:2408]: jsonTypes key users.name names no json/jsonb column": true }>(),
)
const renamed = sqlMigrations({ driver: mockDriver, jsonTypes })
	.apply(schema)
	.apply(`alter table users rename column settings to prefs`)
expectType<ThisParameterType<typeof renamed.database>>(
	toBe<{ "error [dbtyper:2408]: jsonTypes key users.settings names no json/jsonb column": true }>(),
)
// @ts-expect-error JSON-10: dbtyper:2408
renamed.database()
expectType<ThisParameterType<typeof chain.database>>(toBe<unknown>())

// Check JSON-10: SQLite, 2408 on a column not declared JSON; with only "s.a" the row (the mock map has no
// json_text, so string; JsonText<T> with a real SQLite driver: json-13-14-sqlite-json-text-277.test-d.ts)
const _lite = sqlMigrations({
	driver: sqliteMockDriver,
	jsonTypes: { "s.a": jsonType<{ x: number }>(), "s.b": jsonType<{ x: number }>() },
}).apply(`create table s (a json, b text)`)
expectType<ThisParameterType<typeof _lite.database>>(
	toBe<{ "error [dbtyper:2408]: jsonTypes key s.b names no JSON column": true }>(),
)
const liteOk = sqlMigrations({ driver: sqliteMockDriver, jsonTypes: { "s.a": jsonType<{ x: number }>() } })
	.apply(`create table s (a json, b text)`)
	.database()
const _c1 = await liteOk.query(`select a, b from s`)
expectType<typeof _c1>(toBe<{ a: string | null; b: string | null }[]>())

// Check JSON-8: declared, COALESCE of a declared column and a built object
const _d1 = await db.query(
	`select coalesce(settings, jsonb_build_object('theme', 'dark', 'tags', jsonb_build_array())) as j from users`,
)
expectType<typeof _d1>(toBe<{ j: Settings | { theme: "dark"; tags: readonly [] } }[]>())

// Check JSON-11: parameters typed T, built values checked against T, literals unchecked
expectType<QueryParamTypes<typeof db, `insert into users (id, name, settings) values (1, 'a', $1)`, [null]>>(
	toBe<[Settings | null]>(),
)
expectType<QueryParamTypes<typeof db, `update users set meta = $1`, [Meta]>>(toBe<[Meta]>())
expectType<
	QueryParamTypes<
		typeof db,
		`insert into users (id, name, meta) values (1, 'a', '{}') on conflict (id) do update set meta = $1`,
		[Meta]
	>
>(toBe<[Meta]>())
expectType<
	Code<`insert into users (id, name, settings) values (1, 'a', jsonb_build_object('theme', 'dark', 'tags', jsonb_build_array('x')))`>
>(toBe<null>())
type BadTheme =
	`insert into users (id, name, settings) values (1, 'a', jsonb_build_object('theme', 'blue', 'tags', jsonb_build_array('x')))`
expectType<Code<BadTheme>>(toBe<2507>())
expectType<Message<BadTheme>>(
	toBe<"Incompatible value type for column settings: key theme does not fit the declared JSON type">(),
)
// SPEC-Q JSON-11: INSERT … SELECT keeps its own mismatch code (2508), SET its own (2507)
type BadSelect = `insert into users (id, name, settings) select id + 1, name, jsonb_build_object('theme', 1) from users`
expectType<Code<BadSelect>>(toBe<2508>())
expectType<Message<BadSelect>>(
	toBe<"INSERT...SELECT type mismatch for column settings: key theme does not fit the declared JSON type">(),
)
expectType<Code<`update users set settings = jsonb_build_object('tags', 1)`>>(toBe<2507>())
expectType<Message<`update users set settings = jsonb_build_object('tags', 1)`>>(
	toBe<"Incompatible value type for column settings: key tags does not fit the declared JSON type">(),
)
expectType<
	Code<`insert into users (id, name) values (1, 'a') on conflict (id) do update set settings = jsonb_build_object('tags', 1)`>
>(toBe<2507>())
expectType<Code<`insert into users (id, name, settings) values (1, 'a', '{"x":1}')`>>(toBe<null>())
expectType<Code<`update users set settings = meta::jsonb`>>(toBe<2507>())
expectType<Code<`update users set settings = '{}'::jsonb || settings`>>(toBe<null>())
// a missing required key
expectType<Message<`update users set settings = jsonb_build_object('theme', 'dark')`>>(
	toBe<"Incompatible value type for column settings: key tags does not fit the declared JSON type">(),
)
