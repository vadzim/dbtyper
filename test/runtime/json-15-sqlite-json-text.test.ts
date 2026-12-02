// Check JSON-15, SQLite side (JSON-13, JSON-14; spec 884ea0c, #277): the runtime parts of Check JSON-13 and Check
// JSON-14 against both real SQLite drivers, in number and big-integer mode; each row's type is pinned by expectType
// on the same query and the parsed value deep-equals the expected one. The type side:
// test/dialects/json-13-14-sqlite-json-text-277.test-d.ts.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import { jsonType, parseJsonText, sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type BetterSqlite3Database from "better-sqlite3"

const require = createRequire(import.meta.url)
const BetterSqlite3 = require("better-sqlite3") as new (path: string) => BetterSqlite3Database.Database

const schema = `create table t (id integer primary key, nick text, score real, pic blob);
create table d (id integer primary key, doc json not null);
create view vj as select json_object('a', 1) as j;`
const seed = `insert into t values (1, 'a', 1.5, x'00');
insert into d values (1, '{"v":1,"ok":true,"name":"n","sub":{"x":2}}');`

type Doc = { v: number; ok: boolean; name: string; sub: { x: number } }
const doc0: Doc = { v: 1, ok: true, name: "n", sub: { x: 2 } }

function exec(raw: { exec(sql: string): unknown }) {
	raw.exec(schema)
	raw.exec(seed)
}

function betterRaw() {
	const raw = new BetterSqlite3(":memory:")
	exec(raw)
	return raw
}

function nodeRaw() {
	const raw = new DatabaseSync(":memory:")
	exec(raw)
	return raw
}

const engines = [
	[
		"betterSqlite3Driver",
		() => betterSqlite3Driver(betterRaw()),
		() => betterSqlite3Driver(betterRaw(), { bigint: true }),
	],
	["nodeSqliteDriver", () => nodeSqliteDriver(nodeRaw()), () => nodeSqliteDriver(nodeRaw(), { bigint: true })],
] as const

