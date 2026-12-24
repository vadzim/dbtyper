// SQLT-84, SQLT-86 (#423) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-84-view-scope-423.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const open = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table t (id integer, a text); create table u (a text, n integer); ${sql}`)
	return db
}
const names = (sql: string, view = "v") =>
	open(sql)
		.prepare(`select * from ${view}`)
		.columns()
		.map(c => c.name)
const ren = (view: string) => `create view v as select ${view} from t;`

test("SQLT-84: RENAME COLUMN resolves an expression's names by scope", () => {
	assert.deepEqual(names(`${ren("a in (select a from u)")} alter table u rename column a to z;`), [
		"a in (select z from u)",
	])
	assert.deepEqual(names(`${ren("a in (select a from u)")} alter table t rename column a to z;`), [
		"z in (select a from u)",
	])
	assert.deepEqual(
		names(`${ren("case when a in (select a from u) then 1 end")} alter table u rename column a to z;`),
		["case when a in (select z from u) then 1 end"],
	)
	const corr = ren("id + (select max(n) from u where u.a = t.a)")
	assert.deepEqual(names(`${corr} alter table t rename column a to z;`), [
		"id + (select max(n) from u where u.a = t.z)",
	])
	assert.deepEqual(names(`${corr} alter table u rename column a to z;`), [
		"id + (select max(n) from u where u.z = t.a)",
	])
	const corr2 = ren("(select a from u where u.a = t.a)")
	assert.deepEqual(names(`${corr2} alter table t rename column a to z;`), ["(select a from u where u.a = t.z)"])
	assert.deepEqual(names(`${corr2} alter table u rename column a to z;`), ["(select z from u where u.z = t.a)"])
	const alias = ren("(select t.a from u t)")
	assert.deepEqual(names(`${alias} alter table u rename column a to z;`), ["(select t.z from u t)"])
	assert.deepEqual(names(`${alias} alter table t rename column a to z;`), ["(select t.a from u t)"])
})

test("SQLT-84: an alias after a subquery's table is not a column reference", () => {
	assert.deepEqual(
		names(
			`create view v as select (select n from u a where a.n > 1 and t.a is not null) from t; alter table t rename column a to z;`,
		),
		["(select n from u a where a.n > 1 and t.z is not null)"],
	)
	assert.deepEqual(
		names(
			`create view v as select (select n from u as a where a.n > 1) from t; alter table t rename column a to z;`,
		),
		["(select n from u as a where a.n > 1)"],
	)
	assert.deepEqual(names(`create view v as select (select count(*) from u t) from t; alter table t rename to t2;`), [
		"(select count(*) from u t)",
	])
})

test("SQLT-84: RENAME TO rewrites a subquery's FROM that names no column", () => {
	assert.deepEqual(names(`${ren("(select count(*) from t)")} alter table t rename to t2;`), [
		'(select count(*) from "t2")',
	])
	assert.deepEqual(names(`${ren("(select a from main.t)")} alter table t rename to t2;`), [
		'(select a from main."t2")',
	])
})

test("SQLT-84: the sixth column of one name gets a random suffix", () => {
	const d1 = names(`create view v as select a as abc, a as abC, a as aBc, a as aBC, a as Abc, a as AbC from t;`)
	assert.deepEqual(d1.slice(0, 5), ["abc", "abC:1", "aBc:2", "aBC:3", "Abc:4"])
	assert.match(d1[5] ?? "", /^AbC:\d+$/)
	assert.equal(d1.length, 6)
	const d2 = names(`create table w (id2 integer); create table x (id3 integer);
		create view v as select t.a as abc, t.a as abC, t.a as aBc, t.a as aBC, u.n, w.*, x.* from t, u, w, x;
		alter table w add column Abc text; alter table x add column ABC text;`)
	assert.deepEqual(d2.slice(0, 8), ["abc", "abC:1", "aBc:2", "aBC:3", "n", "id2", "Abc:4", "id3"])
	assert.match(d2[8] ?? "", /^ABC:\d+$/)
})

test("SQLT-86: a dropped table or view breaks the views over it until it is created again", () => {
	const g1 = open(`create table o (p text); create view v as select (select count(*) from t) from o; drop table t;`)
	assert.throws(() => g1.prepare(`select * from v`), /no such table: main\.t/)
	assert.throws(() => g1.exec(`alter table o rename column p to q`), /error in view v: no such table: main\.t/)
	const g2 = `create table o (p text); create view v as select a from t; drop table t;
		alter table o add column z text; create table t (a integer);`
	assert.deepEqual(names(g2), ["a"])
	const g3 = open(
		`create table o (p text); create view v as select a from t; create view w as select * from v; drop view v;`,
	)
	assert.throws(() => g3.exec(`alter table o rename to o2`), /error in view w: no such table: main\.v/)
	g3.exec(`create view v as select p as a from o; alter table o rename to o2;`)
	assert.deepEqual(
		g3
			.prepare(`select * from w`)
			.columns()
			.map(c => c.name),
		["a"],
	)
})
