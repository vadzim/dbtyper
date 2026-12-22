// JSON-13, JSON-14, JSON-10 (SQLite row), SQLT-49 (product/json.md, spec 884ea0c; #277): SQLite JSON text typed
// `JsonText<S>`, declared SQLite JSON columns, `->` / `->>` on them.
import {
	sqlMigrations,
	jsonType,
	parseJsonText,
	type GetQueryError,
	type JsonText,
} from "../../src/core/sql-database.ts"
import type { DataBaseAsync } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/core/json-value.ts"
import { sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"

type Code<D extends DataBaseAsync<any, any>, S extends string> = ErrorCode<GetQueryError<D, S>>
type Message<D extends DataBaseAsync<any, any>, S extends string> = ErrorMessage<GetQueryError<D, S>>

const tSchema = `create table t (id integer primary key, nick text, score real, pic blob)`
const db = sqlMigrations({ driver: sqliteDriver }).apply(tSchema).database()
const big = sqlMigrations({ driver: sqliteBigintDriver }).apply(tSchema).database()

// Check JSON-13: json_object / json_array typed by their values; parseJsonText returns the shape
const _o = await db.query(
	`select json_object('id', id, 'nick', nick, 'score', score, 'tags', json_array('a', 1)) as o from t`,
)
type O = { id: number; nick: string | null; score: number | null; tags: readonly ["a", number] }
expectType<typeof _o>(toBe<{ o: JsonText<O> }[]>())
const _tags = parseJsonText(_o[0]!.o).tags
expectType<typeof _tags>(toBe<readonly ["a", number]>())
// JSON-13: in big-integer mode an integer inside the JSON text stays `number`
const _ob = await big.query(`select json_object('id', id) as o from t`)
expectType<typeof _ob>(toBe<{ o: JsonText<{ id: number }> }[]>())

// Check JSON-13: json_group_array is never nullable (`'[]'` over no rows); json_group_object an index signature
const _g = await db.query(`select json_group_array(id) as ids from t where 0`)
expectType<typeof _g>(toBe<{ ids: JsonText<readonly number[]> }[]>())
const _go = await db.query(`select json_group_object(nick, score) as m from t`)
expectType<typeof _go>(toBe<{ m: JsonText<{ [key: string]: number | null }> }[]>())

// Check JSON-13: a string is a quoted string, `json(…)` is embedded JSON of no known shape
const _s = await db.query(`select json_object('a', '{"x":1}') as o`)
expectType<typeof _s>(toBe<{ o: JsonText<{ a: '{"x":1}' }> }[]>())
const _j = await db.query(`select json_object('a', json('{"x":1}')) as o`)
type JA = typeof _j extends { o: JsonText<{ a: infer A }> }[] ? A : never
expectType<[JA] extends [JsonValue] ? ([JsonValue] extends [JA] ? true : false) : false>(toBe<true>())

// Check JSON-13: BLOB → 2516 (SPEC-Q JSON-13: the spec says 2500), odd json_object arguments → 3630
expectType<Code<typeof db, `select json_object('p', pic) as o from t`>>(toBe<2516>())
expectType<Message<typeof db, `select json_object('p', pic) as o from t`>>(
	toBe<"json_object cannot hold a BLOB value">(),
)
expectType<Code<typeof db, `select json_group_array(pic) as o from t`>>(toBe<2516>())
expectType<Code<typeof db, `select json_object('a') as o`>>(toBe<3630>())
expectType<Message<typeof db, `select json_object('a') as o`>>(
	toBe<"json_object takes key/value pairs; got 1 argument">(),
)
// JSON-13 / JSON-6: SQLite has no whole-row values, not even inside a JSON call
expectType<Code<typeof db, `select json_object('t', t) as o from t`>>(toBe<2300>())

// Check JSON-13: a declared column embeds its type only through json(…) or `->`; through a subquery, CTE or view
// JSON text is a string (the derived table gets an alias: dbtyper requires one, 1113, the Check omits it)
type Doc = { v: number }
const dSchema = `create table d (id integer primary key, doc json not null);
create view vj as select json_object('a', 1) as j;`
const dd = sqlMigrations({ driver: sqliteDriver, jsonTypes: { "d.doc": jsonType<Doc>() } })
	.apply(dSchema)
	.database()
const _e = await dd.query(
	`select json_object('d', json(doc)) as a, json_object('d', doc) as b, json_object('d', doc -> '$.v') as c from d`,
)
expectType<typeof _e>(toBe<{ a: JsonText<{ d: Doc }>; b: JsonText<{ d: string }>; c: JsonText<{ d: number }> }[]>())
const _sub = await dd.query(`select json_object('x', j) as o from (select json_object('a', 1) as j) x`)
expectType<typeof _sub>(toBe<{ o: JsonText<{ x: string }> }[]>())
const _cte = await dd.query(`with c as (select json_object('a', 1) as j) select json_object('x', j) as o from c`)
expectType<typeof _cte>(toBe<{ o: JsonText<{ x: string }> }[]>())
const _view = await dd.query(`select json_object('x', j) as o from vj`)
expectType<typeof _view>(toBe<{ o: JsonText<{ x: string }> }[]>())
// JSON-2 on SQLite: the JSON text itself keeps its shape through a subquery
const _subj = await dd.query(`select j from (select json_object('a', 1) as j) x`)
expectType<typeof _subj>(toBe<{ j: JsonText<{ a: number }> }[]>())

// Check JSON-14: a declared column is JsonText<T>; `->` JsonText of the property, `->>` its SQL value
type Doc2 = { v: number; ok: boolean; name: string; sub: { x: number } }
const d2Schema = `create table d (id integer primary key, doc json not null)`
const d2 = sqlMigrations({ driver: sqliteDriver, jsonTypes: { "d.doc": jsonType<Doc2>() } })
	.apply(d2Schema)
	.database()
const d2big = sqlMigrations({ driver: sqliteBigintDriver, jsonTypes: { "d.doc": jsonType<Doc2>() } })
	.apply(d2Schema)
	.database()
const lookup =
	`select doc -> 'sub' as a, doc ->> 'v' as b, doc ->> '$.ok' as c, doc ->> 'name' as e, doc ->> 'sub' as f from d` as const
const _l = await d2.query(lookup)
expectType<typeof _l>(toBe<{ a: JsonText<{ x: number }>; b: number; c: number; e: string; f: string }[]>())
const _lb = await d2big.query(lookup)
expectType<typeof _lb>(toBe<{ a: JsonText<{ x: number }>; b: number | bigint; c: bigint; e: string; f: string }[]>())
const _doc = await d2.query(`select doc from d`)
expectType<typeof _doc>(toBe<{ doc: JsonText<Doc2> }[]>())
expectType<Code<typeof d2, `select doc ->> 'nme' as x from d`>>(toBe<2309>())
expectType<Message<typeof d2, `select doc ->> 'nme' as x from d`>>(toBe<"Unknown JSON key nme in d.doc">())
// JSON-14: write parameters stay string (JSON-Q6)
expectType<QueryParamTypes<typeof d2, `insert into d (doc) values (?)`, [string]>>(toBe<[string]>())
await d2.query(`insert into d (doc) values (?)`, ['{"v":1}'])
// SQLT-36: a longer path or a non-literal key keeps the catalog row
const _p = await d2.query(`select doc -> '$.sub.x' as a, doc ->> '$.sub.x' as b from d`)
expectType<typeof _p>(toBe<{ a: string | null; b: number | string | Uint8Array | null }[]>())

// Check JSON-10: SQLite, with only "s.a" declared, the row is JsonText<T>
const s = sqlMigrations({ driver: sqliteDriver, jsonTypes: { "s.a": jsonType<{ x: number }>() } })
	.apply(`create table s (a json, b text)`)
	.database()
const _sa = await s.query(`select a from s`)
expectType<typeof _sa>(toBe<{ a: JsonText<{ x: number }> | null }[]>())
