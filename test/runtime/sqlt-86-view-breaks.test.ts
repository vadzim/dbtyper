// SQLT-86 (#415, #419) against real SQLite (node:sqlite): the same chains as test/dialects/sqlt-86-view-breaks-415.test-d.ts
// and sqlt-86-view-nested-breaks-419.test-d.ts,
// so the errors and names the type side gives are SQLite's.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const base = `create table t (id integer primary key, a text, b integer); create table u (id integer, b integer);`

const fresh = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(base)
	db.exec(sql)
	return db
}

const names = (db: DatabaseSync, view: string) =>
	db
		.prepare(`select * from ${view}`)
		.columns()
		.map(c => c.name)

const alterFails = (setup: string, alter: string, view: string) =>
	assert.throws(() => fresh(setup).exec(alter), { message: new RegExp(`error in view ${view}`) })

test("SQLT-86: RENAME COLUMN of a column a view reads through a view, CTE or subquery is rejected (3912)", () => {
	const rename = `alter table t rename column a to z`
	alterFails(`create view v as select a from t; create view w as select a from v;`, rename, "w")
	alterFails(`create view v as select * from t; create view w as select a from v;`, rename, "w")
	alterFails(`create view w as with c as (select a from t) select a from c;`, rename, "w")
	alterFails(`create view w as select upper(x.a) from (select a from t) x;`, rename, "w")
	alterFails(`create view w as select id from t where a in (select a from (select a from t) y);`, rename, "w")
	fresh(`create view w as select a from (select a as a from t) x;`).exec(rename)
	fresh(`create view v as select a from t; create view w as select * from v;`).exec(rename)
})

test("SQLT-86: DROP COLUMN of a column a view names is rejected (3913)", () => {
	const drop = `alter table t drop column b`
	alterFails(`create view w as select id from t where B > 0;`, drop, "w")
	alterFails(`create view w as select id, length(b) + 1 as n from t;`, drop, "w")
	alterFails(`create view w as select id from t union select b from t;`, drop, "w")
	alterFails(
		`create view v as select * from t; create view w as select a from v;`,
		`alter table t drop column a`,
		"w",
	)
	fresh(`create view w as select t.id from t join u on u.b = t.id;`).exec(drop)
	fresh(`create view w as select id, a b from t; create view k as select * from t;`).exec(drop)
	alterFails(
		`create view w as select id from t where b > 0; alter table t rename column b to c; alter table t rename to t2;`,
		`alter table t2 drop column c`,
		"w",
	)
})

test("SQLT-86: a view whose arms no longer match fails when read (3914)", () => {
	const unread = (sql: string, view: string) => assert.throws(() => names(fresh(sql), view))
	unread(`create view w as select * from t union select id, a, b from t; alter table t add column c text;`, "w")
	assert.deepEqual(
		names(fresh(`create view w as select * from t union select * from t; alter table t add column c text;`), "w"),
		["id", "a", "b", "c"],
	)
	assert.throws(() => names(fresh(`create view w (x, y, z) as select * from t; alter table t drop column a;`), "w"), {
		message: /expected 3 columns for 'w' but got 2/,
	})
	const back = `create view w (x, y, z) as select * from t; alter table t add column c text; alter table t drop column c;`
	assert.deepEqual(names(fresh(back), "w"), ["x", "y", "z"])
})

test("SQLT-86, #419: a set operation inside a CTE or subquery, and a view over a view that no longer reads (3914)", () => {
	const db = (sql: string) => {
		const d = new DatabaseSync(":memory:")
		d.exec(`create table t (a text, b text);`)
		d.exec(sql)
		return d
	}
	const add = `alter table t add column c text;`
	const union = /SELECTs to the left and right of UNION( ALL)? do not have the same number of result columns/
	for (const view of [
		`create view w as select * from (select * from t union select a, b from t) x;`,
		`create view w as with c as (select * from t union all select a, b from t) select * from c;`,
		`create view w as select a from t where a in (select a from (select * from t union select a, b from t) y);`,
		`create view w as select (select count(*) from (select * from t union select a, b from t)) as n;`,
		`create view w as select a from t where exists (select * from t union select a, b from t);`,
		`create view w as select * from (select * from t union select a, b from t) x; alter table t rename to t2;
		 alter table t2 add column d text;`,
		`create view w as select * from t union select a, b from t; alter table t rename to t2;
		 alter table t2 add column d text;`,
	])
		assert.throws(() => names(db(`${view} ${view.includes("t2") ? "" : add}`), "w"), { message: union })
	assert.deepEqual(
		names(
			db(`create view w as with c as (select * from t union all select a, b from t) select a from t; ${add}`),
			"w",
		),
		["a"],
	)
	assert.deepEqual(
		names(db(`create view w as select * from (select * from t union select * from t) x; ${add}`), "w"),
		["a", "b", "c"],
	)
	const listed = db(`create view v (x, y) as select * from t; create view w as select * from v;
		create view w2 as select 1 as one from v; create view w3 as select a from t where a in (select x from v);
		create view w4 as select * from w; ${add} create view w5 as select * from v;`)
	for (const w of ["v", "w", "w2", "w3", "w4", "w5"])
		assert.throws(() => names(listed, w), { message: /expected 2 columns for 'v' but got 3/ })
	listed.exec(`alter table t drop column c`)
	assert.deepEqual(names(listed, "w4"), ["x", "y"])
	const arm = db(`create view v (x, y) as select * from t; create view w as select x from v union select a from t;
		create view w2 as with c as (select a from t except select x from v) select * from c;
		create view v2 as select * from t; create view w3 as select * from v2; drop view v2;
		create view v2 as select * from v; ${add}`)
	for (const w of ["w", "w2", "w3"])
		assert.throws(() => names(arm, w), { message: /expected 2 columns for 'v' but got 3/ })
	const u = db(`create view v as select * from t union select a, b from t; create view w as select * from v; ${add}`)
	assert.throws(() => names(u, "w"), { message: union })
	const r = db(`create view v as select a from t; create view w as select * from v; drop table t;
		create table t (q integer);`)
	assert.throws(() => names(r, "w"), { message: /no such column: a/ })
})

test("SQLT-86, SCHEMA-Q6: after DROP TABLE and CREATE TABLE, `*` views take the new columns", () => {
	const db = fresh(
		`create view v as select * from t; create view w as select a from t; create view k as select v.* from v;
		 create view s as select *, 1 as q from t; create view l (x, y, z) as select * from t;
		 drop table t; create table t (q integer, r text not null);`,
	)
	assert.deepEqual(names(db, "v"), ["q", "r"])
	assert.deepEqual(names(db, "k"), ["q", "r"])
	assert.deepEqual(names(db, "s"), ["q", "r", "q:1"])
	assert.throws(() => names(db, "w"), { message: /no such column: a/ })
	assert.throws(() => names(db, "l"), { message: /expected 3 columns for 'l' but got 2/ })
})

test("#415: case-folded duplicate names get `:1`; a doubled quote is one quote", () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer primary key, a text, c integer); create view v as select a, c as A from t;`)
	assert.deepEqual(names(db, "v"), ["a", "A:1"])
	db.exec(`alter table t rename column a to z`)
	assert.deepEqual(names(db, "v"), ["z", "A"])
	const q = new DatabaseSync(":memory:")
	q.exec(`create table t (id integer primary key, a text); create view v as select a from t;
		alter table t rename column a to "b""c"; alter table t add column "d""" integer;`)
	assert.deepEqual(names(q, "t"), ["id", 'b"c', 'd"'])
	assert.deepEqual(names(q, "v"), ['b"c'])
})
