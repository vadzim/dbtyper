// SQLT-84 (#421) against real SQLite (node:sqlite): the same chains as test/dialects/sqlt-84-view-follow-421.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const names = (sql: string, view: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer, a text, b text);`)
	db.exec(sql)
	return db
		.prepare(`select * from ${view}`)
		.columns()
		.map(c => c.name)
}
const views = `create view v as select (select a from t) from t;
	create view v2 as select upper((select t.a from t limit 1)) from t;
	create view v3 as select exists (select 1 from t where a = 'x') from t;`

test("SQLT-84: RENAME COLUMN and RENAME TO rewrite a subquery inside an unaliased expression", () => {
	const col = `${views} alter table t rename column a to z;`
	assert.deepEqual(names(col, "v"), ["(select z from t)"])
	assert.deepEqual(names(col, "v2"), ["upper((select t.z from t limit 1))"])
	assert.deepEqual(names(col, "v3"), ["exists (select 1 from t where z = 'x')"])
	const tab = `${views} alter table t rename to t2;`
	assert.deepEqual(names(tab, "v"), ['(select a from "t2")'])
	assert.deepEqual(names(tab, "v2"), ['upper((select "t2".a from "t2" limit 1))'])
	assert.deepEqual(names(tab, "v3"), [`exists (select 1 from "t2" where a = 'x')`])
})

test("SQLT-84: a self join whose first item has no alias follows RENAME COLUMN and ADD COLUMN", () => {
	const sql = `create view v as select x.a, t.b from t join t x on x.id = t.id;
		create view w as select x.* from t join t x on x.id = t.id;
		alter table t rename column a to z; alter table t add column c text;`
	assert.deepEqual(names(sql, "v"), ["z", "b"])
	assert.deepEqual(names(sql, "w"), ["id", "z", "b", "c"])
})