describe("JSON-15: SQLite JSON text (JSON-13, JSON-14)", () => {
	for (const [name, makeNumber, makeBig] of engines) {
		test(`${name}: JSON-13 built JSON text`, async () => {
			const db = sqlMigrations({ driver: makeNumber(), jsonTypes: { "d.doc": jsonType<Doc>() } })
				.apply(schema)
				.database()
			const o = await db.query(
				`select json_object('id', id, 'nick', nick, 'score', score, 'tags', json_array('a', 1)) as o from t`,
			)
			expectType<typeof o>(
				toBe<
					{
						o: JsonText<{
							id: number
							nick: string | null
							score: number | null
							tags: readonly ["a", number]
						}>
					}[]
				>(),
			)
			assert.equal(typeof o[0]!.o, "string")
			assert.deepEqual(parseJsonText(o[0]!.o), { id: 1, nick: "a", score: 1.5, tags: ["a", 1] })

			const g = await db.query(`select json_group_array(id) as ids from t where 0`)
			expectType<typeof g>(toBe<{ ids: JsonText<readonly number[]> }[]>())
			assert.deepEqual(plain(g), [{ ids: "[]" }])

			const s = await db.query(`select json_object('a', '{"x":1}') as o`)
			expectType<typeof s>(toBe<{ o: JsonText<{ a: '{"x":1}' }> }[]>())
			assert.deepEqual(parseJsonText(s[0]!.o), { a: '{"x":1}' })
			const j = await db.query(`select json_object('a', json('{"x":1}')) as o`)
			assert.deepEqual(parseJsonText(j[0]!.o), { a: { x: 1 } })

			const e = await db.query(
				`select json_object('d', json(doc)) as a, json_object('d', doc) as b, json_object('d', doc -> '$.v') as c from d`,
			)
			expectType<typeof e>(
				toBe<{ a: JsonText<{ d: Doc }>; b: JsonText<{ d: string }>; c: JsonText<{ d: number }> }[]>(),
			)
			assert.deepEqual(parseJsonText(e[0]!.a), { d: doc0 })
			assert.deepEqual(JSON.parse(parseJsonText(e[0]!.b).d), doc0)
			assert.deepEqual(parseJsonText(e[0]!.c), { d: 1 })

			// through a subquery, a CTE and a view the inner JSON text is a quoted string
			const wrapped = '{"x":"{\\"a\\":1}"}'
			const sub = await db.query(`select json_object('x', j) as o from (select json_object('a', 1) as j) x`)
			expectType<typeof sub>(toBe<{ o: JsonText<{ x: string }> }[]>())
			assert.equal(sub[0]!.o, wrapped)
			const cte = await db.query(
				`with c as (select json_object('a', 1) as j) select json_object('x', j) as o from c`,
			)
			expectType<typeof cte>(toBe<{ o: JsonText<{ x: string }> }[]>())
			assert.equal(cte[0]!.o, wrapped)
			const view = await db.query(`select json_object('x', j) as o from vj`)
			expectType<typeof view>(toBe<{ o: JsonText<{ x: string }> }[]>())
			assert.equal(view[0]!.o, wrapped)
		})

		test(`${name}: JSON-14 (review of #272): an index-signature key may be absent`, async () => {
			const db = sqlMigrations({
				driver: makeNumber(),
				jsonTypes: { "d.doc": jsonType<{ [k: string]: number }>() },
			})
				.apply(schema)
				.database()
			const rows = await db.query(`select doc -> 'zz' as a, doc ->> 'zz' as b, doc ->> 'v' as v from d`)
			expectType<typeof rows>(toBe<{ a: JsonText<number> | null; b: number | null; v: number | null }[]>())
			assert.deepEqual(plain(rows), [{ a: null, b: null, v: 1 }])
		})

		for (const big of [false, true]) {
			test(`${name}: JSON-14 declared column, ${big ? "big-integer" : "number"} mode`, async () => {
				const sql =
					`select doc -> 'sub' as a, doc ->> 'v' as b, doc ->> '$.ok' as c, doc ->> 'name' as e, doc ->> 'sub' as f from d` as const
				const want = { a: '{"x":2}', b: big ? 1n : 1, c: big ? 1n : 1, e: "n", f: '{"x":2}' }
				if (big) {
					const db = sqlMigrations({
						driver: makeBig(),
						jsonTypes: { "d.doc": jsonType<Doc>() },
					})
						.apply(schema)
						.database()
					const rows = await db.query(sql)
					expectType<typeof rows>(
						toBe<{ a: JsonText<{ x: number }>; b: number | bigint; c: bigint; e: string; f: string }[]>(),
					)
					assert.deepEqual(plain(rows), [want])
				} else {
					const db = sqlMigrations({ driver: makeNumber(), jsonTypes: { "d.doc": jsonType<Doc>() } })
						.apply(schema)
						.database()
					const rows = await db.query(sql)
					expectType<typeof rows>(
						toBe<{ a: JsonText<{ x: number }>; b: number; c: number; e: string; f: string }[]>(),
					)
					assert.deepEqual(plain(rows), [want])
					assert.deepEqual(parseJsonText(rows[0]!.a), { x: 2 })
					const whole = await db.query(`select doc from d`)
					expectType<typeof whole>(toBe<{ doc: JsonText<Doc> }[]>())
					assert.deepEqual(parseJsonText(whole[0]!.doc), doc0)
					// JSON-14: a write parameter is a string
					await db.query(`insert into d (doc) values (?)`, ['{"v":2,"ok":false,"name":"m","sub":{"x":3}}'])
				}
			})
		}
	}
})

/** node:sqlite rows have a null prototype: copy them into plain objects before a strict deep comparison. */
function plain(rows: readonly object[]) {
	return rows.map(r => ({ ...r }))
}
