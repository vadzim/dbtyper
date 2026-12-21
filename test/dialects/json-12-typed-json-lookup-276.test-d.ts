// JSON-12 (product/json.md, spec 884ea0c; #276): `->` / `->>` with a literal key on a typed JSON value.
import { sqlMigrations, jsonType, type GetQueryError } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Settings = { theme: "dark" | "light"; size?: number; tags: string[] }
type Meta = { v: number; title: string | null }

const schema = `create table users (id integer primary key, name text not null, settings jsonb, meta json not null default '{}');
create table p (attrs jsonb);`
const db = sqlMigrations({
	driver: mockDriver,
	jsonTypes: { "users.settings": jsonType<Settings>(), "users.meta": jsonType<Meta>() },
})
	.apply(schema)
	.database()

type Code<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error_code__: infer C } ? C : null
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
type Message<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error__: infer M } ? M : null

// Check JSON-12: declared
const _a = await db.query(
	`select meta->'v' as a, meta->>'v' as b, meta->'title' as c, settings->'theme' as d, settings->>'theme' as e, settings->'size' as f, settings->'tags'->0 as g, settings->'tags'->>0 as h from users`,
)
expectType<typeof _a>(
	toBe<
		{
			a: number
			b: string
			c: string | null
			d: "dark" | "light" | null
			e: "dark" | "light" | null
			f: number | null
			g: string | null
			h: string | null
		}[]
	>(),
)
// JSON-12: 2309 names the column; a built value says "in a JSON object"
expectType<Code<`select settings->'thme' as x from users`>>(toBe<2309>())
expectType<Message<`select settings->'thme' as x from users`>>(toBe<"Unknown JSON key thme in users.settings">())
expectType<Code<`select json_build_object('a', 1)->'b' as x`>>(toBe<2309>())
expectType<Message<`select json_build_object('a', 1)->'b' as x`>>(toBe<"Unknown JSON key b in a JSON object">())
const _b = await db.query(`select json_build_object('a', 1)->'a' as y`)
expectType<typeof _b>(toBe<{ y: number }[]>())
// JSON-12 / PGT-24: a non-literal key and an untyped operand keep PGT-24
const _c = await db.query(`select settings->>name as k from users`)
expectType<typeof _c>(toBe<{ k: string | null }[]>())
const _d = await db.query(`select attrs -> 'dims' as d from p`)
expectType<IsJson<(typeof _d)[number]["d"]>>(toBe<true>())
const _e = await db.query(`select meta #> '{v}' as p from users`)
expectType<IsJson<(typeof _e)[number]["p"]>>(toBe<true>())

// JSON-12: unions, tuples, index signatures, nested built values, a key missing from one union member only
const _f = await db.query(
	`select json_build_array(1, 'a')->0 as a, json_build_array(1, 'a')->>1 as b, json_build_object('o', json_build_object('k', true))->'o'->'k' as c, json_object_agg('k', 1)->'zz' as d from users`,
)
expectType<typeof _f>(toBe<{ a: number; b: "a"; c: boolean; d: number | null }[]>())
const _g = await db.query(
	`select case when id > 1 then json_build_object('a', 1) else json_build_object('b', 'x') end->'a' as a from users`,
)
expectType<typeof _g>(toBe<{ a: number | null }[]>())
// JSON-12: the column name follows a view-like subquery; an unknown key through a subquery
expectType<Message<`select s->'thme' as x from (select settings as s from users) q`>>(
	toBe<"Unknown JSON key thme in users.settings">(),
)
