// SQLT-84 (#430) against real SQLite (node:sqlite): the same chains as test/dialects/sqlt-84-view-alias-430.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const names = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer, a text); ${sql} alter table t rename to t2;`)
	return db
		.prepare(`select * from v`)
		.columns()
		.map(c => c.name)
}

test("SQLT-84: RENAME TO leaves an alias spelled like the table alone, and rewrites the table's own name", () => {
	assert.deepEqual(names(`create view v as select t.a||1 from t as t;`), ["t.a||1"])
	assert.deepEqual(names(`create view v as select t.a||1 from t t;`), ["t.a||1"])
	assert.deepEqual(names(`create view v as select t.a||1 from t;`), ['"t2".a||1'])
	assert.deepEqual(names(`create view v as select (select t.a from t as t limit 1)||1 from t;`), [
		'(select t.a from "t2" as t limit 1)||1',
	])
})
