// SQLT-86 (#422) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-86-view-blocks-more-422.test-d.ts, so the views and reasons 3915 names are SQLite's.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const fresh = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table o (p text); create table t (a text); create table u (a text);`)
	db.exec(sql)
	return db
}
const add = `alter table t add column b text;`
const ren = `alter table o rename column p to q`
const setOp = (op: string) => `SELECTs to the left and right of ${op} do not have the same number of result columns`
const blocked = (sql: string, view: string, why: string, alter = ren) =>
	assert.throws(() => fresh(sql).exec(alter), { message: `error in view ${view}: ${why}` })
const applied = (sql: string, alter = ren) => fresh(sql).exec(alter)

test("SQLT-86: a broken view blocks later ALTERs of any table (3915), naming the operator SQLite names", () => {
	blocked(
		`create view v as select * from t union select a from u except select a from u; ${add}`,
		"v",
		setOp("UNION"),
	)
	blocked(
		`create view v as select a from u union select * from t except select a from u; ${add}`,
		"v",
		setOp("EXCEPT"),
	)
	blocked(`create view v as select a from u union all select * from t; ${add}`, "v", setOp("UNION ALL"))
	blocked(`create view v as select a from u intersect select * from t; ${add}`, "v", setOp("INTERSECT"))
})

test("SQLT-86: column lists of a view and of a CTE", () => {
	blocked(`create view v (x) as select * from t union select a from u; ${add}`, "v", setOp("UNION"))
	assert.throws(
		() => fresh(`create view v (x) as select * from t union select a from u; ${add}`).prepare(`select * from v`),
		{
			message: setOp("UNION"),
		},
	)
	applied(`create view v (x) as select * from t union select * from t; ${add}`)
	const cteSetOp = (arms: string) => `create view v as with c (x) as (${arms}) select x from c; ${add}`
	blocked(cteSetOp(`select * from t union select a from u`), "v", "table c has 2 values for 1 columns")
	blocked(cteSetOp(`select a from u union select * from t`), "v", setOp("UNION"))
	applied(`create view v as with c (x) as (select * from t) select 1 as one; ${add}`)
	const inSub = `create view v as select a from u where a in (with c (x) as (select * from t) select x from c);`
	blocked(`${inSub} ${add}`, "v", "table c has 2 values for 1 columns")
})

test("SQLT-86: the first broken view in creation order, the inner one under a view, a missing column", () => {
	blocked(
		`create view w as select * from u union select * from t; create view v as select * from t union select a from u; ${add}`,
		"w",
		setOp("UNION"),
	)
	const cte = `create view v as with c (x) as (select * from t) select x from c; create view w as select * from v; ${add}`
	blocked(cte, "v", "table c has 2 values for 1 columns")
	assert.throws(() => fresh(cte).prepare(`select * from w`), { message: "table c has 2 values for 1 columns" })
	const gone = `create view w as select a from t; drop table t; create table t (q text);`
	blocked(gone, "w", "no such column: a")
	applied(`${gone} drop table t; create table t (a text);`)
})

test("SQLT-86: the broken view's own table: DROP COLUMN and RENAME TO are blocked, ADD COLUMN is applied", () => {
	const s = `create view v as select * from t union select a from u; ${add}`
	blocked(s, "v", setOp("UNION"), `alter table t drop column b`)
	blocked(s, "v", setOp("UNION"), `alter table t rename to t2`)
	applied(s, `alter table t add column c text`)
})

test("SQLT-86 (3913): a column named under a view's or a CTE's column list", () => {
	for (const v of [
		`create view v (x) as select a from t;`,
		`create view v as with c (x) as (select a from t) select x from c;`,
	]) {
		const db = new DatabaseSync(":memory:")
		db.exec(`create table t (a text, b text); ${v}`)
		assert.throws(() => db.exec(`alter table t drop column a`), {
			message: /error in view v after drop column: no such column: a/,
		})
	}
})

test("SQLT-86: a recursive CTE's UNION ALL", () => {
	const rec = (arm: string) =>
		`create view v as with recursive c as (select * from t union all ${arm}) select * from c; ${add}`
	blocked(rec(`select a from c`), "v", setOp("UNION ALL"))
	applied(rec(`select * from c`))
	const db = new DatabaseSync(":memory:")
	db.exec(
		`create table t (a text, b text); create view v as with recursive c as (select a from t union all select a from c) select * from c;`,
	)
	assert.throws(() => db.exec(`alter table t drop column a`), { message: /error in view v after drop column/ })
})
