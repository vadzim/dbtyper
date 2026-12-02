// PGT-45, PGT-32 (#286): the one-column set-returning JSON functions work in FROM like `unnest`/`generate_series`.
// `jsonb_array_elements[_text]` and `json_array_elements[_text]` name their column `value` (PostgreSQL's OUT
// parameter); with an alias the alias reads the element too (`FROM jsonb_array_elements(x) AS e` then `e ->> 'k'`).
// `jsonb_object_keys`, `json_object_keys` and `jsonb_path_query` are named like `unnest` (the alias, else the function).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"

type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
/** The row's keys, and whether its column `K` is exactly `JsonValue`. */
type JsonRow<R, K extends string> = R extends readonly (infer Row)[]
	? [keyof Row, K extends keyof Row ? IsJson<Row[K]> : false]
	: never
type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id integer primary key, doc jsonb not null, j json);`)
	.database()

const _alias = await db.query(`select e from jsonb_array_elements('[1]'::jsonb) as e`)
expectType<JsonRow<typeof _alias, "e">>(toBe<["e", true]>())
const _bare = await db.query(`select value from jsonb_array_elements('[1]'::jsonb)`)
expectType<JsonRow<typeof _bare, "value">>(toBe<["value", true]>())
const _keys = await db.query(`select k from jsonb_object_keys('{}'::jsonb) as k`)
expectType<typeof _keys>(toBe<{ k: string }[]>())
const _keysBare = await db.query(`select jsonb_object_keys from jsonb_object_keys('{}'::jsonb)`)
expectType<typeof _keysBare>(toBe<{ jsonb_object_keys: string }[]>())
const _text = await db.query(`select x from json_array_elements_text('[1, null]') as x`)
expectType<typeof _text>(toBe<{ x: string | null }[]>())
const _colAlias = await db.query(`select v from jsonb_array_elements('[1]'::jsonb) as e(v)`)
expectType<JsonRow<typeof _colAlias, "v">>(toBe<["v", true]>())
const _qualified = await db.query(`select e.value from jsonb_array_elements('[1]'::jsonb) as e`)
expectType<JsonRow<typeof _qualified, "value">>(toBe<["value", true]>())

// the usual join: one row per element of a column, read with ->>
const _join = await db.query(`select t.id, e ->> 'name' as name from t join jsonb_array_elements(t.doc) as e on true`)
expectType<typeof _join>(toBe<{ id: number; name: string | null }[]>())
const _join2 = await db.query(`select t.id, e ->> 'name' as name from t, jsonb_array_elements(t.doc -> 'items') e`)
expectType<typeof _join2>(toBe<{ id: number; name: string | null }[]>())
const _path = await db.query(`select p from t, jsonb_path_query(t.doc, '$.a[*]') as p`)
expectType<JsonRow<typeof _path, "p">>(toBe<["p", true]>())

// SQLite has none of them (its table-valued functions are json_each / json_tree, SQLT-69)
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`).database()
expectType<Code<GetQueryError<typeof _lite, `select value from jsonb_array_elements('[1]')`>>>(toBe<2200>())

// `*` gives the alias column only (the own name `value` is hidden from `*` and unqualified lookup)
const _star = await db.query(`select * from jsonb_array_elements('[1]'::jsonb) as e`)
expectType<JsonRow<typeof _star, "e">>(toBe<["e", true]>())
