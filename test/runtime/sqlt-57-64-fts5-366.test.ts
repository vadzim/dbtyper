// SQLT-57…SQLT-62 (#366): the FTS5 SQL dbtyper accepts runs on a real in-memory SQLite, with both drivers' handles.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import BetterSqlite3Database from "better-sqlite3"
import * as z from "zod"

type Handle = { exec(sql: string): void; prepare(sql: string): { all(...p: never[]): unknown } }
const BetterSqlite3 = BetterSqlite3Database as unknown as new (path: string) => Handle

const create = `create virtual table docs using fts5(title, body, tag unindexed, tokenize = 'porter unicode61', prefix = '2 3', content = '', content_rowid = 'id')`

const handles: Array<[string, () => Handle]> = [
	["better-sqlite3", () => new BetterSqlite3(":memory:")],
	["node:sqlite", () => new DatabaseSync(":memory:") as unknown as Handle],
]

const Rows = z.array(z.record(z.string(), z.unknown()))
const rows = (h: Handle, sql: string) => Rows.parse(h.prepare(sql).all())

for (const [name, make] of handles) {
	describe(name, () => {
		test("SQLT-57, SQLT-58: the CREATE runs; the table has columns title, body, tag", () => {
			const h = make()
			h.exec(create)
			h.exec(`create virtual table if not exists docs using FTS5(title)`)
			const cols = rows(h, `select name from pragma_table_info('docs') order by cid`).map(r => r["name"])
			assert.deepEqual(cols, ["title", "body", "tag"])
			assert.deepEqual(Object.keys(rows(h, `select rowid, rank, title from docs`)), [])
		})

		test("SQLT-59, SQLT-61, SQLT-62: MATCH, auxiliary functions, INSERT, special commands, UPDATE, DELETE", () => {
			const h = make()
			h.exec(`create virtual table docs using fts5(title, body, tag unindexed)`)
			const ins = rows(h, `insert into docs (rowid, title) values (7, 'a') returning rowid, title`)
			assert.equal(Number(ins[0]?.["rowid"]), 7)
			assert.equal(ins[0]?.["title"], "a")
			h.exec(`insert into docs (title, body) values ('a b', 'a c')`)
			assert.equal(rows(h, `select title from docs where docs match 'a'`).length, 2)
			assert.equal(rows(h, `select d.title from docs d where d.docs match 'a'`).length, 2)
			assert.equal(rows(h, `select title from docs where title match 'a'`).length, 2)
			const aux = rows(
				h,
				`select bm25(docs) as s, bm25(docs, 10.0, 1.0) as w, highlight(docs, 0, '<b>', '</b>') as h, snippet(docs, 1, '<b>', '</b>', '…', 8) as n from docs where docs match 'a' order by rank`,
			)
			assert.equal(aux.length, 2)
			assert.equal(typeof aux[0]?.["s"], "number")
			assert.equal(typeof aux[0]?.["h"], "string")
			h.exec(`insert into docs(docs, rank) values ('rank', 'bm25(10.0)')`)
			h.exec(`insert into docs(docs) values ('rebuild')`)
			h.exec(`update docs set body = 'b' where rowid = 7`)
			h.exec(`delete from docs where docs match 'a'`)
			assert.equal(rows(h, `select rowid from docs`).length, 0)
		})
	})
}
