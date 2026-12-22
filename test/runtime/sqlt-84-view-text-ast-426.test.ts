// SQLT-84 (#426) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-84-view-text-ast-426.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const names = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer, a text); create table u (a text, n integer); create table w (a text); ${sql}`)
	return db
		.prepare(`select * from v`)
		.columns()
		.map(c => c.name)
}

test("SQLT-84: each arm of a subquery's UNION resolves against its own FROM", () => {
	const v = `create view v as select (select a from u union select a from w) from t;`
	assert.deepEqual(names(`${v} alter table w rename column a to z;`), ["(select a from u union select z from w)"])
	assert.deepEqual(names(`${v} alter table u rename column a to z;`), ["(select z from u union select a from w)"])
})

test("SQLT-84: an output alias inside the text is not a column reference", () => {
	assert.deepEqual(
		names(
			`create table x (b text, n integer);
			 create view v as select a || (select max(n) as a from x) from t; alter table t rename column a to z;`,
		),
		["z || (select max(n) as a from x)"],
	)
	assert.deepEqual(
		names(`create view v as select (select a as a from u) from t; alter table u rename column a to z;`),
		["(select z as a from u)"],
	)
})

test("SQLT-84: a subquery that starts with WITH is a subquery", () => {
	assert.deepEqual(
		names(
			`create view v as select a || (with c as (select a from u) select a from c) from t; alter table t rename column a to z;`,
		),
		["z || (with c as (select a from u) select a from c)"],
	)
})

test("SQLT-84: a correlated name is the outer table's next to a subquery that reads that name", () => {
	assert.deepEqual(
		names(
			`create table x (b text, n integer);
			 create view v as select (select count(*) from x where b = a) + (select count(a) from w) from t;
			 alter table t rename column a to z;`,
		),
		["(select count(*) from x where b = z) + (select count(a) from w)"],
	)
})

test("SQLT-84: a long unaliased expression is rewritten", () => {
	const sp = " ".repeat(1100)
	assert.deepEqual(names(`create view v as select a ||${sp}id from t; alter table t rename column a to z;`), [
		`z ||${sp}id`,
	])
})

test("SQLT-84: RENAME TO of a correlated qualifier and of an aliased subquery table", () => {
	assert.deepEqual(
		names(`create view v as select (select count(*) from u where u.a = t.a) from t; alter table t rename to t2;`),
		['(select count(*) from u where u.a = "t2".a)'],
	)
	assert.deepEqual(
		names(`create view v as select (select count(*) from u x where x.a = a) from t; alter table u rename to u2;`),
		['(select count(*) from "u2" x where x.a = a)'],
	)
})

test("SQLT-84: the names keep their tables over several renames in a row", () => {
	assert.deepEqual(
		names(
			`create view v as select a || (select a from u) from t;
			 alter table t rename column a to z; alter table u rename column a to y; alter table u rename to u2;`,
		),
		['z || (select y from "u2")'],
	)
})
