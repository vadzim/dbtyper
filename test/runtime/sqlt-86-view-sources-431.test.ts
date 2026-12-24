// SQLT-86, SQLT-84 (#431, #433, #434) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-86-view-sources-431.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const open = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(sql)
	return db
}
const names = (sql: string) =>
	open(sql)
		.prepare(`select * from v`)
		.columns()
		.map(c => c.name)
const types = (sql: string, row: string) =>
	open(`${sql} ${row}`)
		.prepare(`select typeof(id) as i, typeof(b) as b from v`)
		.all()
		.map(r => `${r.i}/${r.b}`)
const rejected = (sql: string, message: RegExp) => assert.throws(() => open(sql), message)
const gone = (sql: string, name: string) =>
	assert.throws(() => open(sql).prepare(`select * from v`), new RegExp(`no such table: main\\.${name}$`))

test("SQLT-86: a `*` over a view expands again once the view is created again", () => {
	const base = `create table t (a text, b text); create view v0 as select a from t;`
	const again = `drop view v0; create view v0 as select a, b from t;`
	assert.deepEqual(names(`${base} create view v as select * from v0; ${again}`), ["a", "b"])
	assert.deepEqual(names(`${base} create view w as select * from v0; create view v as select * from w; ${again}`), [
		"a",
		"b",
	])
	assert.deepEqual(
		names(`${base} create view v as select * from v0; drop view v0; create table v0 (x integer, y text);`),
		["x", "y"],
	)
	assert.deepEqual(
		names(
			`${base} create view v as select * from v0; ${again} alter table t rename column b to c; alter table t add column d text;`,
		),
		["a", "c"],
	)
})

test("SQLT-86: a column read again takes the new source's type, NULL on the optional side of an outer join", () => {
	const sql = `create table t (id integer not null); create table u (id integer not null, b text not null); create view v as select t.id, u.b from t left join u on u.id = t.id; drop table u; create table u (id integer not null, b integer not null);`
	assert.deepEqual(types(sql, `insert into t values (1), (2); insert into u values (1, 5);`), [
		"integer/integer",
		"integer/null",
	])
	assert.deepEqual(
		names(
			`create table t (id integer not null); create table u (id integer not null, b text not null); create view u0 as select * from u; create view v as select t.id as tid, u0.* from t left join u0 on u0.id = t.id; drop view u0; create view u0 as select b, id from u;`,
		),
		["tid", "b", "id"],
	)
})

test("SQLT-86: 3914 names the first missing source SQLite resolves", () => {
	const t = `create table t (a text); create table u (b text); create table w (c text); create table x (d text);`
	gone(`${t} create view v as select a, b from t, u; drop table u; drop table t;`, "t")
	gone(`${t} create view v as select b, a from (select b from u), t; drop table t; drop table u;`, "u")
	gone(
		`${t} create view y as select b from u; create view v as select a, b from y, t; drop table t; drop view y;`,
		"y",
	)
	gone(`${t} create view v as with c as (select b from u) select a, b from c, t; drop table t; drop table u;`, "u")
	gone(`${t} create view v as with c as (select b from u) select a, b from t, c; drop table u; drop table t;`, "t")
	gone(
		`${t} create view v as select a from (select (select b from u) from w), t; drop table t; drop table u; drop table w;`,
		"w",
	)
	gone(
		`${t} create view v as select (select b from u) as q from t where a in (select c from w); drop table u; drop table w;`,
		"u",
	)
	gone(
		`${t} create view v as select 1 as k from t group by a having (select d from x) is null order by (select b from u); drop table u; drop table x;`,
		"x",
	)
	gone(
		`${t} create view v as select 1 as k from t join w on (select b from u) is null where a in (select d from x); drop table u; drop table x;`,
		"x",
	)
	gone(
		`${t} create view v as select (select b from u where b in (select c from w)) as q, (select d from x) as r from t; drop table w; drop table x;`,
		"w",
	)
	gone(
		`${t} create view v as with c as (select b from u) select (select b from c) as q, (select c from w) as r from t; drop table w; drop table u;`,
		"u",
	)
	gone(
		`${t} create view v as select a from t union select b from u union select c from w; drop table t; drop table u; drop table w;`,
		"w",
	)
	gone(
		`${t} create view v as select a from t union select (select b from u) from w; drop table u; drop table t;`,
		"u",
	)
	gone(
		`${t} create view v as select a from t union select c from w order by (select b from u); drop table u; drop table t;`,
		"u",
	)
	gone(`${t} create view v as select a, b from t, u; alter table t rename to t2; drop table u; drop table t2;`, "t2")
})

test("SQLT-86: RENAME COLUMN of a USING column is rejected at any depth, on the join first", () => {
	const j = `create table t (a text, x text); create table u (a text, y text);`
	const using = /cannot join using column a - column not present in both tables/
	rejected(`${j} create view v as select x from t join u using (a); alter table u rename column a to z;`, using)
	rejected(
		`${j} create view v as select (select x from t join u using (a)) as q from t; alter table t rename column a to z;`,
		using,
	)
	rejected(
		`${j} create view v as with c as (select x from t join u using (a)) select * from c; alter table t rename column a to z;`,
		using,
	)
	rejected(
		`${j} create view v as select x from t join u using (a); alter table t rename to t2; alter table t2 rename column a to z;`,
		using,
	)
	rejected(
		`${j} create view v as select x from t join u using (a) where x in (select a from (select a from t)); alter table t rename column a to z;`,
		using,
	)
	rejected(
		`${j} create view v1 as select a from (select a from t); create view v2 as select x from t join u using (a); alter table t rename column a to z;`,
		/error in view v1 after rename: no such column: a$/,
	)
	rejected(
		`${j} create view v2 as select x from t join u using (a); create view v1 as select a from (select a from t); alter table t rename column a to z;`,
		/error in view v2 after rename: cannot join using/,
	)
})

test("SQLT-84, SQLT-86 (#434): LIMIT subqueries are rewritten; a derived table or CTE in an expression subquery", () => {
	const n = `create table t (a text, n integer);`
	assert.deepEqual(
		names(
			`${n} create view v as select (select a from t limit (select n from t)) from t; alter table t rename column n to m;`,
		),
		["(select a from t limit (select m from t))"],
	)
	assert.deepEqual(
		names(
			`${n} create view v as select (select a from t limit (select n from t limit 1 offset (select n from t))) from t; alter table t rename to t2;`,
		),
		['(select a from "t2" limit (select n from "t2" limit 1 offset (select n from "t2")))'],
	)
	const r = `create table t (a text);`
	const through = /error in view v after rename: no such column: a$/
	rejected(
		`${r} create view v as select (select a from (select a from t)) as q from t; alter table t rename column a to z;`,
		through,
	)
	rejected(
		`${r} create view v as select (with c as (select a from t) select a from c) as q from t; alter table t rename column a to z;`,
		through,
	)
	rejected(
		`${r} create view v as select 1 as k from t where exists (select a from (select a from t)); alter table t rename column a to z;`,
		through,
	)
	open(
		`${r} create view v as select (select q from (select a as q from t)) as q from t; alter table t rename column a to z;`,
	)
	open(
		`${r} create view v as select (with c (a) as (select a from t) select a from c) as q from t; alter table t rename column a to z;`,
	)
})
