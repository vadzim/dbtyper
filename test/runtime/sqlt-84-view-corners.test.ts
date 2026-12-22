// SQLT-84 corners (#408) against real SQLite (node:sqlite): the column names the type side
// (test/dialects/sqlt-84-view-corners.test-d.ts) gives, for the same chains.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const names = (db: DatabaseSync, view: string) =>
	db
		.prepare(`select * from ${view}`)
		.columns()
		.map(c => c.name)

const chain = () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer primary key, a text, c text);
		create view k as select a, c as k from t;
		create view s as select *, a as nm from t;
		create view e as select upper(a), length(a)+1, a  ||  'x', upper(t.a), "a" || 'a', count(a) from t;
		create view u as select a from t union select c from t;
		create view us as select * from t union select * from t;
		create view cs as with q as (select * from t) select * from q;
		create view ss as select * from (select * from t) as x;
		create view se as select * from (select upper(a) from t) as x;
		alter table t rename column a to k;
		alter table t add column nm text;`)
	return db
}

test("SQLT-84: a name taken twice after RENAME or ADD COLUMN gets `:1`", () => {
	const db = chain()
	assert.deepEqual(names(db, "k"), ["k", "k:1"])
	assert.deepEqual(names(db, "s"), ["id", "k", "c", "nm", "nm:1"])
})

test("SQLT-84: expression names, set operations, CTEs and subqueries follow", () => {
	const db = chain()
	assert.deepEqual(names(db, "e"), ["upper(k)", "length(k)+1", "k  ||  'x'", "upper(t.k)", `"k" || 'a'`, "count(k)"])
	assert.deepEqual(names(db, "u"), ["k"])
	assert.deepEqual(names(db, "us"), ["id", "k", "c", "nm"])
	assert.deepEqual(names(db, "cs"), ["id", "k", "c", "nm"])
	assert.deepEqual(names(db, "ss"), ["id", "k", "c", "nm"])
	assert.deepEqual(names(db, "se"), ["upper(k)"])
})

test("SQLT-84: renamed back, RENAME TO and DROP COLUMN name the columns again", () => {
	const db = chain()
	db.exec(`alter table t rename column k to a; alter table t rename to t2; alter table t2 drop column nm;`)
	assert.deepEqual(names(db, "k"), ["a", "k"])
	assert.deepEqual(names(db, "s"), ["id", "a", "c", "nm"])
	assert.deepEqual(names(db, "e"), [
		"upper(a)",
		"length(a)+1",
		"a  ||  'x'",
		`upper("t2".a)`,
		`"a" || 'a'`,
		"count(a)",
	])
})

test("SQLT-84: a quoted new name is quoted in expressions; another table's column of the old name stays", () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer primary key, a text);
		create table w (id integer primary key, a text);
		create view q as select upper(a), a from t;
		create view j as select y.a || w.a, upper(x.a) from t y join w on y.id = w.id join t x on x.id = y.id;
		alter table t rename column a to "Bb";`)
	assert.deepEqual(names(db, "q"), [`upper("Bb")`, "Bb"])
	assert.deepEqual(names(db, "j"), [`y."Bb" || w.a`, `upper(x."Bb")`])
})

test("SQLT-84: RENAME TO shows the new table name as written; a comment keeps its text", () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer primary key, a text);
		create view v as select upper(t.a), upper(a /* a */) from t;
		alter table t rename column a to b;
		alter table t rename to Tt;`)
	assert.deepEqual(names(db, "v"), [`upper("Tt".b)`, "upper(b /* a */)"])
})
