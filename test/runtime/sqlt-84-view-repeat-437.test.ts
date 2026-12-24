// SQLT-84 (#437) against real SQLite (node:sqlite): the views of test/dialects/sqlt-84-view-repeat-437.test-d.ts,
// their column names and declared types as SQLite reports them.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const db = new DatabaseSync(":memory:")
db.exec(`create table t (id integer primary key, a text, b integer not null);
	create view v as select a || 1, a || 1 from t;
	create view w as select a, b as a, id as A from t;
	create view s as select *, * from t;
	create view k as with c as (select a from t) select c.a, c.a, b as a from c, t;
	create view u as select a, id as a from t union select a, b from t;`)
const columns = (v: string) =>
	db
		.prepare(`pragma table_info(${v})`)
		.all()
		.map(c => `${String(c["name"])} ${String(c["type"])}`)

test("SQLT-84: a SQLite view's repeated output names get `:n`, each column its own type", () => {
	assert.deepEqual(columns("v"), ["a || 1 ", "a || 1:1 "])
	assert.deepEqual(columns("w"), ["a TEXT", "a:1 INTEGER", "A:2 INTEGER"])
	assert.deepEqual(columns("s"), ["id INTEGER", "a TEXT", "b INTEGER", "id:1 INTEGER", "a:1 TEXT", "b:1 INTEGER"])
	assert.deepEqual(columns("k"), ["a TEXT", "a:1 TEXT", "a:2 INTEGER"])
	assert.deepEqual(columns("u"), ["a TEXT", "a:1 INTEGER"])
})

test("CORE-11 stays for a plain SELECT only by dbtyper's rule: SQLite itself names the repeats", () => {
	assert.deepEqual(
		db
			.prepare(`select a || 1, a || 1 from t`)
			.columns()
			.map(c => c.name),
		["a || 1", "a || 1"],
	)
})
