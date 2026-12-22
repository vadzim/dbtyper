// SQLT-86, SQLT-84 (#427) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-86-view-break-facts-427.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const open = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(sql)
	return db
}
const names = (db: DatabaseSync) =>
	db
		.prepare(`select * from v`)
		.columns()
		.map(c => c.name)
const readError = (db: DatabaseSync) => assert.throws(() => db.prepare(`select * from v`).all())

test("SQLT-86: two dropped sources; creating one again leaves the view broken by the other", () => {
	const db = open(
		`create table t (a text); create table u (b text); create view v as select a, b from t, u; drop table t; drop table u; create table u (b text);`,
	)
	assert.throws(() => db.prepare(`select * from v`), /no such table: main\.t/)
	db.exec(`create table t (a text);`)
	assert.deepEqual(names(db), ["a", "b"])
})

test("SQLT-86: a dropped source is named before a name a re-created one lacks; ADD COLUMN of that name reads again", () => {
	const db = open(
		`create table t (a text); create table u (b text); create view v as select a, b from t, u; drop table u; drop table t; create table t (q text);`,
	)
	assert.throws(() => db.prepare(`select * from v`), /no such table: main\.u/)
	db.exec(`create table u (b text);`)
	assert.throws(() => db.prepare(`select * from v`), /no such column: a/)
	db.exec(`alter table t add column a text;`)
	assert.deepEqual(names(db), ["a", "b"])
})

test("SQLT-86: a dropped view replaced by a table of that name: the views over it read again", () => {
	const db = open(
		`create table t (a text); create view v0 as select a from t; create view v as select * from v0; drop view v0; create table v0 (a text);`,
	)
	assert.deepEqual(names(db), ["a"])
	db.exec(`alter table t rename column a to z;`)
})

test("SQLT-86, SQLT-84: a source created again as a view: `*` takes its columns, a missing name fails", () => {
	const tv = open(
		`create table t (a text, b text); create view v as select * from t; drop table t; create view t as select 1 as x;`,
	)
	assert.deepEqual(names(tv), ["x"])
	const vl = open(
		`create table t (a text, b text); create view v0 as select a from t; create view v as select a from v0; drop view v0; create view v0 as select b from t;`,
	)
	assert.throws(() => vl.prepare(`select * from v`), /no such column: a/)
	assert.throws(() => vl.exec(`alter table t rename column b to c;`), /error in view v: no such column: a/)
	readError(vl)
})
